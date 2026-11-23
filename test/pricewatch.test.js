// Price watch: register prices vs the approved price, and the Keep / Back / Ask buttons.
import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import assert from 'assert';
import { cashFrom, fits, checkPrices, decideAlert } from '../src/pricewatch.js';
import { handleUpdate } from '../src/telegram.js';
import { getList } from '../src/labellist.js';

const raw = new DatabaseSync(':memory:');
raw.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
const stmt = (sql) => ({ _b: [], bind(...a) { this._b = a; return this; },
  first() { return raw.prepare(sql).get(...this._b) || null; }, all() { return { results: raw.prepare(sql).all(...this._b) }; },
  run() { const r = raw.prepare(sql).run(...this._b); return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; } });
const db = { prepare: stmt, batch: async (l) => l.map((x) => (/^\s*select/i.test(x._sql || '') ? x.all() : x.run())) };

// reading register prices (7% tax, card +4%)
assert.equal(cashFrom(64.19), 59.99);
assert.equal(cashFrom(66.76), 59.99, 'card sale');
assert.equal(cashFrom(58.85), 55);
assert.ok(fits(64.19, 59.99) && fits(66.76, 59.99) && fits((64.19 + 66.76) / 2, 59.99));
assert.ok(!fits(58.85, 59.99) && !fits(70, 59.99));

const P = raw.prepare('INSERT INTO products(id, name, size, category, price, price_source, active) VALUES (?,?,?,?,?,?,1)');
P.run(1, 'Don Julio Reposado 750ml', '750ml', 'Spirits', 59.99, 'register');
P.run(2, "Tito's Handmade Vodka 1.75L", '1.75L', 'Spirits', 33.99, 'manual');
P.run(3, 'New Amsterdam 50ml', '50ml', 'Spirits', 0.99, 'register');
P.run(4, 'Patron Silver 750ml', '750ml', 'Spirits', 59.99, 'register');
const S = raw.prepare('INSERT INTO sales(sale_date, upc, name, qty, amount, product_id) VALUES (?,?,?,?,?,?)');
for (const d of ['2026-11-10', '2026-11-12', '2026-11-15', '2026-11-18']) {
  S.run(d, 'dj', 'DJ', 1, 64.19, 1);
  S.run(d, 'px', 'PATRON', 1, 66.76, 4);
}
const day = '2026-11-22';
S.run(day, 'dj', 'DJ', 2, 117.70, 1);                 // rang $55.00 twice (employee override)
S.run(day, 'tt', 'TITOS', 3, 3 * 33.99 * 1.07 * 1.04, 2); // card sales at the set price -> fine
S.run(day, 'na', 'NA', 10, 10 * 0.99 * 1.07, 3);      // no history, no set price -> skipped
S.run(day, 'px', 'PATRON', 2, 64.19 + 66.76, 4);       // one cash, one card -> fine

let alerts = await checkPrices(db, day);
assert.equal(alerts.length, 1);
assert.equal(alerts[0].name, 'Don Julio Reposado 750ml');
assert.equal(alerts[0].approved, 59.99);
assert.equal(alerts[0].rang, 55);
assert.equal((await checkPrices(db, day)).length, 0, 'only alerted once a day');

// Telegram: /pricecheck shows buttons, Keep saves the price and adds a label
raw.prepare('DELETE FROM price_alerts').run();
const sent = [];
globalThis.fetch = async (url, opt = {}) => { sent.push({ method: String(url).split('/').pop(), body: opt.body && !(opt.body instanceof FormData) ? JSON.parse(opt.body) : {} }); return Response.json({ ok: true, result: { message_id: 1 } }); };
const env = { DB: db, OWNER_CHAT_ID: '100', TELEGRAM_BOT_TOKEN: 'T' };
await handleUpdate(env, { message: { message_id: 1, chat: { id: 100, type: 'private' }, text: `/pricecheck ${day}` } });
const m = sent.findLast((x) => x.method === 'sendMessage');
assert.ok(/Don Julio Reposado/.test(m.body.text) && /\$59\.99 → <b>\$55\.00/.test(m.body.text), m.body.text);
const keep = m.body.reply_markup.inline_keyboard[0][0];
assert.ok(/Keep \$55\.00/.test(keep.text));
await handleUpdate(env, { callback_query: { id: 'q', data: keep.callback_data, message: { message_id: 1, chat: { id: 100 } } } });
assert.equal(raw.prepare('SELECT cash_price FROM price_book WHERE product_id=1').get().cash_price, 55);
assert.equal(raw.prepare('SELECT price FROM products WHERE id=1').get().price, 55);
assert.ok((await getList(db)).some((e) => e.id === 1 && e.price === 55), 'label queued');
assert.equal((await checkPrices(db, day)).length, 0);

// Back: stays approved, and if it still rings wrong the next day it says so
raw.prepare('DELETE FROM price_book').run(); raw.prepare('DELETE FROM price_alerts').run();
raw.prepare("UPDATE products SET price=59.99, price_source='register' WHERE id=1").run();
alerts = await checkPrices(db, day);
let r = await decideAlert(db, alerts[0].alertId, 'back');
assert.ok(/Org price back to <b>\$59\.99/.test(r.text));
S.run('2026-11-23', 'dj', 'DJ', 1, 58.85, 1);
alerts = await checkPrices(db, '2026-11-23');
assert.equal(alerts.length, 1); assert.ok(alerts[0].again && alerts[0].days === 2);
r = await decideAlert(db, alerts[0].alertId, 'ask');
assert.ok(/instead of \$59\.99/.test(r.forward));
console.log('pricewatch tests passed');
