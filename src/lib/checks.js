// The PO checks from section 5 of the brief. They run on the server: when a PO is shown,
// after every save, and again on submit (submit is blocked if any check fails).
// Check 5 (duplicate PO number) is enforced by the database's UNIQUE constraint on every write;
// see routes/pos.js. A saved PO therefore can never hold a duplicate number.
import { lineAmountTimes1000 } from './money.js';

const TOLERANCE_PAISE = 100n; // ₹1

/**
 * @param {object} po { po_number, po_date, vendor_name, document_total_paise,
 *                      line_items: [{ sku, description, quantity_milli, unit_price_paise, line_total_paise }] }
 * @returns {{ passed, errors: [{field, message}], line_items_checked, calculated_total_paise, totals_match }}
 */
export function runChecks(po) {
  const errors = [];
  const add = (field, message) => errors.push({ field, message });

  // 1. Required fields
  if (!po.po_number) add('po_number', 'PO number is required.');
  if (!po.po_date) add('po_date', 'PO date is required.');
  if (!po.vendor_name) add('vendor_name', 'Vendor name is required.');
  if (po.document_total_paise === null || po.document_total_paise === undefined) {
    add('document_total', 'PO total is required.');
  } else if (po.document_total_paise <= 0) {
    add('document_total', 'PO total must be greater than zero.');
  }

  const lines = po.line_items || [];
  let calculated = 0n;
  let allLinesHaveTotals = lines.length > 0;

  lines.forEach((li, i) => {
    const f = (name) => `line_items[${i}].${name}`;
    const row = `Line ${i + 1}`;
    if (!li.sku && !li.description) add(f('description'), `${row}: enter a SKU or description.`);

    // 2. Valid numbers
    const qtyOk = li.quantity_milli !== null && li.quantity_milli !== undefined && li.quantity_milli > 0;
    const priceOk = li.unit_price_paise !== null && li.unit_price_paise !== undefined && li.unit_price_paise > 0;
    if (!qtyOk) add(f('quantity'), `${row}: quantity must be a positive number.`);
    if (!priceOk) add(f('unit_price'), `${row}: unit price must be a positive amount.`);

    const hasTotal = li.line_total_paise !== null && li.line_total_paise !== undefined;
    if (!hasTotal) {
      add(f('line_total'), `${row}: line total is required.`);
      allLinesHaveTotals = false;
      return;
    }
    calculated += BigInt(li.line_total_paise);

    // 3. Line maths: qty x unit price = line total, within ₹1 (compared exactly, scaled by 1000)
    if (qtyOk && priceOk) {
      const expectedTimes1000 = lineAmountTimes1000(li.quantity_milli, li.unit_price_paise);
      const diff = expectedTimes1000 - BigInt(li.line_total_paise) * 1000n;
      if ((diff < 0n ? -diff : diff) > TOLERANCE_PAISE * 1000n) {
        const expected = expectedTimes1000 / 1000n; // paise, truncated, for the message only
        add(f('line_total'), `${row}: quantity × unit price = ₹${fmt(expected)}, but the line total says ₹${fmt(BigInt(li.line_total_paise))}.`);
      }
    }
  });

  // 4. PO maths: sum of line totals = PO total, within ₹1
  let totalsMatch = null;
  const lineItemsChecked = lines.length > 0;
  if (lineItemsChecked && allLinesHaveTotals && po.document_total_paise !== null && po.document_total_paise !== undefined) {
    const diff = calculated - BigInt(po.document_total_paise);
    totalsMatch = (diff < 0n ? -diff : diff) <= TOLERANCE_PAISE;
    if (!totalsMatch) {
      add('document_total', `Line items add up to ₹${fmt(calculated)}, but the PO total says ₹${fmt(BigInt(po.document_total_paise))}.`);
    }
  }

  return {
    passed: errors.length === 0,
    errors,
    line_items_checked: lineItemsChecked, // false -> UI shows "Line items not checked"
    calculated_total_paise: lineItemsChecked && allLinesHaveTotals ? Number(calculated) : null,
    totals_match: totalsMatch,
  };
}

function fmt(paise) {
  const neg = paise < 0n;
  const abs = neg ? -paise : paise;
  const whole = (abs / 100n).toString();
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${rest ? `${rest},` : ''}${last3}.${(abs % 100n).toString().padStart(2, '0')}`;
}
