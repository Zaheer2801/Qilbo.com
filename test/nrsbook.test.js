// The new-store screens (Sales, Invoices, Inventory, Brain) read from the store's own database.
import { DatabaseSync } from 'node:sqlite';
import assert from 'assert';
import { StoreData } from '../src/storedata.js';
import { goalKey } from '../src/storeviews.js';

function fakeSql(raw) {
  return {
    exec(q, ...b) {
      let rows = [], written = 0;
      if (!b.length && q.trim().replace(/;\s*$/, '').includes(';')) raw.exec(q);
      else {
        const st = raw.prepare(q);
        if (st.columns().length) rows = st.all(...b);
        else written = st.run(...b).changes;
      }
      return { toArray: () => rows, one: () => rows[0], rowsWritten: written };
    },
  };
}
const raw = new DatabaseSync(':memory:');
const obj = new StoreData({ storage: { sql: fakeSql(raw), transactionSync: (fn) => { raw.exec('BEGIN'); try { const r = fn(); raw.exec('COMMIT'); return r; } catch (e) { raw.exec('ROLLBACK'); throw e; } } } }, {});
const store = { id: 7, code: 'QLB-0007', name: 'Test Spirits' };
async function call(action, body = {}) {
  const res = await obj.fetch(new Request('https://store.qilbo/' + action, { method: 'POST', body: JSON.stringify({ store, ...body }) }));
  const out = await res.json();
  assert.ok(out.ok, action + ': ' + out.error);
  return out;
}


import { readItems } from '../src/readers.js';
import { matchKey } from '../src/storeimport.js';

assert.equal(matchKey("Tito's Handmade Vodka", '750 ml'), matchKey("Tito's Handmade Vodka 750ml"));
assert.equal(matchKey('Crown Royal', '750.00 ML'), 'crown royal 750ml');
assert.equal(matchKey('Crown Royal 1.75L'), matchKey('Crown Royal', '1.75 L'));

const H = ['Upc','Department','qty','cents','incltaxes','inclfees','Name','size','ebt','byweight','Fee Multiplier','cost_qty','cost_cents'];
const row = (h, d, c, n, s, cc) => [` "${h}|87866"`, d, '1', String(c), 'n', 'n', n, s, 'n', 'n', '1', '1', String(cc)];
const book = [H,
  row('a1', 'LIQUOR', 2699, "Tito's Handmade Vodka", '750ml', 1725),
  row('a2', 'LIQUOR', 3499, "Tito's Handmade Vodka", '1L', 2250),
  row('a3', 'LIQUOR', 299, "Tito's Handmade Vodka", '50ml', 156),
  row('a4', 'BEER', 1399, 'Bud Light Platinum Bottle', '12 oz', 1100),
  row('a5', 'LOTTERY+ SCRATCH OFF', 500, '500 x The Cash', '', 0),
  row('a6', 'LOTTERY+ SCRATCH OFF', 9999, 'BLANTONS', '750 ml', 6435),
];
const { items } = readItems(book);
assert.equal(items[0].price, 26.99); assert.equal(items[0].cost, 17.25); assert.equal(items[4].cost, null);

// sales first (like a store that connected Gmail before uploading the price book)
await call('sales', { sales: [
  { date: '2026-11-30', upc: '619947000020', name: "Tito's Handmade Vodka 750ml", qty: 10, amount: 288.79 },
  { date: '2026-11-30', upc: '619947000013', name: "Tito's Handmade Vodka", qty: 2, amount: 74.88 }, // the 1L, name without size
  { date: '2026-11-30', upc: '018200000999', name: 'Bud Light Platinum Bottle 12oz', qty: 4, amount: 59.88 },
  { date: '2026-11-30', upc: '000000000500', name: '500 x The Cash', qty: 3, amount: 1500 },
] });
let n0 = raw.prepare('SELECT COUNT(*) n FROM products').get().n;
assert.equal(n0, 4);
const r = await call('items', { items });
const rows = raw.prepare('SELECT p.id, p.name, p.size, p.cost, p.price, p.category, (SELECT SUM(qty) FROM sales s WHERE s.product_id=p.id) sold FROM products p ORDER BY p.name, p.size').all();
console.log(rows.map((x) => [x.name, x.size, x.cost, x.price, x.category, x.sold].join('|')).join('\n'));
assert.equal(rows.length, 6, 'one row per item: sales products folded into the price book');
const by = (n, sz) => rows.find((x) => x.name.startsWith(n) && (!sz || String(x.size).replace(/\s/g, '').toLowerCase() === sz));
assert.equal(by("Tito's Handmade Vodka", '750ml').sold, 10);
assert.equal(by("Tito's Handmade Vodka", '750ml').cost, 17.25);
assert.equal(by("Tito's Handmade Vodka", '1l').sold, 2, 'same name, picked by price');
assert.equal(by('Bud Light').category, 'Beer & RTD');
assert.equal(by('500 x').category, 'Lottery');
assert.equal(by('BLANTONS').category !== 'Lottery', true, 'a bottle with a cost filed under lottery is not lottery');
// the same price book again changes nothing
await call('items', { items });
assert.equal(raw.prepare('SELECT COUNT(*) n FROM products').get().n, 6);
// later sales go straight to the right item
await call('sales', { sales: [{ date: '2026-12-01', upc: '619947000020', name: "Tito's Handmade Vodka 750ml", qty: 1, amount: 28.88 }] });
assert.equal(raw.prepare('SELECT COUNT(*) n FROM products').get().n, 6);
const v = (await call('view_sales', { start: '2026-11-30', end: '2026-12-01', goals: { lottery: 4 } })).view;
const lot = v.top.find((t) => /500 x/.test(t.name));
assert.equal(lot.commission, true); assert.equal(lot.profit, 60); assert.equal(lot.margin, 0.04);
const tito = v.top.find((t) => /tito/i.test(t.name) && t.qty >= 10);
assert.equal(tito.profit, +(((288.79 + 28.88)) - 11 * 17.25).toFixed(2));
assert.equal(v.categories.find((c) => c.name === 'Lottery').profit, 60);
assert.ok(v.totals.profit > 60);
console.log('nrs price book ok', r);

// A store that already has the old, wrong import (cost = 1, no price, one row per name) gets fixed by uploading again.
{
  const raw2 = new DatabaseSync(':memory:');
  const obj2 = new StoreData({ storage: { sql: fakeSql(raw2), transactionSync: (fn) => { raw2.exec('BEGIN'); try { const r = fn(); raw2.exec('COMMIT'); return r; } catch (e) { raw2.exec('ROLLBACK'); throw e; } } } }, {});
  const call2 = async (action, body = {}) => (await (await obj2.fetch(new Request('https://store.qilbo/' + action, { method: 'POST', body: JSON.stringify({ store, ...body }) }))).json());
  await call2('items', { items: [{ upc: '', name: "Tito's Handmade Vodka", size: '1L', category: 'LIQUOR', price: null, cost: 1 }, { upc: '', name: '500 x The Cash', category: 'LOTTERY+ SCRATCH OFF', price: null, cost: 1 }] });
  await call2('sales', { sales: [
    { date: '2026-11-30', upc: '619947000020', name: "Tito's Handmade Vodka 750ml", qty: 10, amount: 288.79 },
    { date: '2026-11-30', upc: '000000000500', name: '500 x The Cash', qty: 3, amount: 1500 },
  ] });
  await call2('items', { items });
  const rows2 = raw2.prepare('SELECT p.name, p.size, p.cost, p.price, p.category, (SELECT SUM(qty) FROM sales s WHERE s.product_id=p.id) sold FROM products p ORDER BY p.name, p.size').all();
  console.log(rows2.map((x) => [x.name, x.size, x.cost, x.price, x.category, x.sold].join('|')).join('\n'));
  const t750 = rows2.find((x) => /tito/i.test(x.name) && x.sold === 10);
  assert.equal(t750.cost, 17.25);
  assert.ok(!rows2.some((x) => x.cost === 1), 'no wrong $1 costs left');
  const lot = rows2.filter((x) => /500 x/i.test(x.name));
  assert.equal(lot.length, 1); assert.equal(lot[0].sold, 3); assert.equal(lot[0].cost, null);
  console.log('old wrong import fixed by uploading again');
}

// spelling slips and lottery games the price book doesn't list
{
  const raw3 = new DatabaseSync(':memory:');
  const obj3 = new StoreData({ storage: { sql: fakeSql(raw3), transactionSync: (fn) => { raw3.exec('BEGIN'); try { const r = fn(); raw3.exec('COMMIT'); return r; } catch (e) { raw3.exec('ROLLBACK'); throw e; } } } }, {});
  const call3 = async (action, body = {}) => (await (await obj3.fetch(new Request('https://store.qilbo/' + action, { method: 'POST', body: JSON.stringify({ store, ...body }) }))).json());
  await call3('sales', { sales: [
    { date: '2026-11-30', upc: '674545000414', name: 'Don Julio Repasado', qty: 2, amount: 133.98 },
    { date: '2026-11-30', upc: '000000000777', name: 'Cashbacks', qty: 2, amount: 100 },
    { date: '2026-11-30', upc: '080432400630', name: 'Bud Light Platinum Bottle 12oz', qty: 1, amount: 2.5 },
  ] });
  await call3('items', { items: readItems([H, row('d1', 'LIQUOR', 6699, 'Don Julio Reposado', '750ml', 4350)]).items });
  const rows3 = raw3.prepare('SELECT p.name, p.cost, p.category, (SELECT SUM(qty) FROM sales s WHERE s.product_id=p.id) sold FROM products p').all();
  console.log(rows3);
  assert.equal(rows3.find((x) => /julio/i.test(x.name)).cost, 43.5, 'Repasado folded into Reposado');
  assert.equal(rows3.filter((x) => /julio/i.test(x.name)).length, 1);
  assert.equal(rows3.find((x) => x.name === 'Cashbacks').category, 'Lottery');
  assert.notEqual(rows3.find((x) => /bud light/i.test(x.name)).category, 'Lottery');
  console.log('spelling slips and lottery games ok');
}
