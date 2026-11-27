// API tests against a real (embedded) Postgres: every permission rule from section 3 of the brief,
// called directly as curl/Postman would, bypassing the UI.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import request from 'supertest';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const PASSWORD = `t-${Math.random().toString(36).slice(2)}`; // throwaway DB, random each run
const PORT = 54000 + Math.floor(Math.random() * 1000);

let pg; let app; let pool; let agents;

before(async () => {
  pg = new EmbeddedPostgres({ databaseDir: path.join(os.tmpdir(), `po-test-${process.pid}-${Date.now()}`), user: 'postgres', password: 'pw', port: PORT, persistent: false, onLog: () => {}, onError: () => {} });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase('po_test');
  Object.assign(process.env, {
    DATABASE_URL: `postgres://postgres:pw@localhost:${PORT}/po_test`, DATABASE_SSL: 'false',
    JWT_SECRET: 'test-secret-test-secret-test-secret-123', STORAGE_DRIVER: 'local', NODE_ENV: 'test',
  });
  ({ pool } = await import('../src/db.js'));
  await pool.query(fs.readFileSync(path.join(fixtures, '..', '..', 'db', 'schema.sql'), 'utf8'));
  const bcrypt = (await import('bcryptjs')).default;
  const hash = await bcrypt.hash(PASSWORD, 4);
  for (const [u, c, a] of [['creator1', true, false], ['creator2', true, false], ['approver1', false, true], ['lead1', true, true]]) {
    await pool.query('INSERT INTO users (username, display_name, password_hash, is_creator, is_approver) VALUES ($1,$1,$2,$3,$4)', [u, hash, c, a]);
  }
  app = (await import('../src/app.js')).createApp();
  agents = {};
  for (const u of ['creator1', 'creator2', 'approver1', 'lead1']) {
    agents[u] = request.agent(app);
    const res = await agents[u].post('/api/auth/login').send({ username: u, password: PASSWORD });
    assert.equal(res.status, 200);
  }
});

after(async () => {
  await pool?.end();
  await pg?.stop();
});

beforeEach(async () => {
  await pool.query('TRUNCATE po_actions, po_line_items, purchase_orders RESTART IDENTITY CASCADE');
});

const goodPO = (n = 'PO-T-1') => ({
  po_number: n, po_date: '15-11-2026', vendor_name: 'ABC Industries', document_total: '₹1,24,500.00',
  line_items: [
    { sku: 'MC-001', description: 'Body Wash 200ml', quantity: '500', unit_price: '120.00', line_total: '60,000.00' },
    { sku: 'MC-014', description: 'Coffee Face Scrub', quantity: '300', unit_price: '95', line_total: '28500' },
    { sku: 'HY-203', description: 'Sunscreen', quantity: '200', unit_price: 'Rs. 180', line_total: 'INR 36,000' },
  ],
});

async function createSubmitted(agent = agents.creator1, n = 'PO-T-1') {
  const { body } = await agent.post('/api/pos').send(goodPO(n)).expect(201);
  await agent.post(`/api/pos/${body.po.id}/submit`).expect(200);
  return body.po.id;
}

test('login: wrong password is refused, password is stored hashed', async () => {
  const res = await request(app).post('/api/auth/login').send({ username: 'creator1', password: 'nope' });
  assert.equal(res.status, 401);
  const { rows } = await pool.query("SELECT password_hash FROM users WHERE username='creator1'");
  assert.match(rows[0].password_hash, /^\$2[aby]\$/);
});

test('rule 1: no valid login -> 401', async () => {
  await request(app).get('/api/pos').expect(401);
  await request(app).post('/api/pos/1/approve').expect(401);
  await request(app).get('/api/pos').set('Cookie', 'po_session=forged.token.value').expect(401);
});

test('rule 2: only approvers can approve or reject (403)', async () => {
  const id = await createSubmitted();
  await agents.creator2.post(`/api/pos/${id}/approve`).expect(403);
  await agents.creator2.post(`/api/pos/${id}/reject`).send({ reason: 'x' }).expect(403);
});

test('rule 3: nobody approves their own PO, even with both roles', async () => {
  const id = await createSubmitted(agents.lead1, 'PO-LEAD-1');
  const res = await agents.lead1.post(`/api/pos/${id}/approve`);
  assert.equal(res.status, 403);
  await agents.lead1.post(`/api/pos/${id}/reject`).send({ reason: 'mine' }).expect(403);
  await agents.approver1.post(`/api/pos/${id}/approve`).expect(200);
});

test('rule 4: creators only see and touch their own POs (404 otherwise); edits only in DRAFT/REJECTED', async () => {
  const { body } = await agents.creator1.post('/api/pos').send(goodPO()).expect(201);
  const id = body.po.id;
  await agents.creator2.get(`/api/pos/${id}`).expect(404);
  await agents.creator2.put(`/api/pos/${id}`).send(goodPO('HACK')).expect(404);
  await agents.creator2.post(`/api/pos/${id}/submit`).expect(404);
  await agents.creator2.get(`/api/pos/${id}/pdf`).expect(404);
  const list = await agents.creator2.get('/api/pos').expect(200);
  assert.equal(list.body.pos.length, 0);
  await agents.creator1.post(`/api/pos/${id}/submit`).expect(200);
  await agents.creator1.put(`/api/pos/${id}`).send(goodPO()).expect(409); // locked while SUBMITTED
});

test('rule 5: only SUBMITTED can be decided; a second approve is refused (409)', async () => {
  const { body } = await agents.creator1.post('/api/pos').send(goodPO()).expect(201);
  // A draft is invisible to approvers, so it can't be approved.
  await agents.approver1.post(`/api/pos/${body.po.id}/approve`).expect(404);
  await agents.creator1.post(`/api/pos/${body.po.id}/submit`).expect(200);
  await agents.approver1.post(`/api/pos/${body.po.id}/approve`).expect(200);
  await agents.approver1.post(`/api/pos/${body.po.id}/approve`).expect(409);
  await agents.lead1.post(`/api/pos/${body.po.id}/reject`).send({ reason: 'late' }).expect(409);
  await agents.creator1.put(`/api/pos/${body.po.id}`).send(goodPO()).expect(409); // APPROVED is final
});

test('approve is atomic: two simultaneous approvals, exactly one succeeds', async () => {
  const id = await createSubmitted();
  const results = await Promise.all([
    agents.approver1.post(`/api/pos/${id}/approve`),
    agents.lead1.post(`/api/pos/${id}/approve`),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const { rows } = await pool.query("SELECT count(*)::int AS n FROM po_actions WHERE po_id=$1 AND action='APPROVE'", [id]);
  assert.equal(rows[0].n, 1);
});

test('rule 6: rejection needs a non-empty reason', async () => {
  const id = await createSubmitted();
  await agents.approver1.post(`/api/pos/${id}/reject`).send({}).expect(400);
  await agents.approver1.post(`/api/pos/${id}/reject`).send({ reason: '   ' }).expect(400);
  await agents.approver1.post(`/api/pos/${id}/reject`).send({ reason: 'Rate looks wrong' }).expect(200);
});

test('rule 7: approvers see SUBMITTED POs from all creators but cannot edit them', async () => {
  await createSubmitted(agents.creator1, 'PO-A');
  await createSubmitted(agents.creator2, 'PO-B');
  await agents.creator2.post('/api/pos').send(goodPO('PO-DRAFT')).expect(201);
  const { body } = await agents.approver1.get('/api/pos?view=queue').expect(200);
  assert.deepEqual(body.pos.map((p) => p.po_number).sort(), ['PO-A', 'PO-B']);
  await agents.approver1.put(`/api/pos/${body.pos[0].id}`).send(goodPO('X')).expect(403);
  await agents.lead1.put(`/api/pos/${body.pos[0].id}`).send(goodPO('X')).expect(403);
});

test('full flow: reject -> edit same PO -> resubmit -> approve, with append-only history', async () => {
  const id = await createSubmitted();
  await agents.approver1.post(`/api/pos/${id}/reject`).send({ reason: 'Wrong vendor' }).expect(200);
  await agents.creator1.put(`/api/pos/${id}`).send({ ...goodPO(), vendor_name: 'ABC Industries Pvt Ltd' }).expect(200);
  await agents.creator1.post(`/api/pos/${id}/submit`).expect(200);
  const { body } = await agents.approver1.post(`/api/pos/${id}/approve`).expect(200);
  assert.equal(body.po.status, 'APPROVED');
  assert.deepEqual(body.po.history.map((h) => [h.action, h.actor_username]), [
    ['CREATE', 'creator1'], ['SUBMIT', 'creator1'], ['REJECT', 'approver1'], ['RESUBMIT', 'creator1'], ['APPROVE', 'approver1'],
  ]);
  assert.equal(body.po.history[2].remark, 'Wrong vendor');
  await assert.rejects(pool.query('UPDATE po_actions SET remark = $1', ['tampered']), /append-only/);
  await assert.rejects(pool.query('DELETE FROM po_actions'), /append-only/);
});

test('checks run again on submit: a PO with bad maths cannot be submitted', async () => {
  const bad = { ...goodPO(), document_total: '1,42,500' };
  const { body } = await agents.creator1.post('/api/pos').send(bad).expect(201);
  const res = await agents.creator1.post(`/api/pos/${body.po.id}/submit`);
  assert.equal(res.status, 422);
  assert.ok(res.body.details.some((d) => d.field === 'document_total'));
});

test('upload: sample 1 -> DRAFT with lines; sample 3 duplicate is stopped without leaking the owner', async () => {
  const up = await agents.creator1.post('/api/pos/upload').attach('file', path.join(fixtures, 'sample_1_digital.pdf')).expect(201);
  assert.equal(up.body.po.status, 'DRAFT');
  assert.equal(up.body.po.extraction_method, 'text_layer');
  assert.equal(up.body.po.line_items.length, 5);
  assert.equal(up.body.po.checks.passed, true);
  const pdf = await agents.creator1.get(`/api/pos/${up.body.po.id}/pdf`).expect(200);
  assert.equal(pdf.headers['content-type'], 'application/pdf');

  const dup = await agents.creator2.post('/api/pos/upload').attach('file', path.join(fixtures, 'sample_3_resent.pdf'));
  assert.equal(dup.status, 409);
  assert.match(dup.body.error, /already exists/);
  assert.doesNotMatch(JSON.stringify(dup.body), /creator1|ABC Industries/);
});

test('upload: sample 2 is flagged; sample 4 becomes a blank manual-entry draft', async () => {
  const s2 = await agents.creator1.post('/api/pos/upload').attach('file', path.join(fixtures, 'sample_2_mismatch.pdf')).expect(201);
  assert.equal(s2.body.po.totals_match, false);
  const s4 = await agents.creator1.post('/api/pos/upload').attach('file', path.join(fixtures, 'sample_4_garbled.pdf')).expect(201);
  assert.equal(s4.body.extraction.readable, false);
  assert.equal(s4.body.po.extraction_method, 'manual');
  assert.equal(s4.body.po.po_number, null);
  assert.equal(s4.body.po.has_pdf, true);
});

test('upload: non-PDF and approver-only users are refused', async () => {
  await agents.creator1.post('/api/pos/upload').attach('file', Buffer.from('hello'), 'x.pdf').expect(400);
  await agents.approver1.post('/api/pos/upload').attach('file', path.join(fixtures, 'sample_1_digital.pdf')).expect(403);
});

test('duplicate PO number is also blocked on edit (database unique constraint)', async () => {
  await agents.creator1.post('/api/pos').send(goodPO('PO-DUP')).expect(201);
  const { body } = await agents.creator2.post('/api/pos').send(goodPO('PO-OTHER')).expect(201);
  const res = await agents.creator2.put(`/api/pos/${body.po.id}`).send(goodPO('po-dup'));
  assert.equal(res.status, 409);
});

test('bad input formats get 400 with field details; malformed JSON gets a friendly 400', async () => {
  const res = await agents.creator1.post('/api/pos').send({ ...goodPO(), po_date: '31-31-2026', document_total: 'lots' });
  assert.equal(res.status, 400);
  assert.deepEqual(res.body.details.map((d) => d.field).sort(), ['document_total', 'po_date']);
  const bad = await agents.creator1.post('/api/pos').set('Content-Type', 'application/json').send('{oops');
  assert.equal(bad.status, 400);
  assert.doesNotMatch(bad.text, /at .*\.js/); // no stack trace
});

test('/health reports the database', async () => {
  const res = await request(app).get('/health').expect(200);
  assert.equal(res.body.database, 'ok');
});
