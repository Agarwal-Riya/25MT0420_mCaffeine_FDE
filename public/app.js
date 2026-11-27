// Single-page UI in plain JavaScript. All rules are enforced by the server; the UI only hides
// buttons that the server would refuse anyway. Everything is rendered with textContent (no innerHTML
// with data), so text from PDFs can't inject markup.

const app = document.getElementById('app');
const userbox = document.getElementById('userbox');
let me = null;
let listView = null;

// ---------- tiny helpers ----------
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

function toast(msg, isError = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = `toast${isError ? ' error' : ''}`;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 4500);
}

class ApiError extends Error {
  constructor(status, body) { super(body?.error || `Request failed (${status})`); this.status = status; this.body = body; }
}

async function api(method, url, body, isForm = false) {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (body !== undefined) {
    if (isForm) opts.body = body;
    else { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    throw new ApiError(0, { error: 'Could not reach the server. Check your connection and try again.' });
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.endsWith('/login')) { me = null; renderUser(); location.hash = '#/login'; }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

// "12450000" paise-style string "124500.00" -> "1,24,500.00"
function inr(amount) {
  if (amount === null || amount === undefined || amount === '') return '—';
  const [whole, frac = '00'] = String(amount).replace('-', '').split('.');
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${String(amount).startsWith('-') ? '-' : ''}₹${rest ? `${rest},` : ''}${last3}.${frac.padEnd(2, '0')}`;
}
function group(amount) {
  if (amount === null || amount === undefined || amount === '') return '';
  if (!/^-?\d+(\.\d+)?$/.test(String(amount))) return amount; // user-typed text: show as typed
  return inr(amount).replace('₹', '');
}
function displayDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}-${m}-${y}`;
}
function istTime(ts) {
  return new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' IST';
}
const render = (...nodes) => app.replaceChildren(...nodes.flat().filter((n) => n !== null && n !== undefined && n !== false));
const badge = (status) => h('span', { class: `badge ${status}` }, status);

// ---------- routing ----------
window.addEventListener('hashchange', route);
async function route() {
  const hash = location.hash || '#/';
  if (!me) {
    try { me = (await api('GET', '/api/auth/me')).user; } catch { me = null; }
    renderUser();
  }
  if (!me) return renderLogin();
  const m = /^#\/po\/(\d+)$/.exec(hash);
  if (m) return renderPO(Number(m[1]));
  if (hash === '#/new') return renderNew();
  return renderList();
}

function renderUser() {
  userbox.replaceChildren();
  listView = null; // each user starts on their own default tab
  if (!me) return;
  userbox.append(
    h('span', {}, `${me.display_name} (${me.username}) · ${me.roles.map((r) => r.toLowerCase()).join(' + ')}`),
    h('button', { class: 'link', onclick: async () => { await api('POST', '/api/auth/logout').catch(() => {}); me = null; renderUser(); location.hash = '#/login'; route(); } }, 'Log out'),
  );
}

// ---------- login ----------
function renderLogin() {
  const err = h('div');
  const form = h('form', { class: 'card login', onsubmit: async (e) => {
    e.preventDefault();
    err.replaceChildren();
    const btn = form.querySelector('button'); btn.disabled = true;
    try {
      me = (await api('POST', '/api/auth/login', { username: form.username.value, password: form.password.value })).user;
      renderUser();
      location.hash = '#/';
      route();
    } catch (e2) {
      err.append(h('div', { class: 'notice error' }, e2.message));
    } finally { btn.disabled = false; }
  } },
  h('h1', {}, 'Sign in'),
  h('p', { class: 'muted small' }, 'PEP Brands purchase order approvals'),
  err,
  h('label', { for: 'username' }, 'Username'), h('input', { id: 'username', name: 'username', autocomplete: 'username', required: true }),
  h('div', { style: 'height:10px' }),
  h('label', { for: 'password' }, 'Password'), h('input', { id: 'password', name: 'password', type: 'password', autocomplete: 'current-password', required: true }),
  h('div', { style: 'height:16px' }),
  h('button', { class: 'primary', type: 'submit' }, 'Sign in'));
  app.replaceChildren(form);
  form.username.focus();
}

// ---------- list ----------
async function renderList() {
  const isCreator = me.roles.includes('CREATOR');
  const isApprover = me.roles.includes('APPROVER');
  if (!listView) listView = isApprover && !isCreator ? 'queue' : 'mine';
  const tabs = [];
  if (isCreator) tabs.push(['mine', 'My POs']);
  if (isApprover) tabs.push(['queue', 'Awaiting my decision'], ['all', 'All POs I can see']);

  const body = h('div', {}, h('p', { class: 'muted' }, 'Loading…'));
  render(
    h('div', { class: 'row' },
      h('h1', {}, 'Purchase orders'), h('span', { class: 'spacer' }),
      isCreator && h('a', { class: 'btn', href: '#/new' }, '+ New PO')),
    h('div', { style: 'height:12px' }),
    tabs.length > 1 && h('div', { class: 'tabs', role: 'tablist' },
      tabs.map(([key, label]) => h('button', { class: listView === key ? 'active' : '', role: 'tab', onclick: () => { listView = key; renderList(); } }, label))),
    h('div', { class: 'card' }, body),
  );

  try {
    const { pos } = await api('GET', `/api/pos?view=${listView}`);
    if (!pos.length) {
      body.replaceChildren(h('p', { class: 'muted' }, listView === 'queue' ? 'Nothing is waiting for your decision.' : 'No purchase orders yet.'));
      return;
    }
    body.replaceChildren(h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'PO number'), h('th', {}, 'Date'), h('th', {}, 'Vendor'), h('th', { class: 'num' }, 'Total'), h('th', {}, 'Creator'), h('th', {}, 'Status'))),
      h('tbody', {}, pos.map((p) => h('tr', { class: 'clickable', tabindex: 0, onclick: () => { location.hash = `#/po/${p.id}`; }, onkeydown: (e) => { if (e.key === 'Enter') location.hash = `#/po/${p.id}`; } },
        h('td', {}, p.po_number || h('span', { class: 'muted' }, '(no number yet)')),
        h('td', {}, displayDate(p.po_date)),
        h('td', {}, p.vendor_name || ''),
        h('td', { class: 'num' }, inr(p.document_total)),
        h('td', {}, p.is_mine ? 'You' : p.creator_name),
        h('td', {}, badge(p.status)))))));
  } catch (e) {
    body.replaceChildren(h('div', { class: 'notice error' }, e.message));
  }
}

// ---------- new PO ----------
function renderNew() {
  if (!me.roles.includes('CREATOR')) { location.hash = '#/'; return; }
  const status = h('div');
  const input = h('input', { type: 'file', accept: 'application/pdf,.pdf', id: 'pdf' });
  const zone = h('div', { class: 'dropzone' },
    h('p', {}, 'Drop a PO PDF here, or choose a file (max 5 MB).'), input);

  async function send(file) {
    status.replaceChildren(h('div', { class: 'notice info' }, `Reading ${file.name}…`));
    if (file.size > 5 * 1024 * 1024) { status.replaceChildren(h('div', { class: 'notice error' }, 'The PDF is larger than 5 MB.')); return; }
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await api('POST', '/api/pos/upload', fd, true);
      location.hash = `#/po/${res.po.id}`;
    } catch (e) {
      status.replaceChildren(h('div', { class: 'notice error' }, e.message));
    }
  }
  input.addEventListener('change', () => input.files[0] && send(input.files[0]));
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('drag'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('drag'); if (e.dataTransfer.files[0]) send(e.dataTransfer.files[0]); });

  render(
    h('a', { href: '#/' }, '← Back'),
    h('h1', {}, 'New purchase order'),
    h('div', { class: 'card' }, h('h2', {}, 'Upload a PDF'), status, zone,
      h('p', { class: 'muted small' }, 'Digital PDFs are read automatically. Scans or garbled PDFs are stored, and you fill in the details by hand.')),
    h('div', { class: 'card' }, h('h2', {}, 'No PDF?'),
      h('button', { onclick: async () => {
        try { const res = await api('POST', '/api/pos', {}); location.hash = `#/po/${res.po.id}`; } catch (e) { toast(e.message, true); }
      } }, 'Enter a PO by hand')),
  );
}

// ---------- PO page ----------
async function renderPO(id) {
  app.replaceChildren(h('p', { class: 'muted' }, 'Loading…'));
  let po;
  try {
    po = (await api('GET', `/api/pos/${id}`)).po;
  } catch (e) {
    render(h('a', { href: '#/' }, '← Back'), h('div', { class: 'notice error' }, e.status === 404 ? 'This PO does not exist or you do not have access to it.' : e.message));
    return;
  }
  drawPO(po);
}

function drawPO(po, extraErrors = []) {
  const editable = po.permissions.can_edit;
  const errors = [...extraErrors];
  // Server checks always shown; format errors from a failed save are merged in.
  for (const e of po.checks.errors) if (!errors.some((x) => x.field === e.field && x.message === e.message)) errors.push(e);
  const errorsFor = (field) => errors.filter((e) => e.field === field);

  const field = (name, label, value, opts = {}) => {
    const errs = errorsFor(name);
    return h('div', {},
      h('label', { for: `f-${name}` }, label),
      h('input', { id: `f-${name}`, name, value: value ?? '', disabled: !editable, class: errs.length ? 'bad' : '', placeholder: opts.placeholder, inputmode: opts.inputmode, 'aria-invalid': errs.length ? 'true' : null }),
      errs.map((e) => h('div', { class: 'field-error' }, e.message)));
  };

  // Line items table
  const tbody = h('tbody');
  const addRow = (li = {}, index = tbody.children.length) => {
    const cell = (key, val, numeric) => {
      const errs = errorsFor(`line_items[${index}].${key}`);
      return h('td', { class: numeric ? 'num' : '' },
        h('input', { 'data-key': key, value: val ?? '', disabled: !editable, class: errs.length ? 'bad' : '', inputmode: numeric ? 'decimal' : null, 'aria-label': key.replace('_', ' '), title: errs.map((e) => e.message).join(' ') || null }),
        errs.map((e) => h('div', { class: 'field-error' }, e.message)));
    };
    const tr = h('tr', {},
      cell('sku', li.sku), cell('description', li.description),
      cell('quantity', li.quantity, true), cell('unit_price', group(li.unit_price), true), cell('line_total', group(li.line_total), true),
      editable ? h('td', {}, h('button', { class: 'link', title: 'Remove line', 'aria-label': 'Remove line', onclick: () => tr.remove() }, '✕')) : null);
    // Convenience: fill an empty line total from qty × price (the user can still overwrite it).
    if (editable) {
      tr.querySelector('[data-key="unit_price"]').addEventListener('change', () => {
        const total = tr.querySelector('[data-key="line_total"]');
        const q = Number(tr.querySelector('[data-key="quantity"]').value.replace(/[,₹\s]|rs\.?|inr/gi, ''));
        const p = Number(tr.querySelector('[data-key="unit_price"]').value.replace(/[,₹\s]|rs\.?|inr/gi, ''));
        if (!total.value && q > 0 && p > 0) total.value = (Math.round(q * p * 100) / 100).toFixed(2);
      });
    }
    tbody.append(tr);
  };
  po.line_items.forEach((li, i) => addRow(li, i));

  const collect = () => ({
    po_number: app.querySelector('[name="po_number"]').value,
    po_date: app.querySelector('[name="po_date"]').value,
    vendor_name: app.querySelector('[name="vendor_name"]').value,
    document_total: app.querySelector('[name="document_total"]').value,
    line_items: [...tbody.children].map((tr) => Object.fromEntries([...tr.querySelectorAll('input')].map((i) => [i.dataset.key, i.value]))),
  });

  async function save({ quiet = false } = {}) {
    try {
      const res = await api('PUT', `/api/pos/${po.id}`, collect());
      if (!quiet) toast(res.po.checks.passed ? 'Saved. All checks pass.' : 'Saved. Some checks still need attention.');
      return res.po;
    } catch (e) {
      drawPOWithInputs(e.body?.details || []);
      toast(e.message, true);
      return null;
    }
  }
  // Re-render keeping what the user typed, with the server's format errors highlighted.
  function drawPOWithInputs(details) {
    const typed = collect();
    drawPO({ ...po, ...typed, line_items: typed.line_items }, details);
  }

  const checksPanel = (() => {
    const c = po.checks;
    const items = [];
    if (c.passed) items.push(h('div', { class: 'notice ok' }, '✓ All checks pass.'));
    else items.push(h('div', { class: 'notice error' }, h('strong', {}, `${errors.length} problem${errors.length === 1 ? '' : 's'} to fix before submitting:`), h('ul', {}, errors.map((e) => h('li', {}, e.message)))));
    if (!c.line_items_checked) items.push(h('div', { class: 'notice warn' }, 'Line items not checked: this PO has no line items, so the total could not be verified against them.'));
    else if (po.calculated_total !== null) {
      items.push(h('p', { class: 'small muted' }, `Line items add up to ${inr(po.calculated_total)}; PO total is ${inr(po.document_total)}. `,
        po.totals_match ? '✓ Totals match.' : '✗ Totals do not match.'));
    }
    return items;
  })();

  const extractionBanner = (() => {
    const out = [];
    const note = po.extraction_note || '';
    if (po.extraction_method === 'manual' && po.has_pdf) out.push(h('div', { class: 'notice warn' }, note));
    if (po.extraction_method === 'text_layer' && note.includes('check:')) out.push(h('div', { class: 'notice warn' }, note));
    out.push(h('p', { class: 'small muted' }, `Extraction method: ${po.extraction_method === 'text_layer' ? 'read automatically from the PDF text layer' : 'entered by hand'}.`));
    return out;
  })();

  const actions = h('div', { class: 'row' });
  if (editable) {
    actions.append(
      h('button', { onclick: async () => { const fresh = await save(); if (fresh) drawPO(fresh); } }, 'Save draft'),
      h('button', { class: 'primary', onclick: async () => {
        const fresh = await save({ quiet: true });
        if (!fresh) return;
        try {
          const res = await api('POST', `/api/pos/${po.id}/submit`);
          toast(po.status === 'REJECTED' ? 'Resubmitted for approval.' : 'Submitted for approval.');
          drawPO(res.po);
        } catch (e) {
          drawPO(fresh, e.body?.details || []);
          toast(e.message, true);
        }
      } }, po.status === 'REJECTED' ? 'Save & resubmit' : 'Save & submit for approval'));
  }
  if (po.permissions.can_decide) {
    const reason = h('textarea', { rows: 2, placeholder: 'Reason (required to reject)', id: 'reason', 'aria-label': 'Rejection reason' });
    actions.append(
      h('button', { class: 'ok', onclick: async () => {
        try { const res = await api('POST', `/api/pos/${po.id}/approve`); toast('Approved.'); drawPO(res.po); } catch (e) { toast(e.message, true); }
      } }, 'Approve'),
      h('div', { style: 'flex:1;min-width:240px' }, reason),
      h('button', { class: 'danger', onclick: async () => {
        if (!reason.value.trim()) { reason.classList.add('bad'); reason.focus(); toast('Enter a reason to reject this PO.', true); return; }
        try { const res = await api('POST', `/api/pos/${po.id}/reject`, { reason: reason.value }); toast('Rejected.'); drawPO(res.po); } catch (e) { toast(e.message, true); }
      } }, 'Reject'));
  }

  const lockedNote = !editable && po.creator.id === me.id && ['SUBMITTED', 'APPROVED'].includes(po.status)
    ? h('div', { class: 'notice info' }, po.status === 'APPROVED' ? 'Approved. This PO is final.' : 'Submitted. It is locked while waiting for an approver.')
    : null;
  const ownSubmitted = po.status === 'SUBMITTED' && po.creator.id === me.id && me.roles.includes('APPROVER')
    ? h('div', { class: 'notice info' }, 'You created this PO, so another approver must decide it.') : null;

  render(
    h('a', { href: '#/' }, '← All POs'),
    h('div', { class: 'row', style: 'margin:8px 0 16px' },
      h('h1', {}, po.po_number || 'New PO (no number yet)'), badge(po.status), h('span', { class: 'spacer' }),
      po.has_pdf && h('a', { class: 'btn', href: `/api/pos/${po.id}/pdf`, target: '_blank', rel: 'noopener' }, 'Open original PDF')),
    h('p', { class: 'muted small' }, `Created by ${po.creator.id === me.id ? 'you' : po.creator.name}`),
    po.status === 'REJECTED' && po.rejection_reason && h('div', { class: 'notice error' }, h('strong', {}, 'Rejected: '), po.rejection_reason),
    lockedNote, ownSubmitted,
    h('div', { class: 'card' }, h('h2', {}, 'Checks'), checksPanel, extractionBanner),
    h('div', { class: 'card' }, h('h2', {}, 'PO details'),
      h('div', { class: 'grid' },
        field('po_number', 'PO number', po.po_number, { placeholder: 'e.g. PO-2026-001' }),
        field('po_date', 'PO date (DD-MM-YYYY)', /^\d{4}-\d{2}-\d{2}$/.test(po.po_date || '') ? displayDate(po.po_date) : po.po_date, { placeholder: 'e.g. 15-11-2026' }),
        field('vendor_name', 'Vendor', po.vendor_name),
        field('document_total', 'PO total (₹)', group(po.document_total), { placeholder: 'e.g. 1,24,500.00', inputmode: 'decimal' }))),
    h('div', { class: 'card' }, h('h2', {}, 'Line items'),
      h('table', { class: 'items' },
        h('thead', {}, h('tr', {}, h('th', {}, 'SKU'), h('th', {}, 'Description'), h('th', { class: 'num' }, 'Qty'), h('th', { class: 'num' }, 'Unit price (₹)'), h('th', { class: 'num' }, 'Line total (₹)'), editable ? h('th', {}) : null)),
        tbody),
      !po.line_items.length && !editable ? h('p', { class: 'muted' }, 'No line items.') : null,
      editable && h('button', { class: 'link', onclick: () => addRow() }, '+ Add line')),
    actions.children.length ? h('div', { class: 'card' }, actions) : null,
    h('div', { class: 'card' }, h('h2', {}, 'History'),
      h('ul', { class: 'history' }, po.history.map((a) => h('li', {},
        h('strong', {}, a.action), ` by ${a.actor_name} (${a.actor_username}) · `, h('span', { class: 'muted' }, istTime(a.created_at)),
        a.from_status ? h('span', { class: 'muted small' }, ` · ${a.from_status} → ${a.to_status}`) : null,
        a.remark ? h('div', { class: 'small' }, `Remark: ${a.remark}`) : null)))),
  );
}

route();
