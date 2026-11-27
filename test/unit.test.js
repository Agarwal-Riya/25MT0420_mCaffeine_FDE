// Pure tests: money/date parsing, checks, and PDF reading on the sample files. No database needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePaise, parseQuantityMilli, formatINR } from '../src/lib/money.js';
import { parseDate } from '../src/lib/dates.js';
import { runChecks } from '../src/lib/checks.js';
import { extractPO } from '../src/pdf/parsePO.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const read = (f) => extractPO(fs.readFileSync(path.join(fixtures, f)));

test('money formats from the brief all parse to the same paise value', () => {
  for (const s of ['₹1,24,500.00', 'Rs. 124500', 'INR 1,24,500', '124,500', 'Rs 1,24,500/-', ' 124500.0 ']) {
    assert.equal(parsePaise(s).value, 12450000, s);
  }
  assert.equal(parsePaise('245.5').value, 24550);
  assert.ok(parsePaise('12.345').error, 'more than 2 decimals is rejected, not rounded');
  assert.ok(parsePaise('abc').error);
  assert.ok(parsePaise('').empty);
  assert.equal(formatINR(12450000), '1,24,500.00');
  assert.equal(parseQuantityMilli('1,200').value, 1200000);
});

test('dates are read day-month-year', () => {
  for (const s of ['15-11-2026', '15/11/2026', '15.11.2026', '15 Nov 2026', '15-Nov-26', '2026-11-15', 'Nov 15, 2026']) {
    assert.equal(parseDate(s), '2026-11-15', s);
  }
  assert.equal(parseDate('03/12/2026'), '2026-12-03');
  assert.equal(parseDate('31-02-2026'), null);
  assert.equal(parseDate('nonsense'), null);
});

const line = (q, p, t) => ({ sku: 'X', description: 'd', quantity_milli: q * 1000, unit_price_paise: p, line_total_paise: t });
const base = { po_number: 'PO-1', po_date: '2026-11-15', vendor_name: 'V' };

test('checks: required fields', () => {
  const r = runChecks({ po_number: null, po_date: null, vendor_name: null, document_total_paise: null, line_items: [] });
  assert.deepEqual(r.errors.map((e) => e.field).sort(), ['document_total', 'po_date', 'po_number', 'vendor_name']);
});

test('checks: line maths within ₹1, PO maths within ₹1', () => {
  assert.ok(runChecks({ ...base, document_total_paise: 6000050, line_items: [line(500, 12000, 6000050)] }).passed, '50 paise off is tolerated');
  const bad = runChecks({ ...base, document_total_paise: 600000, line_items: [line(500, 12000, 600000)] });
  assert.ok(bad.errors.some((e) => e.field === 'line_items[0].line_total'), '₹1,20,000 typed as ₹12,000 is caught');
  const mismatch = runChecks({ ...base, document_total_paise: 14250000, line_items: [line(500, 12000, 6000000), line(300, 9500, 2850000), line(200, 18000, 3600000)] });
  assert.equal(mismatch.totals_match, false);
  assert.ok(mismatch.errors.some((e) => e.field === 'document_total'));
});

test('checks: quantity and price must be positive', () => {
  const r = runChecks({ ...base, document_total_paise: 0, line_items: [{ sku: 'A', quantity_milli: 0, unit_price_paise: -5, line_total_paise: 0 }] });
  const fields = r.errors.map((e) => e.field);
  assert.ok(fields.includes('line_items[0].quantity'));
  assert.ok(fields.includes('line_items[0].unit_price'));
});

test('checks: no line items -> "not checked", not a silent pass of the maths', () => {
  const r = runChecks({ ...base, document_total_paise: 100, line_items: [] });
  assert.equal(r.line_items_checked, false);
  assert.equal(r.totals_match, null);
});

test('sample 1: header, five line items, wrapped description, totals match', async () => {
  const r = await read('sample_1_digital.pdf');
  assert.equal(r.readable, true);
  assert.equal(r.extraction_method, 'text_layer');
  assert.equal(r.fields.po_number, 'PO-2026-001');
  assert.equal(r.fields.po_date, '2026-11-15');
  assert.equal(r.fields.vendor_name, 'ABC Industries');
  assert.equal(r.fields.document_total_paise, 25420000);
  assert.equal(r.fields.line_items.length, 5);
  assert.equal(r.fields.line_items[3].description, 'Coffee Body Scrub with Arabica Extract and Walnut Shell 250g');
  assert.deepEqual(r.fields.line_items[4], { sku: 'HY-118', description: 'Vitamin C Face Serum 30ml', quantity_milli: 400000, unit_price_paise: 24550, line_total_paise: 9820000 });
  assert.ok(runChecks(r.fields).passed);
});

test('sample 2: printed total ₹1,42,500 vs lines ₹1,24,500 is flagged', async () => {
  const r = await read('sample_2_mismatch.pdf');
  assert.equal(r.fields.po_number, 'PO-2026-003');
  assert.equal(r.fields.po_date, '2026-11-20');
  const c = runChecks(r.fields);
  assert.equal(c.passed, false);
  assert.equal(c.totals_match, false);
  assert.equal(c.calculated_total_paise, 12450000);
});

test('sample 3: same PO number as sample 1 (duplicate is then stopped by the DB)', async () => {
  const r = await read('sample_3_resent.pdf');
  assert.equal(r.fields.po_number, 'PO-2026-001');
  assert.equal(r.fields.po_date, '2026-11-15');
});

test('sample 4 and other unreadable PDFs are refused, with empty fields (no garbage)', async () => {
  for (const f of ['sample_4_garbled.pdf', 'scanned.pdf', 'ascii_garbled.pdf']) {
    const r = await read(f);
    assert.equal(r.readable, false, f);
    assert.equal(r.extraction_method, 'manual');
    assert.equal(r.fields.po_number, null);
    assert.equal(r.fields.line_items.length, 0);
  }
});

test('a different template (value under label, Sr. column, Rs., Grand Total) is read', async () => {
  const r = await read('variant_template.pdf');
  assert.equal(r.fields.po_number, 'HY/PO/2026/0417');
  assert.equal(r.fields.po_date, '2026-12-03');
  assert.equal(r.fields.vendor_name, 'Sunrise Packaging Co.');
  assert.equal(r.fields.document_total_paise, 5432500);
  assert.equal(r.fields.line_items.length, 3);
  assert.ok(runChecks(r.fields).passed);
});

test('a PO without a line-item table is read and marked "line items not checked"', async () => {
  const r = await read('no_lines.pdf');
  assert.equal(r.fields.po_number, 'PO-2026-900');
  assert.equal(r.fields.document_total_paise, 7500000);
  assert.equal(runChecks(r.fields).line_items_checked, false);
});

test('a non-PDF buffer is reported as unreadable, not a crash', async () => {
  const r = await extractPO(Buffer.from('%PDF-1.4 this is not really a pdf'));
  assert.equal(r.readable, false);
});
