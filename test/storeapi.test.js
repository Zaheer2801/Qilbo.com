// Organic signup: a new store makes an account at /start, answers the onboarding questions step by step,
// connects Gmail (mocked Google), and Qilbo pulls invoice emails into the store's files.
import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import assert from 'assert';
import worker from '../src/index.js';
import { cleanSection, needsEmail, summaryText } from '../src/storeapi.js';
import { gmailQuery, seal, unseal, isSalesMail } from '../src/gmail.js';
import { channelsOf, toEmailHtml } from '../src/mailer.js';

const raw = new DatabaseSync(':memory:');
raw.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
for (const f of ['v6_brain_findings.sql', 'v7_store_signups.sql', 'v8_store_intake.sql', 'v10_store_data.sql', 'v11_store_accounts.sql']) {
  const sql = fs.readFileSync(new URL('../migrate/' + f, import.meta.url), 'utf8').replace(/--.*$/gm, '');
  for (const st of sql.split(';').map((x) => x.trim()).filter(Boolean)) {
    try { raw.exec(st); } catch (e) { if (!/duplicate column|already exists/.test(e.message)) throw e; }
  }
}
const stmt = (sql) => ({ _b: [], bind(...a) { this._b = a; return this; },
  first() { return raw.prepare(sql).get(...this._b) || null; }, all() { return { results: raw.prepare(sql).all(...this._b) }; },
  run() { const r = raw.prepare(sql).run(...this._b); return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; } });
const db = { prepare: stmt, batch: async (list) => list.map((s) => s.run()) };
const r2 = new Map();
const env = { DB: db, FILES: { put: async (k, v) => r2.set(k, v), get: async (k) => (r2.has(k) ? { arrayBuffer: async () => r2.get(k) } : null) },
  OWNER_CHAT_ID: '100', TELEGRAM_BOT_TOKEN: 'T', INGEST_KEY: 'K', DASHBOARD_PASSWORD: 'pw', INTAKE_INBOX: 'qilbo.inbox@gmail.com', APP_URL: 'https://app.test' };
const waits = [];
const ctx = { waitUntil: (p) => waits.push(p) };
const settle = async () => { while (waits.length) await waits.shift(); };

// Google + Telegram mock
const sent = [];
const pdf = new TextEncoder().encode('%PDF-1.4 fake invoice');
globalThis.fetch = async (url, opt = {}) => {
  url = String(url);
  if (url === 'https://oauth2.googleapis.com/token') {
    const p = new URLSearchParams(opt.body);
    if (p.get('grant_type') === 'authorization_code') {
      const idt = 'x.' + Buffer.from(JSON.stringify({ email: 'sam.casper@gmail.com' })).toString('base64url') + '.y';
      return Response.json({ access_token: 'AT', refresh_token: 'RT-secret', id_token: idt });
    }
    assert.equal(p.get('refresh_token'), 'RT-secret', 'refresh token is decrypted before use');
    return Response.json({ access_token: 'AT2' });
  }
  if (url.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages?')) {
    const q = new URL(url).searchParams.get('q');
    if (q.includes('newer_than:60d')) return Response.json({ messages: [{ id: 'm3' }, { id: 'm4' }] });
    if (q.includes('after:') && q.includes('subject:("Daily Sales Report")')) {
      assert.match(q, /from:\(reports@clover\.com\) subject:\("Daily Sales Report"\)/, 'the owner\'s own rule is used');
      return Response.json({ messages: [{ id: 'm3' }] });
    }
    if (q.includes('after:')) {
      assert.match(q, /after:2026\/11\/27 before:2026\/12\/02/, 'range search looks one day past the end');
      return Response.json({ messages: [{ id: 'm3' }, { id: 'm4' }, { id: 'm5' }] });
    }
    assert.match(q, /from:\(reports@clover\.com OR orders@rndc\.com\)/, 'senders from onboarding are searched');
    return Response.json({ messages: [{ id: 'm1' }, { id: 'm2' }, { id: 'm6' }] });
  }
  if (url.includes('/messages/m1/attachments/')) return Response.json({ data: Buffer.from(pdf).toString('base64url') });
  if (url.includes('/messages/m2/attachments/')) return Response.json({ data: Buffer.from('Name,Items Sold,Net Sales\nX,1,2\n').toString('base64url') });
  if (url.endsWith('/messages/m1?format=full')) {
    return Response.json({ id: 'm1', internalDate: String(Date.parse('2026-11-30T15:00:00Z')), payload: { headers: [{ name: 'From', value: 'RNDC <orders@rndc.com>' }, { name: 'Subject', value: 'Invoice 5501' }],
      parts: [{ filename: '', mimeType: 'text/plain', body: {} }, { filename: 'INV5501.pdf', mimeType: 'application/pdf', body: { attachmentId: 'a1', size: 22 } }] } });
  }
  if (url.endsWith('/messages/m3?format=full') || url.endsWith('/messages/m4?format=full') || url.endsWith('/messages/m5?format=full')) {
    const id = url.match(/messages\/(m\d)\?/)[1];
    const subj = { m3: 'Daily Sales Report Nov 29, 2026 for Casper (1)', m4: 'Daily Sales Report Oct 01, 2026 for Casper (1)', m5: 'Lunch?' }[id];
    return Response.json({ id, internalDate: String(Date.parse('2026-11-30T12:00:00Z')), payload: { headers: [{ name: 'From', value: id === 'm5' ? 'friend@x.com' : 'Clover <reports@clover.com>' }, { name: 'Subject', value: subj }],
      parts: [{ filename: 'sales.csv', mimeType: 'text/csv', body: { attachmentId: 'a' + id, size: 40 } }] } });
  }
  if (/\/messages\/m[345]\/attachments\//.test(url)) return Response.json({ data: Buffer.from('Name,Items Sold,Net Sales\nY,2,4\n').toString('base64url') });
  if (url.endsWith('/messages/m6?format=full')) { // the owner's own daily-summary email with charts: not an invoice
    return Response.json({ id: 'm6', internalDate: String(Date.parse('2026-12-01T11:00:00Z')), payload: { headers: [{ name: 'From', value: 'Sam <sam.casper@gmail.com>' }, { name: 'Subject', value: 'Casper – daily summary 2026-12-01' }],
      parts: [{ filename: 'chart1.png', mimeType: 'image/png', body: { attachmentId: 'a6', size: 900 } }] } });
  }
  if (url.endsWith('/messages/m2?format=full')) {
    return Response.json({ id: 'm2', internalDate: String(Date.parse('2026-12-01T10:00:00Z')), payload: { headers: [{ name: 'From', value: 'Clover <reports@clover.com>' }, { name: 'Subject', value: 'Your daily report' }],
      parts: [{ filename: 'report.csv', mimeType: 'text/csv', body: { attachmentId: 'a2', size: 40 } }] } });
  }
  const method = url.split('/').pop();
  const body = opt.body && typeof opt.body === 'string' ? JSON.parse(opt.body) : {};
  sent.push({ method, body });
  if (method === 'getMe') return Response.json({ ok: true, result: { username: 'QilboBot' } });
  return Response.json({ ok: true, result: { message_id: 1 } });
};

let cookie = '';
const call = async (path, { method = 'GET', body, form, keep = true } = {}) => {
  const init = { method, headers: { cookie } };
  if (body) { init.body = JSON.stringify(body); init.headers['content-type'] = 'application/json'; }
  if (form) init.body = form;
  const res = await worker.fetch(new Request('https://app.test' + path, init), env, ctx);
  const sc = res.headers.get('set-cookie');
  if (sc && keep) cookie = sc.split(';')[0];
  await settle();
  return res;
};

// cleaning answers
assert.deepEqual(cleanSection('pos', { name: 'Clover', export_items: 'yes', junk: 1 }), { name: 'Clover', other: '', export_items: 'yes', back_office: null });
assert.equal(cleanSection('notify', { channels: ['email', 'sms'], brief_time: '7am' }).brief_time, '08:00');
assert.deepEqual(cleanSection('notify', { channels: ['email', 'sms'] }).channels, ['email']);
assert.equal(cleanSection('invoices', { distributors: [{ name: 'Weird <b>', method: 'fax' }] }).distributors[0].method, 'not_sure');
assert.equal(cleanSection('goals', { spirits: 300 }).spirits, 80);
assert.equal(needsEmail({ sales: { source: 'paper' }, invoices: { distributors: [{ method: 'email' }] } }), true);
assert.equal(needsEmail({ sales: { source: 'paper' } }), false);

// app page is served for /start paths (SPA)
let res = await call('/api/store/me');
assert.equal(res.status, 401, 'no session yet');

// signup: validation, then success with a session cookie
res = await call('/api/store/signup', { method: 'POST', body: { email: 'bad', password: '123' } });
assert.equal(res.status, 400);
assert.ok((await res.json()).errors.length >= 3);
res = await call('/api/store/signup', { method: 'POST', body: { name: 'Sam Lee', store_name: 'Casper Spirits', email: 'Sam@Casper.com', phone: '(512) 555-0100', password: 'longpass1', agree: true } });
assert.equal(res.status, 200);
const j = await res.json();
assert.match(j.code, /^QLB-\d{4}$/);
assert.match(cookie, /^qs=\d+\.\d+\.[\w-]+$/);
assert.ok(sent.some((m) => /Casper Spirits<\/b> \(QLB-\d+\) signed up in the app/.test(m.body.text || '')), 'Zaheer told about the signup');
const store = raw.prepare("SELECT * FROM stores WHERE code=?").get(j.code);
assert.equal(store.status, 'pilot');
assert.equal(store.source, 'app');
assert.ok(store.intake_token, 'upload link ready');
const userRow = raw.prepare('SELECT * FROM store_users WHERE store_id=?').get(store.id);
assert.equal(userRow.email, 'sam@casper.com');
assert.notEqual(userRow.pass_hash, 'longpass1', 'password is hashed');

// same email can't sign up twice
res = await call('/api/store/signup', { method: 'POST', body: { name: 'X', store_name: 'Y', email: 'sam@casper.com', phone: '5125550100', password: 'longpass1', agree: true }, keep: false });
assert.equal(res.status, 409);

// me: empty store, onboarding at step 0
res = await call('/api/store/me');
let me = await res.json();
assert.equal(me.store.name, 'Casper Spirits');
assert.equal(me.user.name, 'Sam Lee');
assert.equal(me.user.email, 'sam@casper.com');
assert.equal(me.onboarding.done, false);
assert.equal(me.channels.forward_email, `qilbo.inbox+${j.code.toLowerCase()}@gmail.com`);
assert.equal(me.channels.gmail_available, false);
assert.ok(me.options.pos.includes('Clover'));

// answers step by step
const answers = {
  store: { name: 'Casper Spirits', type: 'Liquor store', address: '12 Main St', city: 'Austin', state: 'tx', zip: '78701', registers: 2, phone: '5125550100' },
  pos: { name: 'Clover', export_items: 'yes', back_office: 'yes' },
  sales: { source: 'email', email: 'reports@clover.com' },
  invoices: { distributors: [{ name: 'Republic National (RNDC)', method: 'email', email: 'orders@rndc.com' }, { name: 'Coca-Cola', method: 'paper' }, { name: "Southern Glazer's", method: 'portal', portal: 'Proof' }] },
  inbox: { email: 'sam.casper@gmail.com', provider: 'gmail', choice: 'connect' },
  notify: { channels: ['telegram', 'email'], email: 'sam@casper.com', topics: ['morning_brief', 'low_stock'], brief_time: '07:00' },
  goals: { spirits: 33, beer: 22, wine: 30, other: 30, problems: ['Best sellers run out'] },
};
let step = 0;
for (const k of Object.keys(answers)) {
  res = await call('/api/store/onboarding', { method: 'PUT', body: { answers: { [k]: answers[k] }, step: ++step } });
  assert.equal(res.status, 200);
}
const st2 = raw.prepare('SELECT * FROM stores WHERE id=?').get(store.id);
assert.equal(st2.state, 'TX');
assert.equal(st2.pos, 'Clover');
assert.equal(st2.store_type, 'liquor');
assert.equal(st2.onboarding_step, 7);
assert.equal(JSON.parse(st2.onboarding).invoices.distributors.length, 3);

res = await call('/api/store/onboarding/finish', { method: 'POST' });
assert.equal(res.status, 200);
assert.ok(raw.prepare('SELECT onboarded_at FROM stores WHERE id=?').get(store.id).onboarded_at);
const fin = sent.find((m) => /finished onboarding/.test(m.body.text || ''));
assert.ok(fin, 'Zaheer gets the onboarding summary');
assert.match(fin.body.text, /POS: Clover · daily sales: emailed by the POS/);
assert.match(fin.body.text, /Republic National \(RNDC\) \(email\), Coca-Cola \(paper\), Southern Glazer's \(online portal\)/);
assert.match(fin.body.text, /Alerts: telegram \+ email at 07:00/);

// notification preferences drive channels and brief hour
const ch = channelsOf(raw.prepare('SELECT * FROM stores WHERE id=?').get(store.id));
assert.deepEqual([ch.telegram, ch.email, ch.hour], [true, 'sam@casper.com', 7]);
assert.match(toEmailHtml('<b>Hi</b>\nthere'), /<b>Hi<\/b><br>there/);

// Gmail: not configured → clear message; configured → Google URL with signed state
res = await call('/api/store/gmail/start', { keep: false });
assert.equal(res.status, 503);
env.GOOGLE_CLIENT_ID = 'cid.apps.googleusercontent.com'; env.GOOGLE_CLIENT_SECRET = 'csecret';
res = await call('/api/store/gmail/start?back=onboarding&hint=sam.casper@gmail.com', { keep: false });
assert.equal(res.status, 302);
const g = new URL(res.headers.get('location'));
assert.equal(g.host, 'accounts.google.com');
assert.match(g.searchParams.get('scope'), /gmail\.readonly/);
assert.equal(g.searchParams.get('access_type'), 'offline');
assert.equal(g.searchParams.get('login_hint'), 'sam.casper@gmail.com');
const state = g.searchParams.get('state');

// tampered state is refused
res = await call(`/api/store/gmail/callback?code=c&state=${encodeURIComponent(state.replace(/^\d+/, '999'))}`, { keep: false });
assert.match(res.headers.get('location'), /\/start\/onboarding\?gmail=error/);
res = await call(`/api/store/gmail/callback?code=c&state=${encodeURIComponent(state)}`, { keep: false });
assert.equal(res.headers.get('location'), 'https://app.test/start/onboarding?gmail=connected');
const conn = raw.prepare("SELECT * FROM store_connections WHERE store_id=? AND kind='gmail'").get(store.id);
assert.equal(conn.account, 'sam.casper@gmail.com');
assert.notEqual(conn.secret, 'RT-secret', 'refresh token encrypted');
assert.equal(await unseal(env, conn.secret), 'RT-secret');
assert.notEqual(await seal(env, 'x'), await seal(env, 'x'), 'random IV');

// sync: the invoice PDF and the sales CSV are filed once each
res = await call('/api/store/gmail/sync', { method: 'POST' });
let sy = await res.json();
assert.equal(sy.ok, true);
assert.equal(sy.saved, 2);
const files = raw.prepare('SELECT kind, source, source_ref, report_date, file_name FROM store_files WHERE store_id=? ORDER BY id').all(store.id);
assert.deepEqual(files.map((f) => [f.kind, f.source]), [['invoice', 'gmail'], ['sales', 'gmail']]);
assert.equal(files[1].report_date, '2026-12-01');
res = await call('/api/store/gmail/sync', { method: 'POST' });
sy = await res.json();
assert.equal(sy.saved, 0, 'already pulled');
assert.equal(raw.prepare('SELECT COUNT(*) n FROM store_files WHERE store_id=?').get(store.id).n, 2, 'the owner\'s own summary email is skipped');
// a sales report that failed to read (e.g. the store database was busy) is read again on the next check
raw.prepare("UPDATE store_files SET status='failed', note='Durable Object exceeded its limit' WHERE store_id=? AND kind='sales'").run(store.id);
res = await call('/api/store/gmail/sync', { method: 'POST' });
sy = await res.json();
assert.equal(raw.prepare('SELECT COUNT(*) n FROM store_files WHERE store_id=?').get(store.id).n, 2, 'retried, not filed twice');
// a failed invoice for a lasting reason is not retried every hour
raw.prepare("UPDATE store_files SET status='failed', note='not an invoice' WHERE store_id=? AND kind='invoice'").run(store.id);
res = await call('/api/store/gmail/sync', { method: 'POST' });
assert.equal(raw.prepare("SELECT status FROM store_files WHERE store_id=? AND kind='invoice'").get(store.id).status, 'failed');

// query: words, attachment types, senders
assert.match(gmailQuery({}, 3), /^has:attachment newer_than:3d \(filename:pdf/);
assert.doesNotMatch(gmailQuery({}, 3), /from:/);

// me shows the connection
me = await (await call('/api/store/me')).json();
assert.equal(me.channels.gmail.account, 'sam.casper@gmail.com');
assert.equal(me.files.counts.invoice, 1);

// Bringing in past sales reports for the dates the owner picks
{
  const { subjectDate } = await import('../src/gmail.js');
  assert.equal(subjectDate('Daily Sales Report Oct 19, 2026 for Discount Liquor (87287)'), '2026-10-19');
  assert.equal(subjectDate('Daily Sales Report July 01, 2026 for X'), '2026-07-01');
  assert.equal(subjectDate('Z report 11/02/2026'), '2026-11-02');
  assert.equal(subjectDate('hello'), null);
  let r = await call('/api/store/gmail/import/scan', { method: 'POST', body: { from: '2026-11-28', to: '2026-11-30' } });
  const scan = await r.json();
  assert.deepEqual(scan.ids, ['m3', 'm4', 'm5']);
  r = await call('/api/store/gmail/import/batch', { method: 'POST', body: { from: '2026-11-28', to: '2026-11-30', ids: scan.ids } });
  const bt = await r.json();
  const by = Object.fromEntries(bt.results.map((x) => [x.id, x]));
  assert.equal(by.m3.date, '2026-11-29', 'date from the subject, not the email');
  assert.equal(by.m3.files[0].saved, true);
  assert.equal(by.m4.skipped, 'outside the dates');
  assert.equal(by.m5.skipped, 'not a sales report');
  const f = raw.prepare("SELECT kind, report_date FROM store_files WHERE store_id=? AND source_ref LIKE 'gmail:m3:%'").get(store.id);
  assert.deepEqual([f.kind, f.report_date], ['sales', '2026-11-29']);
  r = await call('/api/store/gmail/import/batch', { method: 'POST', body: { from: '2026-11-28', to: '2026-11-30', ids: ['m3'] } });
  assert.equal((await r.json()).results[0].files[0].status, 'already');
  r = await call('/api/store/gmail/import/scan', { method: 'POST', body: { from: '2026-12-05', to: '2026-11-01' } });
  assert.equal(r.status, 400);
  // the owner points at a recent email: sender + the part of the subject that stays the same
  r = await call('/api/store/gmail/samples');
  const sm = await r.json();
  assert.equal(sm.samples.length, 1, 'two daily reports with the same pattern become one row');
  assert.equal(sm.samples[0].pattern, 'Daily Sales Report');
  assert.equal(sm.samples[0].email, 'reports@clover.com');
  assert.equal(sm.samples[0].count, 2);
  r = await call('/api/store/gmail/import/scan', { method: 'POST', body: { from: '2026-11-28', to: '2026-11-30', match: { from: 'reports@clover.com', subject: 'Daily Sales Report' } } });
  assert.deepEqual((await r.json()).ids, ['m3']);
  const saved = JSON.parse(raw.prepare('SELECT onboarding FROM stores WHERE id=?').get(store.id).onboarding);
  assert.deepEqual(saved.sales.match, { from: 'reports@clover.com', subject: 'Daily Sales Report' });
  // a saved rule with the store number matches the real subject (brackets and all), and not the other store's
  const two = { sales: { match: { from: 'no-reply@nrsplus.com', subject: 'Discount Liquor 87287' } } };
  assert.equal(isSalesMail(two, 'no-reply@nrsplus.com', 'Daily Sales Report Dec 02, 2026 for Discount Liquor (87287)'), true);
  assert.equal(isSalesMail(two, 'no-reply@nrsplus.com', 'Daily Sales Report Dec 02, 2026 for Discount Liquor (83954)'), false);
  console.log('gmail import by dates ok');
}

// logout / login
await call('/api/store/logout', { method: 'POST' });
assert.equal(cookie, 'qs=');
res = await call('/api/store/me');
assert.equal(res.status, 401);
res = await call('/api/store/login', { method: 'POST', body: { email: 'sam@casper.com', password: 'wrongpass' } });
assert.equal(res.status, 401);
res = await call('/api/store/login', { method: 'POST', body: { email: 'SAM@casper.com', password: 'longpass1' } });
assert.equal(res.status, 200);
assert.equal((await call('/api/store/me')).status, 200);

// a forged cookie is refused
cookie = cookie.replace(/\.[\w-]+$/, '.forged');
assert.equal((await call('/api/store/me', { keep: false })).status, 401);

// the summary text works with half-filled answers
assert.match(summaryText({ name: 'A', code: 'QLB-1' }, {}), /A<\/b> \(QLB-1\) finished onboarding/);

console.log('storeapi.test.js: all passed');

// The owner's own inbox is never searched as a sender; the POS's report sender is.
{
  const q = gmailQuery({ pos: { name: 'NRS' }, sales: { source: 'email', email: 'owner@gmail.com' }, inbox: { email: 'owner@gmail.com' } }, 14);
  assert.match(q, /from:\(no-reply@nrsplus\.com\)/);
  assert.doesNotMatch(q, /owner@gmail\.com/);
  console.log('gmail query: own inbox left out, NRS sender in');
}

