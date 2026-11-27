// Turns the rows of a readable text layer into PO fields (L1: header + total, L2: line items).
// Nothing here is trusted: every value goes through the same checks as manual entry.
import { readTextLayer } from './textLayer.js';
import { assessReadability } from './readability.js';
import { parseDate, DATE_PATTERN } from '../lib/dates.js';
import { parsePaise, parseQuantityMilli } from '../lib/money.js';

const SEP = '\\s*[:#\\-–]?\\s*';
const MONEY = '((?:₹|Rs\\.?|INR)?\\s*-?[\\d,]+(?:\\.\\d{1,2})?)';

const LABELS = {
  po_number: [
    /P\.?\s?O\.?\s*(?:Number|Num\.?|No\.?|#)/i,
    /Purchase\s+Order\s*(?:Number|No\.?|#)/i,
    /Order\s*(?:Number|No\.?|#)/i,
  ],
  po_date: [/P\.?\s?O\.?\s*Date/i, /Order\s+Date/i, /Purchase\s+Order\s+Date/i, /Date/i],
  vendor_name: [/(?:Vendor|Supplier)(?:\s+Name)?/i],
  total: [/P\.?\s?O\.?\s*Total/i, /Grand\s+Total/i, /Total\s+(?:Amount|Value)/i, /Net\s+(?:Total|Amount)/i, /Total/i],
};

/** Main entry: buffer -> extraction result. */
export async function extractPO(buffer) {
  let layer;
  try {
    layer = await readTextLayer(buffer);
  } catch (err) {
    return unreadable('invalid_pdf', 'The file could not be opened as a PDF.', err.message);
  }
  const verdict = assessReadability(layer.rows);
  if (!verdict.readable) return unreadable(verdict.reason, verdict.detail, null, verdict.metrics);
  return { readable: true, extraction_method: 'text_layer', ...parseRows(layer.rows), metrics: verdict.metrics };
}

function unreadable(reason, detail, debug, metrics) {
  return {
    readable: false,
    extraction_method: 'manual',
    reason,
    message: `${detail} It can't be read automatically; please fill in the details by hand.`,
    fields: { po_number: null, po_date: null, vendor_name: null, document_total_paise: null, line_items: [] },
    warnings: [],
    ...(metrics ? { metrics } : {}),
    ...(debug ? { debug } : {}),
  };
}

export function parseRows(rows) {
  const warnings = [];
  const fields = { po_number: null, po_date: null, vendor_name: null, document_total_paise: null, line_items: [] };

  // --- L1: header fields ---
  const table = findTable(rows);
  const headerRows = table ? rows.slice(0, table.headerIndex) : rows;
  const footerRows = table ? rows.slice(table.headerIndex + 1) : rows;

  const poNumber = findLabelled(headerRows, LABELS.po_number, /^([A-Z0-9][A-Z0-9\-/_.]*\d[A-Z0-9\-/_.]*)/i);
  if (poNumber) fields.po_number = poNumber.toUpperCase();
  else warnings.push('PO number not found.');

  const dateText = findLabelled(headerRows, LABELS.po_date, new RegExp(`^${DATE_PATTERN}`));
  if (dateText) {
    fields.po_date = parseDate(dateText);
    if (!fields.po_date) warnings.push(`Date "${dateText}" could not be understood.`);
  } else warnings.push('PO date not found.');

  const vendor = findLabelled(headerRows, LABELS.vendor_name, /^([A-Za-z0-9&][^\t]{1,120})/);
  if (vendor) fields.vendor_name = vendor.replace(/\s+/g, ' ').trim();
  else warnings.push('Vendor name not found.');

  const totalText = findLabelled(footerRows, LABELS.total, new RegExp(`^${MONEY}`, 'i'), { fromBottom: true });
  if (totalText) {
    const p = parsePaise(totalText);
    if (p.value !== undefined) fields.document_total_paise = p.value;
    else warnings.push(`PO total "${totalText}" could not be understood.`);
  } else warnings.push('PO total not found.');

  // --- L2: line items ---
  if (table) {
    const { items, warnings: w } = readLineItems(rows, table);
    fields.line_items = items;
    warnings.push(...w);
  } else {
    warnings.push('Line-item table not found (no header row with SKU/Qty/Price/Amount columns).');
  }

  return { fields, warnings };
}

// Finds "Label : value", where the value may be in the same cell, the next cell on the row,
// or (boxed header grids) the cell directly below the label.
function findLabelled(rows, labelRes, valueRe, { fromBottom = false } = {}) {
  const ordered = fromBottom ? [...rows].reverse() : rows;
  for (const labelRe of labelRes) {
    for (const row of ordered) {
      const cells = row.cells;
      for (let i = 0; i < cells.length; i++) {
        const head = new RegExp(`^\\s*${labelRe.source}${SEP}`, 'i');
        const m = head.exec(cells[i].text);
        if (!m) continue;
        const rest = cells[i].text.slice(m[0].length).trim();
        const candidates = [];
        if (rest) candidates.push(rest);
        else {
          if (cells[i + 1]) candidates.push(cells[i + 1].text.replace(/^[:#\-–]\s*/, ''));
          const below = cellBelow(rows, row, cells[i]);
          if (below) candidates.push(below.text.replace(/^[:#\-–]\s*/, ''));
        }
        for (const c of candidates) {
          const v = valueRe.exec(c.trim());
          if (v) return v[1].trim();
        }
      }
    }
  }
  return null;
}

function cellBelow(rows, row, cell) {
  const idx = rows.indexOf(row);
  const next = rows[idx + 1];
  if (!next || next.page !== row.page || row.y - next.y > 30) return null;
  return next.cells.find((c) => c.x0 < cell.x1 + 2 && c.x1 > cell.x0 - 2) || null;
}

// --- Line-item table ---
const COLUMN_TYPES = [
  ['sr', /^(?:sr\.?|s\.?\s?no\.?|sl\.?\s?no\.?|#|no\.?)$/i],
  ['sku', /^(?:sku|item\s*code|code|product\s*code|part\s*no\.?)$/i],
  ['description', /^(?:description|item|particulars|product|item\s*description)$/i],
  ['quantity', /^(?:qty\.?|quantity)$/i],
  ['unit_price', /^(?:unit\s*price|price|rate|unit\s*rate|rate\s*\(.*\))$/i],
  ['line_total', /^(?:amount|line\s*total|total|value|amount\s*\(.*\))$/i],
];

function classifyHeader(text) {
  for (const [type, re] of COLUMN_TYPES) if (re.test(text.trim())) return type;
  return null;
}

function findTable(rows) {
  for (let i = 0; i < rows.length; i++) {
    // Header words can be split into several items or glued into cells; try cells first, then items.
    for (const source of [rows[i].cells, rows[i].items]) {
      const cols = source.map((c) => ({ type: classifyHeader(c.text), x0: c.x0, x1: c.x1 })).filter((c) => c.type);
      const types = new Set(cols.map((c) => c.type));
      if (types.has('quantity') && types.has('unit_price') && types.has('line_total') && (types.has('sku') || types.has('description'))) {
        return { headerIndex: i, columns: cols };
      }
    }
  }
  return null;
}

function assignColumn(item, columns) {
  let best = null;
  let bestOverlap = 0;
  for (const col of columns) {
    const overlap = Math.min(item.x1, col.x1) - Math.max(item.x0, col.x0);
    if (overlap > bestOverlap) { best = col; bestOverlap = overlap; }
  }
  if (best) return best.type;
  // No overlap: nearest column centre.
  const centre = (item.x0 + item.x1) / 2;
  return columns.reduce((a, c) => (Math.abs((c.x0 + c.x1) / 2 - centre) < Math.abs((a.x0 + a.x1) / 2 - centre) ? c : a)).type;
}

function readLineItems(rows, table) {
  const warnings = [];
  const items = [];
  const headerSig = rows[table.headerIndex].cells.map((c) => c.text.toLowerCase()).join('|');

  for (let i = table.headerIndex + 1; i < rows.length; i++) {
    const row = rows[i];
    const text = row.cells.map((c) => c.text).join(' ');
    if (row.cells.map((c) => c.text.toLowerCase()).join('|') === headerSig) continue; // header repeated on a new page
    if (/\b(?:sub\s*total|grand\s*total|total|terms|authori[sz]ed|signatory|amount\s+in\s+words)\b/i.test(text)) break;

    const cols = {};
    for (const it of row.items) {
      const type = assignColumn(it, table.columns);
      cols[type] = cols[type] ? `${cols[type]} ${it.text}` : it.text;
    }

    const hasNumbers = cols.quantity || cols.unit_price || cols.line_total;
    if (!hasNumbers && !cols.sku) {
      // A description that wrapped onto the next line belongs to the previous item.
      if (cols.description && items.length) {
        const prev = items[items.length - 1];
        prev.description = `${prev.description ?? ''} ${cols.description}`.trim();
      }
      continue;
    }

    const item = {
      sku: cols.sku?.trim() || null,
      description: cols.description?.trim() || null,
      quantity_milli: null,
      unit_price_paise: null,
      line_total_paise: null,
    };
    const n = items.length + 1;
    for (const [key, parse, label] of [
      ['quantity', parseQuantityMilli, 'quantity_milli'],
      ['unit_price', parsePaise, 'unit_price_paise'],
      ['line_total', parsePaise, 'line_total_paise'],
    ]) {
      if (!cols[key]) continue;
      const r = parse(cols[key].replace(/\s*(?:nos?\.?|pcs|units?|kg|ltrs?)$/i, ''));
      if (r.value !== undefined) item[label] = r.value;
      else warnings.push(`Line ${n}: could not read ${key.replace('_', ' ')} "${cols[key]}".`);
    }
    items.push(item);
  }

  if (!items.length) warnings.push('The line-item table was found but no rows could be read.');
  return { items, warnings };
}
