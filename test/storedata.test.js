// Phase B: a pilot store's files go into its OWN database (Durable Object StoreData), the brain runs on it,
// and the store gets its first brief in its own Telegram chat. Discount Liquor's database is never touched.
import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import assert from 'assert';
import { StoreData, d1FromSql } from '../src/storedata.js';
import { STORE_SCHEMA } from '../src/storeschema.js';
import { saveSignup, decideStore } from '../src/signup.js';
import { ensureToken } from '../src/intake.js';
import { handleUpdate } from '../src/telegram.js';
import { readiness } from '../src/storeproc.js';
import worker, { readStoreFile } from '../src/index.js';

// the generated store schema matches schema.sql
const schemaSql = fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '').replace(/\n\s*\n+/g, '\n').trim();
assert.equal(STORE_SCHEMA, schemaSql, 'src/storeschema.js is out of date: run node scripts/build_storeschema.mjs');

// ---- a fake Durable Object runtime on node:sqlite, shaped like ctx.storage.sql ----
function fakeSql(raw) {
  return {
    exec(q, ...b) {
      let rows = [], written = 0;
      if (!b.length && q.trim().replace(/;\s*$/, '').includes(';')) raw.exec(q);
      else {
        const st = raw.prepare(q);
        if (st.columns().length) rows = st.all(...b);
        else written = st.run(...b).changes;
        if (/^\s*(insert|update|delete)/i.test(q) && st.columns().length) written = rows.length;
      }
      return { toArray: () => rows, one: () => rows[0], rowsWritten: written };
    },
  };
}
function fakeNamespace() {
  const objs = new Map();
  return {
    objs,
    idFromName: (n) => n,
    get(id) {
      if (!objs.has(id)) {
        const raw = new DatabaseSync(':memory:');
        const state = { storage: { sql: fakeSql(raw), transactionSync: (fn) => { raw.exec('BEGIN'); try { const r = fn(); raw.exec('COMMIT'); return r; } catch (e) { raw.exec('ROLLBACK'); throw e; } } } };
        const obj = new StoreData(state, {});
        obj.raw = raw;
        objs.set(id, obj);
      }
      const obj = objs.get(id);
      return { fetch: (url, init) => obj.fetch(new Request(url, init)) };
    },
  };
}

// ---- the main D1 database (Discount Liquor + store list) ----
const main = new DatabaseSync(':memory:');
main.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
for (const f of ['v6_brain_findings.sql', 'v7_store_signups.sql', 'v8_store_intake.sql', 'v10_store_data.sql']) {
  const sql = fs.readFileSync(new URL('../migrate/' + f, import.meta.url), 'utf8').replace(/--.*$/gm, '');
  for (const st of sql.split(';').map((x) => x.trim()).filter(Boolean)) {
    try { main.exec(st); } catch (e) { if (!/duplicate column|already exists/.test(e.message)) throw e; }
  }
}
const stmt = (sql) => ({ _b: [], bind(...a) { this._b = a; return this; },
  first() { return main.prepare(sql).get(...this._b) || null; }, all() { return { results: main.prepare(sql).all(...this._b) }; },
  run() { const r = main.prepare(sql).run(...this._b); return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; } });
const db = { prepare: stmt, batch: async (list) => list.map((s) => s.run()) };
main.exec(`INSERT INTO products(id,name,price,cost) VALUES (1,'DL only item',9.99,5)`);

const r2 = new Map();
const NS = fakeNamespace();
const env = { DB: db, STORE_DATA: NS, FILES: { put: async (k, v) => r2.set(k, v), get: async (k) => (r2.has(k) ? { arrayBuffer: async () => r2.get(k) } : null) },
  OWNER_CHAT_ID: '100', TELEGRAM_BOT_TOKEN: 'T', TELEGRAM_WEBHOOK_SECRET: 'S', APP_URL: 'https://app.test', GEMINI_API_KEY: 'G', GEMINI_MODEL: 'gemini-test' };
const waits = [];
const ctx = { waitUntil: (p) => waits.push(p) };
const settle = async () => { while (waits.length) await waits.shift(); };

// Telegram + Gemini mock
const sent = [];
globalThis.fetch = async (url, opt = {}) => {
  url = String(url);
  if (url.includes('generativelanguage.googleapis.com')) {
    const inv = { distributor: 'Republic National', invoice_no: 'RN-5501', invoice_date: '2026-11-25', total: 222,
      lines: [{ description: "TITO'S HANDMADE VODKA 750ML", upc: '619947000020', cases: 1, units_per_case: 12, bottles: 12, unit_cost: 18.5, line_total: 222 }] };
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(inv) }] } }] });
  }
  if (url.includes('/file/bot')) return new Response(fs.readFileSync(new URL('./fixtures/square_items.csv', import.meta.url)));
  const method = url.split('/').pop();
  const body = opt.body && typeof opt.body === 'string' ? JSON.parse(opt.body) : {};
  sent.push({ method, body });
  if (method === 'getFile') return Response.json({ ok: true, result: { file_path: 'documents/items.csv' } });
  if (method === 'getMe') return Response.json({ ok: true, result: { username: 'QilboBot' } });
  return Response.json({ ok: true, result: { message_id: 9 } });
};
const to = (chat) => sent.filter((m) => String(m.body.chat_id) === String(chat)).map((m) => m.body.text || '');

// ---- D1 adapter on DO SQL ----
{
  const raw = new DatabaseSync(':memory:');
  const a = d1FromSql(fakeSql(raw));
  await a.exec('CREATE TABLE t(id INTEGER PRIMARY KEY, v TEXT)');
  const r = await a.prepare('INSERT INTO t(v) VALUES (?)').bind('x').run();
  assert.equal(r.meta.last_row_id, 1);
  const r2b = await a.batch([a.prepare('INSERT INTO t(v) VALUES (?) RETURNING id').bind(undefined)]);
  assert.equal(r2b[0].results[0].id, 2, 'RETURNING rows come back from batch; undefined binds become null');
  assert.equal((await a.prepare('SELECT v FROM t WHERE id=?').bind(1).first()).v, 'x');
  assert.equal(await a.prepare('SELECT v FROM t WHERE id=?').bind(1).first('v'), 'x');
  assert.equal((await a.prepare('SELECT * FROM t').all()).results.length, 2);
}

// ---- a pilot store signs up, is approved, connects Telegram ----
const s = await saveSignup(db, { store_name: 'Casper Smoke & Spirits', store_type: 'Liquor store', city: 'Austin', state: 'TX', owner_name: 'Sam Lee', phone: '512 555 0100', agree: true }, '9.9.9.9');
await decideStore(db, s.id, 'approve');
const token = await ensureToken(db, s.id);
await handleUpdate(env, { message: { message_id: 1, chat: { id: 555, type: 'private' }, from: { id: 555 }, text: `/start ${token}` } });
const store = main.prepare('SELECT * FROM stores WHERE id=?').get(s.id);
assert.equal(store.tg_chat_id, '555');

const upload = async (name, kind, type = 'text/csv') => {
  const fd = new FormData();
  fd.append('file', new Blob([fs.readFileSync(new URL('./fixtures/' + name, import.meta.url))], { type }), name);
  fd.append('kind', kind);
  const res = await worker.fetch(new Request(`https://app.test/s/${token}/upload`, { method: 'POST', body: fd }), env, ctx);
  const j = await res.json();
  await settle();
  return j;
};

// 1. item list (Clover .xlsx) → products, prices, costs and counts in the store's own database
let j = await upload('clover_inventory.xlsx', 'items', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
assert.ok(j.ok);
const sdb = NS.objs.get(store.code).raw;
assert.equal(sdb.prepare('SELECT COUNT(*) n FROM products').get().n, 27);
const t750 = sdb.prepare("SELECT p.* FROM products p JOIN product_upcs u ON u.product_id=p.id WHERE u.upc='619947000020'").get();
assert.equal(t750.price, 24.99);
assert.equal(t750.cost, 18.5);
assert.equal(t750.price_source, 'register');
assert.equal(sdb.prepare('SELECT COUNT(*) n FROM stock_counts').get().n, 27);
assert.equal(main.prepare('SELECT status FROM store_files WHERE id=?').get(j.id).status, 'processed');
assert.ok(to(555).some((t) => /Item list read: <b>27<\/b> items with prices, costs, counts/.test(t)), 'store is told what was read');
assert.equal(main.prepare('SELECT COUNT(*) n FROM products').get().n, 1, 'Discount Liquor database untouched');

// 2. sales: 10 days of Square item sales → ready → first brief in the store's chat + note to the Qilbo owner
j = await upload('square_item_sales.csv', 'sales');
assert.ok(j.ok);
const sales = sdb.prepare('SELECT COUNT(DISTINCT sale_date) d, ROUND(SUM(amount),2) a FROM sales').get();
assert.equal(sales.d, 10);
assert.equal(sales.a, 1128.4, 'net sales before tax');
const mystery = sdb.prepare("SELECT p.* FROM products p JOIN product_upcs u ON u.product_id=p.id WHERE u.upc LIKE 'name:%'").get();
assert.equal(mystery.name, 'Mystery Item No Barcode', 'a sale with no barcode becomes an item keyed by its name');
assert.equal(mystery.price, 5);
assert.ok(main.prepare('SELECT first_brief_at FROM stores WHERE id=?').get(s.id).first_brief_at, 'first brief recorded');
const storeMsgs = to(555);
assert.ok(storeMsgs.some((t) => /first Qilbo brief/.test(t)));
const brief = storeMsgs.find((t) => /Qilbo found/.test(t));
assert.ok(brief, 'brief sent to the store');
assert.match(brief, /Cheap Gin 375ml is selling under cost/);
assert.match(brief, /Hennessy VS 750ml is out of stock|Tito/);
assert.ok(to(100).some((t) => /Casper Smoke &amp; Spirits<\/b> \(QLB-\d+\) has enough data/.test(t)), 'Qilbo owner told');
assert.equal(main.prepare('SELECT COUNT(*) n FROM findings').get().n, 0, 'findings live in the store database, not in D1');
assert.ok(sdb.prepare('SELECT COUNT(*) n FROM findings WHERE store_id=?').get(s.id).n > 0);

// the 1.75L sold at a $8 discount every day: below the price on file → rang under
const f175 = sdb.prepare("SELECT * FROM findings WHERE type='rang_under'").all();
assert.ok(f175.some((f) => /1\.75L/.test(f.title)), 'discounted 1.75L flagged as ringing under its price');
// Cheap Gin: rang $7.99 before tax, cost $8.40 → below cost (no tax taken out of pre-tax amounts)
const gin = sdb.prepare("SELECT data FROM findings WHERE type='below_cost'").get();
assert.equal(JSON.parse(gin.data).avg_price, 7.99);

// sending the same report again replaces those days instead of doubling them
await upload('square_item_sales.csv', 'sales');
assert.equal(sdb.prepare('SELECT ROUND(SUM(amount),2) a FROM sales').get().a, 1128.4);

// 3. the store answers a finding from its own chat
const fid = sdb.prepare("SELECT id FROM findings WHERE type='below_cost'").get().id;
await handleUpdate(env, { callback_query: { id: 'q1', data: `sf:${s.id}:${fid}:a`, message: { message_id: 3, chat: { id: 555 } } } });
assert.equal(sdb.prepare('SELECT status FROM findings WHERE id=?').get(fid).status, 'approved');
// …but not another store's finding
await handleUpdate(env, { callback_query: { id: 'q2', data: `sf:${s.id + 1}:${fid}:s`, message: { message_id: 3, chat: { id: 555 } } } });
assert.equal(sdb.prepare('SELECT status FROM findings WHERE id=?').get(fid).status, 'approved');

// 4. an invoice photo → AI reader → posted in the store's database, cost updated
j = await upload('invoice_photo.jpg', 'invoice', 'image/jpeg');
assert.ok(j.ok);
const inv = sdb.prepare("SELECT * FROM invoices WHERE invoice_no='RN-5501'").get();
assert.equal(inv.status, 'posted');
assert.equal(sdb.prepare("SELECT SUM(bottles) b FROM invoice_lines WHERE invoice_id=?").get(inv.id).b, 12);
assert.ok(to(555).some((t) => /Invoice read: <b>Republic National<\/b> RN-5501/.test(t)));
assert.equal(main.prepare('SELECT COUNT(*) n FROM invoices').get().n, 0, 'invoice not in Discount Liquor database');

// 5. Telegram: a file sent as "other", then marked an item list with the button → read then
const before = to(555).length;
await handleUpdate(env, { message: { message_id: 7, chat: { id: 555, type: 'private' }, from: { id: 555 }, document: { file_id: 'F1', file_name: 'data.csv', mime_type: 'text/csv', file_size: 400 } } });
const fileRow = main.prepare("SELECT * FROM store_files WHERE file_name='data.csv'").get();
assert.equal(fileRow.kind, 'other');
assert.equal(fileRow.status, 'received', 'not read until we know what it is');
await handleUpdate(env, { callback_query: { id: 'q3', data: `sk:${fileRow.id}:items`, message: { message_id: 8, chat: { id: 555 } } } });
assert.equal(main.prepare('SELECT status FROM store_files WHERE id=?').get(fileRow.id).status, 'processed');
assert.ok(sdb.prepare("SELECT 1 FROM products WHERE name='Patron Silver 750ml'").get(), 'Square item added');
assert.ok(to(555).slice(before).some((t) => /Item list read: <b>3<\/b> items/.test(t)));

// 6. a bad file is marked failed with a reason the owner can read
const bad = await upload('modisoft_item_sales.csv', 'items');
const badRow = main.prepare('SELECT * FROM store_files WHERE id=?').get(bad.id);
assert.equal(badRow.kind, 'sales', 'columns say sales report → filed as sales');
assert.equal(badRow.status, 'processed');
r2.set('stores/x/bad.csv', new TextEncoder().encode('just,some\nwords,here\n'));
main.prepare("INSERT INTO store_files(store_id,kind,file_key,file_name,source) VALUES (?, 'items', 'stores/x/bad.csv', 'bad.csv', 'upload')").run(s.id);
const badId = main.prepare("SELECT id FROM store_files WHERE file_name='bad.csv'").get().id;
const rb = await readStoreFile(env, store, badId);
assert.equal(rb.status, 'failed');
assert.match(main.prepare('SELECT note FROM store_files WHERE id=?').get(badId).note, /column names/);

// 7. morning: Discount Liquor's brief as before, plus each ready pilot store's brief in its own chat
const realDate = Date;
globalThis.Date = class extends realDate { constructor(...a) { super(...(a.length ? a : ['2026-12-03T14:45:00Z'])); } static now() { return new realDate('2026-12-03T14:45:00Z').getTime(); } };
sent.length = 0;
await worker.scheduled({}, env, { waitUntil: (p) => waits.push(p) });
await settle();
globalThis.Date = realDate;
assert.ok(to(555).some((t) => /Good morning!<\/b> Here’s what Qilbo found for Casper/.test(t)), 'store morning brief');
assert.ok(to(100).some((t) => /Pilot store briefs sent: QLB-\d+: \d+/.test(t)), 'owner sees which stores got a brief');

// readiness rule
assert.equal(readiness({ products: { n: 30 }, sales: { days: 6 } }).ready, false);
assert.equal(readiness({ products: { n: 30 }, sales: { days: 7 } }).ready, true);

console.log('storedata.test.js: all passed');
