import express from 'express';
import multer from 'multer';
import { config } from '../config.js';
import { query, tx } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, badRequest, conflict, forbidden, notFound } from '../errors.js';
import { runChecks } from '../lib/checks.js';
import { parseDate } from '../lib/dates.js';
import { parsePaise, parseQuantityMilli, numericToMilli, milliToString, paiseToString } from '../lib/money.js';
import { extractPO } from '../pdf/parsePO.js';
import { storage, newObjectKey, storageDriver } from '../storage.js';
import { log } from '../logger.js';

export const posRouter = express.Router();
posRouter.use(requireAuth); // 401 for every route below when not logged in

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes, files: 1 },
});

// ---------- helpers ----------

function parseId(raw) {
  return /^\d{1,9}$/.test(raw) ? Number(raw) : null;
}

/**
 * PERMISSION CHECK #3 (visibility, 404): a user can open a PO if they created it,
 * or if they are an approver and the PO has left DRAFT. Anything else answers 404 —
 * the same answer as "doesn't exist" — so PO ids can't be probed to learn what exists.
 */
async function loadVisiblePO(rawId, user, client = { query }) {
  const id = parseId(rawId);
  if (!id) throw notFound('PO not found.');
  const { rows } = await client.query('SELECT * FROM purchase_orders WHERE id = $1', [id]);
  const po = rows[0];
  if (!po) throw notFound('PO not found.');
  const isOwner = po.creator_id === user.id;
  const approverCanSee = user.is_approver && po.status !== 'DRAFT';
  if (!isOwner && !approverCanSee) throw notFound('PO not found.');
  return po;
}

async function loadLines(poId, client = { query }) {
  const { rows } = await client.query(
    'SELECT * FROM po_line_items WHERE po_id = $1 ORDER BY line_no', [poId]);
  return rows.map((r) => ({
    sku: r.sku,
    description: r.description,
    quantity_milli: numericToMilli(r.quantity),
    unit_price_paise: r.unit_price_paise === null ? null : Number(r.unit_price_paise),
    line_total_paise: r.line_total_paise === null ? null : Number(r.line_total_paise),
  }));
}

function checkInput(po, lines) {
  return runChecks({
    po_number: po.po_number,
    po_date: po.po_date,
    vendor_name: po.vendor_name,
    document_total_paise: po.document_total_paise === null ? null : Number(po.document_total_paise),
    line_items: lines,
  });
}

function isoDate(d) {
  if (!d) return null;
  if (typeof d === 'string') return d.slice(0, 10);
  // pg returns DATE as a JS Date at local midnight; format from local parts to avoid TZ shifts.
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function poView(po, user) {
  const lines = await loadLines(po.id);
  const { rows: actions } = await query(
    `SELECT a.id, a.action, a.from_status, a.to_status, a.remark, a.created_at, u.display_name AS actor_name, u.username AS actor_username
       FROM po_actions a JOIN users u ON u.id = a.actor_id
      WHERE a.po_id = $1 ORDER BY a.id`, [po.id]);
  const { rows: [creator] } = await query('SELECT display_name, username FROM users WHERE id = $1', [po.creator_id]);
  const normalised = { ...po, po_date: isoDate(po.po_date) };
  const checks = checkInput(normalised, lines);
  const isOwner = po.creator_id === user.id;
  const editable = isOwner && ['DRAFT', 'REJECTED'].includes(po.status);
  return {
    id: po.id,
    po_number: po.po_number,
    po_date: normalised.po_date,
    vendor_name: po.vendor_name,
    document_total: paiseToString(po.document_total_paise === null ? null : Number(po.document_total_paise)),
    document_total_paise: po.document_total_paise === null ? null : Number(po.document_total_paise),
    calculated_total: paiseToString(checks.calculated_total_paise),
    totals_match: checks.totals_match,
    status: po.status,
    creator: { id: po.creator_id, name: creator?.display_name, username: creator?.username },
    extraction_method: po.extraction_method,
    extraction_note: po.extraction_note,
    has_pdf: Boolean(po.pdf_object_key),
    pdf_original_name: po.pdf_original_name,
    rejection_reason: po.rejection_reason,
    created_at: po.created_at,
    updated_at: po.updated_at,
    line_items: lines.map((l) => ({
      sku: l.sku,
      description: l.description,
      quantity: milliToString(l.quantity_milli),
      unit_price: paiseToString(l.unit_price_paise),
      line_total: paiseToString(l.line_total_paise),
    })),
    checks,
    history: actions,
    permissions: {
      can_edit: editable,
      can_submit: editable,
      can_decide: user.is_approver && !isOwner && po.status === 'SUBMITTED',
    },
  };
}

// Parses the editable fields sent by the browser. Format errors are reported per field (400);
// business checks (required, maths) don't block saving a draft, only submitting.
function parsePOInput(body) {
  const errors = [];
  const out = {};
  const str = (v, max, field) => {
    if (v === undefined || v === null) return null;
    if (typeof v !== 'string' && typeof v !== 'number') { errors.push({ field, message: 'Invalid value.' }); return null; }
    const s = String(v).trim();
    if (s.length > max) errors.push({ field, message: `Must be at most ${max} characters.` });
    return s || null;
  };

  const poNumber = str(body.po_number, 50, 'po_number');
  if (poNumber && !/^[A-Za-z0-9][A-Za-z0-9\-/_. ]*$/.test(poNumber)) {
    errors.push({ field: 'po_number', message: 'PO number can contain letters, digits, - / _ . only.' });
  }
  out.po_number = poNumber ? poNumber.toUpperCase().replace(/\s+/g, '') : null;

  const dateText = str(body.po_date, 30, 'po_date');
  out.po_date = dateText ? parseDate(dateText) : null;
  if (dateText && !out.po_date) errors.push({ field: 'po_date', message: 'Use a date like 15-11-2026.' });

  out.vendor_name = str(body.vendor_name, 200, 'vendor_name');

  const total = parsePaise(body.document_total);
  if (total.error) errors.push({ field: 'document_total', message: 'Enter an amount like 1,24,500.00.' });
  out.document_total_paise = total.value ?? null;

  const rawLines = body.line_items ?? [];
  if (!Array.isArray(rawLines)) errors.push({ field: 'line_items', message: 'Line items must be a list.' });
  if (Array.isArray(rawLines) && rawLines.length > 200) errors.push({ field: 'line_items', message: 'At most 200 line items.' });
  out.line_items = [];
  (Array.isArray(rawLines) ? rawLines.slice(0, 200) : []).forEach((li, i) => {
    if (!li || typeof li !== 'object') return;
    const f = (n) => `line_items[${out.line_items.length}].${n}`;
    const sku = str(li.sku, 64, f('sku'));
    const description = str(li.description, 500, f('description'));
    const q = parseQuantityMilli(li.quantity);
    const p = parsePaise(li.unit_price);
    const t = parsePaise(li.line_total);
    if (!sku && !description && q.empty && p.empty && t.empty) return; // ignore blank rows
    if (q.error) errors.push({ field: f('quantity'), message: `Line ${i + 1}: enter a number like 500.` });
    if (p.error) errors.push({ field: f('unit_price'), message: `Line ${i + 1}: enter an amount like 120.00.` });
    if (t.error) errors.push({ field: f('line_total'), message: `Line ${i + 1}: enter an amount like 60,000.00.` });
    out.line_items.push({
      sku, description,
      quantity_milli: q.value ?? null,
      unit_price_paise: p.value ?? null,
      line_total_paise: t.value ?? null,
    });
  });

  if (errors.length) throw badRequest('Some values are not in a format we understand.', errors);
  return out;
}

function duplicateError(poNumber) {
  // Deliberately says nothing about whose PO it is or what it contains.
  return conflict(`PO number ${poNumber} already exists. This looks like a duplicate, so it was not saved.`,
    [{ field: 'po_number', message: 'This PO number already exists.' }]);
}

function isDuplicate(err) {
  return err?.code === '23505' && err?.constraint === 'purchase_orders_po_number_key';
}

async function insertLines(client, poId, lines) {
  let n = 1;
  for (const l of lines) {
    await client.query(
      `INSERT INTO po_line_items (po_id, line_no, sku, description, quantity, unit_price_paise, line_total_paise)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [poId, n++, l.sku, l.description, milliToString(l.quantity_milli), l.unit_price_paise, l.line_total_paise]);
  }
}

async function addAction(client, poId, actorId, action, fromStatus, toStatus, remark = null) {
  await client.query(
    `INSERT INTO po_actions (po_id, actor_id, action, from_status, to_status, remark) VALUES ($1, $2, $3, $4, $5, $6)`,
    [poId, actorId, action, fromStatus, toStatus, remark]);
}

// ---------- routes ----------

// List: creators see their own POs; approvers also see every non-draft PO from all creators.
posRouter.get('/', async (req, res) => {
  const u = req.user;
  const params = [u.id, u.is_approver];
  let filter = '';
  if (req.query.status) {
    const s = String(req.query.status).toUpperCase();
    if (!['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'].includes(s)) throw badRequest('Unknown status filter.');
    params.push(s);
    filter = `AND p.status = $${params.length}`;
  }
  if (req.query.view === 'mine') filter += ' AND p.creator_id = $1';
  if (req.query.view === 'queue') filter += " AND p.status = 'SUBMITTED' AND p.creator_id <> $1";
  const { rows } = await query(
    `SELECT p.id, p.po_number, p.po_date, p.vendor_name, p.document_total_paise, p.status, p.extraction_method,
            p.updated_at, p.creator_id, u.display_name AS creator_name
       FROM purchase_orders p JOIN users u ON u.id = p.creator_id
      WHERE (p.creator_id = $1 OR ($2 AND p.status <> 'DRAFT')) ${filter}
      ORDER BY p.updated_at DESC LIMIT 500`, params);
  res.json({
    pos: rows.map((r) => ({
      id: r.id,
      po_number: r.po_number,
      po_date: isoDate(r.po_date),
      vendor_name: r.vendor_name,
      document_total: paiseToString(r.document_total_paise === null ? null : Number(r.document_total_paise)),
      status: r.status,
      extraction_method: r.extraction_method,
      creator_name: r.creator_name,
      is_mine: r.creator_id === u.id,
      updated_at: r.updated_at,
    })),
  });
});

// Upload a PDF -> read it -> create a DRAFT. Creators only.
posRouter.post('/upload', requireRole('CREATOR'), upload.single('file'), async (req, res) => {
  const file = req.file;
  if (!file) throw badRequest('Choose a PDF file to upload.');
  if (file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw badRequest('That file is not a PDF.');

  const started = Date.now();
  const extraction = await extractPO(file.buffer);
  log.info('pdf extracted', {
    reqId: req.id, readable: extraction.readable, reason: extraction.reason, ms: Date.now() - started,
    lines: extraction.fields.line_items.length, warnings: extraction.warnings.length,
  });

  const f = extraction.fields;
  const note = extraction.readable
    ? (extraction.warnings.length ? `Read from the PDF text layer. Please check: ${extraction.warnings.join(' ')}` : 'Read from the PDF text layer.')
    : extraction.message;
  const key = newObjectKey();
  const originalName = file.originalname.replace(/[^\w.\- ()]/g, '_').slice(0, 120);

  let poId;
  try {
    poId = await tx(async (client) => {
      const { rows: [po] } = await client.query(
        `INSERT INTO purchase_orders (po_number, po_date, vendor_name, document_total_paise, creator_id,
                                      extraction_method, extraction_note, pdf_object_key, pdf_original_name)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [f.po_number, f.po_date, f.vendor_name, f.document_total_paise, req.user.id,
          extraction.extraction_method, note, key, originalName]);
      await insertLines(client, po.id, f.line_items);
      await addAction(client, po.id, req.user.id, 'CREATE', null, 'DRAFT',
        extraction.readable ? 'Created from PDF (text layer)' : 'Created from PDF (unreadable; manual entry)');
      // Upload inside the transaction: if storage fails, no PO row is left pointing at a missing file.
      await storage.put(key, file.buffer);
      return po.id;
    });
  } catch (err) {
    if (isDuplicate(err)) throw duplicateError(f.po_number);
    throw err;
  }

  const { rows: [po] } = await query('SELECT * FROM purchase_orders WHERE id = $1', [poId]);
  res.status(201).json({
    po: await poView(po, req.user),
    extraction: {
      readable: extraction.readable,
      extraction_method: extraction.extraction_method,
      message: extraction.readable ? null : extraction.message,
      warnings: extraction.warnings,
    },
  });
});

// Create a PO by hand (no PDF). Creators only.
posRouter.post('/', requireRole('CREATOR'), async (req, res) => {
  const input = parsePOInput(req.body ?? {});
  let poId;
  try {
    poId = await tx(async (client) => {
      const { rows: [po] } = await client.query(
        `INSERT INTO purchase_orders (po_number, po_date, vendor_name, document_total_paise, creator_id, extraction_method, extraction_note)
         VALUES ($1, $2, $3, $4, $5, 'manual', 'Entered by hand.') RETURNING id`,
        [input.po_number, input.po_date, input.vendor_name, input.document_total_paise, req.user.id]);
      await insertLines(client, po.id, input.line_items);
      await addAction(client, po.id, req.user.id, 'CREATE', null, 'DRAFT', 'Created by hand');
      return po.id;
    });
  } catch (err) {
    if (isDuplicate(err)) throw duplicateError(input.po_number);
    throw err;
  }
  const { rows: [po] } = await query('SELECT * FROM purchase_orders WHERE id = $1', [poId]);
  res.status(201).json({ po: await poView(po, req.user) });
});

posRouter.get('/:id', async (req, res) => {
  const po = await loadVisiblePO(req.params.id, req.user);
  res.json({ po: await poView(po, req.user) });
});

// Open the original PDF (short-lived signed link to the private bucket).
posRouter.get('/:id/pdf', async (req, res) => {
  const po = await loadVisiblePO(req.params.id, req.user);
  if (!po.pdf_object_key) throw notFound('This PO has no PDF attached.');
  if (storageDriver === 'local') {
    const buf = await storage.read(po.pdf_object_key);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${po.pdf_original_name || 'po.pdf'}"`);
    return res.send(buf);
  }
  res.redirect(302, await storage.signedUrl(po.pdf_object_key));
});

// Edit header + line items. PERMISSION CHECK #4: only the PO's creator, only while DRAFT or REJECTED.
posRouter.put('/:id', requireRole('CREATOR'), async (req, res) => {
  const po = await loadVisiblePO(req.params.id, req.user);
  if (po.creator_id !== req.user.id) throw forbidden('Only the PO\'s creator can edit it.');
  if (!['DRAFT', 'REJECTED'].includes(po.status)) throw conflict(`This PO is ${po.status} and can no longer be edited.`);
  const input = parsePOInput(req.body ?? {});

  try {
    await tx(async (client) => {
      // Conditional update: if the PO was submitted in the meantime, nothing is changed.
      const { rowCount } = await client.query(
        `UPDATE purchase_orders SET po_number = $1, po_date = $2, vendor_name = $3, document_total_paise = $4, updated_at = now()
          WHERE id = $5 AND creator_id = $6 AND status IN ('DRAFT', 'REJECTED')`,
        [input.po_number, input.po_date, input.vendor_name, input.document_total_paise, po.id, req.user.id]);
      if (!rowCount) throw conflict('This PO can no longer be edited.');
      await client.query('DELETE FROM po_line_items WHERE po_id = $1', [po.id]);
      await insertLines(client, po.id, input.line_items);
    });
  } catch (err) {
    if (isDuplicate(err)) throw duplicateError(input.po_number);
    throw err;
  }
  const { rows: [fresh] } = await query('SELECT * FROM purchase_orders WHERE id = $1', [po.id]);
  res.json({ po: await poView(fresh, req.user) });
});

// Submit (DRAFT -> SUBMITTED) or resubmit (REJECTED -> SUBMITTED). Creator of the PO only.
// The checks run again here on what is stored, whatever the browser showed.
posRouter.post('/:id/submit', requireRole('CREATOR'), async (req, res) => {
  const po = await loadVisiblePO(req.params.id, req.user);
  if (po.creator_id !== req.user.id) throw forbidden('Only the PO\'s creator can submit it.');
  if (!['DRAFT', 'REJECTED'].includes(po.status)) throw conflict(`This PO is already ${po.status}.`);

  const checks = checkInput({ ...po, po_date: isoDate(po.po_date) }, await loadLines(po.id));
  if (!checks.passed) {
    throw new HttpError(422, 'Fix the highlighted problems before submitting.', checks.errors);
  }
  const action = po.status === 'REJECTED' ? 'RESUBMIT' : 'SUBMIT';
  await tx(async (client) => {
    const { rowCount } = await client.query(
      `UPDATE purchase_orders SET status = 'SUBMITTED', updated_at = now(), decided_by = NULL, decided_at = NULL
        WHERE id = $1 AND creator_id = $2 AND status = $3`, [po.id, req.user.id, po.status]);
    if (!rowCount) throw conflict('This PO changed while you were submitting it. Reload and try again.');
    await addAction(client, po.id, req.user.id, action, po.status, 'SUBMITTED');
  });
  const { rows: [fresh] } = await query('SELECT * FROM purchase_orders WHERE id = $1', [po.id]);
  res.json({ po: await poView(fresh, req.user) });
});

// PERMISSION CHECK #5: approve / reject. Approver role (403), can see it (404),
// not their own PO (403), only SUBMITTED (409). The UPDATE is conditional on status,
// so two simultaneous clicks cannot both succeed.
async function decide(req, res, decision) {
  const po = await loadVisiblePO(req.params.id, req.user);
  if (po.creator_id === req.user.id) throw forbidden('You cannot approve or reject a PO you created.');
  if (po.status !== 'SUBMITTED') throw conflict(`This PO is ${po.status}; only SUBMITTED POs can be approved or rejected.`);

  let reason = null;
  if (decision === 'REJECTED') {
    reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!reason) throw badRequest('A reason is required to reject a PO.', [{ field: 'reason', message: 'Enter a reason.' }]);
    if (reason.length > 1000) throw badRequest('Keep the reason under 1000 characters.');
  }

  await tx(async (client) => {
    const { rowCount } = await client.query(
      `UPDATE purchase_orders
          SET status = $1, rejection_reason = $2, decided_by = $3, decided_at = now(), updated_at = now()
        WHERE id = $4 AND status = 'SUBMITTED' AND creator_id <> $3`,
      [decision, reason, req.user.id, po.id]);
    if (!rowCount) throw conflict('This PO has already been decided.');
    await addAction(client, po.id, req.user.id, decision === 'APPROVED' ? 'APPROVE' : 'REJECT', 'SUBMITTED', decision, reason);
  });
  const { rows: [fresh] } = await query('SELECT * FROM purchase_orders WHERE id = $1', [po.id]);
  res.json({ po: await poView(fresh, req.user) });
}

posRouter.post('/:id/approve', requireRole('APPROVER'), (req, res) => decide(req, res, 'APPROVED'));
posRouter.post('/:id/reject', requireRole('APPROVER'), (req, res) => decide(req, res, 'REJECTED'));
