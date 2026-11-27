// Money handling. Amounts are kept as integer paise; quantities as integer thousandths ("milli-units").
// Parsing is done on the string digits, so no value ever passes through floating point.

const CURRENCY = /^(?:₹|rs\.?|inr)\s*/i;

function cleanNumberText(input) {
  if (input === null || input === undefined) return '';
  let s = String(input).trim();
  if (!s) return '';
  s = s.replace(CURRENCY, '').replace(/\s*(?:\/-)$/, '').trim(); // "Rs. 1,200/-"
  return s.replace(/,/g, '').replace(/\s+/g, '');
}

function toScaledInt(input, decimals) {
  const s = cleanNumberText(input);
  if (!s) return { empty: true };
  const m = new RegExp(`^(-?)(\\d+)(?:\\.(\\d{1,${decimals}}))?$`).exec(s);
  if (!m) return { error: true };
  const [, sign, whole, frac = ''] = m;
  const value = BigInt(whole) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, '0') || '0');
  const signed = sign ? -value : value;
  if (signed > BigInt(Number.MAX_SAFE_INTEGER) || signed < -BigInt(Number.MAX_SAFE_INTEGER)) return { error: true };
  return { value: Number(signed) };
}

// "₹1,24,500.00", "Rs. 124500", "INR 1,24,500", "124,500" -> 12450000
// Returns { value } | { empty: true } | { error: true }
export function parsePaise(input) {
  return toScaledInt(input, 2);
}

// "500", "1,200", "12.5" -> 500000, 1200000, 12500
export function parseQuantityMilli(input) {
  return toScaledInt(input, 3);
}

export function paiseToString(paise) {
  if (paise === null || paise === undefined) return null;
  const neg = paise < 0;
  const abs = BigInt(Math.abs(Number(paise)));
  const s = `${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
  return neg ? `-${s}` : s;
}

export function milliToString(milli) {
  if (milli === null || milli === undefined) return null;
  const abs = BigInt(Math.abs(Number(milli)));
  const whole = abs / 1000n;
  const frac = String(abs % 1000n).padStart(3, '0').replace(/0+$/, '');
  return `${milli < 0 ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`;
}

// Postgres NUMERIC(14,3) comes back as a string like "500.000".
export function numericToMilli(numeric) {
  if (numeric === null || numeric === undefined) return null;
  return parseQuantityMilli(numeric).value ?? null;
}

// Exact: quantity (milli) x unit price (paise) / 1000, as a BigInt numerator over 1000.
export function lineAmountTimes1000(qtyMilli, unitPricePaise) {
  return BigInt(qtyMilli) * BigInt(unitPricePaise);
}

// Indian digit grouping for display: 12450000 -> "1,24,500.00"
export function formatINR(paise) {
  if (paise === null || paise === undefined) return '';
  const [whole, frac] = paiseToString(paise).replace('-', '').split('.');
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${paise < 0 ? '-' : ''}${rest ? `${rest},` : ''}${last3}.${frac}`;
}
