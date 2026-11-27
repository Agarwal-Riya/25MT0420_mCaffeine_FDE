// Decides whether a text layer is usable. Two failure modes:
//  1. No text at all (a scan / photo): nothing to read.
//  2. Garbled text (broken font encoding): lots of characters, but they aren't words.
// Counting characters alone would accept case 2, so we also check that the text *makes sense*:
// most characters must be ordinary letters/digits/punctuation, and words we expect on any PO must appear.

const NORMAL_CHAR = /[A-Za-z0-9\s.,:;\-/#()&@%'"₹+*_|]/;
const EXPECTED_WORDS = [
  /purchase/i, /\border\b/i, /\bp\.?\s?o\b/i, /\btotal\b/i, /\bvendor|supplier\b/i,
  /\bqty|quantity\b/i, /\bprice|rate\b/i, /\bamount\b/i, /\bdate\b/i, /\bdescription|item|particulars\b/i,
];

export function assessReadability(rows) {
  const text = rows.map((r) => r.cells.map((c) => c.text).join(' ')).join('\n');
  const chars = [...text.replace(/\s/g, '')];
  if (chars.length < 40) {
    return { readable: false, reason: 'no_text', detail: 'The PDF has no text layer (it looks like a scan or photo).' };
  }
  const normal = chars.filter((ch) => NORMAL_CHAR.test(ch)).length;
  const normalRatio = normal / chars.length;
  const wordHits = EXPECTED_WORDS.filter((re) => re.test(text)).length;

  if (normalRatio < 0.9 || wordHits < 3) {
    return {
      readable: false,
      reason: 'garbled',
      detail: 'The PDF has a text layer, but it is garbled (not readable words).',
      metrics: { normalRatio: Number(normalRatio.toFixed(2)), wordHits },
    };
  }
  return { readable: true, metrics: { normalRatio: Number(normalRatio.toFixed(2)), wordHits } };
}
