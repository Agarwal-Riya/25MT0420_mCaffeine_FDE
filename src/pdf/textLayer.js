// Reads the PDF's text layer with pdf.js and rebuilds visual rows from item positions.
// We keep x positions because PO tables are columns: knowing *where* a number sits tells us
// whether it is a quantity, a unit price or an amount.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const MAX_PAGES = 10;
const ROW_TOLERANCE = 3; // points; items whose baselines differ by less than this are on the same row
const CELL_GAP = 6; // points; items closer than this are glued into one cell

/**
 * @returns {Promise<{ pageCount, rows: Array<{ page, y, items: Array<{text,x0,x1}>, cells: Array<{text,x0,x1}> }> }>}
 */
export async function readTextLayer(buffer) {
  const doc = await getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false, // never execute font/PostScript code from an untrusted file
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  }).promise;

  const rows = [];
  try {
    const pages = Math.min(doc.numPages, MAX_PAGES);
    for (let p = 1; p <= pages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const items = content.items
        .filter((it) => typeof it.str === 'string' && it.str.trim() !== '')
        .map((it) => ({
          text: it.str.replace(/\s+/g, ' ').trim(),
          x0: it.transform[4],
          x1: it.transform[4] + (it.width || 0),
          y: it.transform[5],
        }))
        .sort((a, b) => b.y - a.y || a.x0 - b.x0);

      const pageRows = [];
      for (const it of items) {
        const row = pageRows.find((r) => Math.abs(r.y - it.y) <= ROW_TOLERANCE);
        if (row) row.items.push(it);
        else pageRows.push({ page: p, y: it.y, items: [it] });
      }
      for (const r of pageRows) {
        r.items.sort((a, b) => a.x0 - b.x0);
        r.cells = mergeCells(r.items);
      }
      pageRows.sort((a, b) => b.y - a.y);
      rows.push(...pageRows);
      page.cleanup();
    }
    return { pageCount: doc.numPages, rows };
  } finally {
    await doc.destroy();
  }
}

function mergeCells(items) {
  const cells = [];
  for (const it of items) {
    const last = cells[cells.length - 1];
    if (last && it.x0 - last.x1 < CELL_GAP) {
      last.text = `${last.text} ${it.text}`;
      last.x1 = Math.max(last.x1, it.x1);
    } else {
      cells.push({ text: it.text, x0: it.x0, x1: it.x1 });
    }
  }
  return cells;
}

export function rowText(row) {
  return row.cells.map((c) => c.text).join('\t');
}
