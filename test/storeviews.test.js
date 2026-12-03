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

// empty store: every screen says so
assert.equal((await call('view_sales')).view.empty, true);
assert.equal((await call('view_invoices')).view.empty, true);
assert.equal((await call('view_inventory')).view.empty, true);
assert.deepEqual((await call('view_brain')).view.findings, []);

await call('items', { items: [
  { upc: '080480015404', name: 'Bacardi Superior 750ml', price: 19.99, cost: 12.0, category: 'Rum' },
  { upc: '619947000020', name: "Tito's Handmade Vodka 750ml", price: 23.99, cost: 17.25, category: 'Vodka' },
  { upc: '018200000164', name: 'Bud Light 12pk 12oz', price: 13.99, cost: 11.5, category: 'Beer' },
  { upc: '085200000982', name: 'Sutter Home Pink Moscato 1.5L', price: 11.99, cost: null, category: 'Wine' },
] });
const days = ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01'];
await call('sales', { sales: days.flatMap((d, i) => [
  { date: d, upc: '080480015404', name: 'Bacardi Superior 750ml', qty: 2, amount: 39.98 },
  { date: d, upc: '619947000020', name: "Tito's Handmade Vodka 750ml", qty: 1 + (i % 2), amount: 23.99 * (1 + (i % 2)) },
  { date: d, upc: '018200000164', name: 'Bud Light 12pk 12oz', qty: 3, amount: 41.97 },
]) });
await call('invoice', { invoice: { distributor: "Southern Glazer's", invoice_no: 'A1', invoice_date: '2026-11-20', total: 144,
  lines: [{ description: 'BACARDI SUPERIOR 750ML', upc: '080480015404', cases: 1, units_per_case: 12, line_total: 144 }] } });
await call('invoice', { invoice: { distributor: "Southern Glazer's", invoice_no: 'A2', invoice_date: '2026-11-30', total: 162,
  lines: [{ description: 'BACARDI SUPERIOR 750ML', upc: '080480015404', cases: 1, units_per_case: 12, line_total: 162 }] } });

// Sales
const s = (await call('view_sales')).view;
assert.equal(s.empty, false);
assert.equal(s.end, '2026-12-01');
assert.equal(s.start, '2026-11-02');
assert.equal(s.daily.length, 30);
assert.equal(s.totals.days, 7);
const expected = days.reduce((a, d, i) => a + 39.98 + 23.99 * (1 + (i % 2)) + 41.97, 0);
assert.ok(Math.abs(s.totals.sales - expected) < 0.05, `sales ${s.totals.sales} vs ${expected}`);
assert.ok(s.totals.margin > 0 && s.totals.margin < 0.5, 'margin ' + s.totals.margin);
assert.equal(s.top[0].name.includes('Tito') || s.top[0].name.includes('Bud') || s.top[0].name.includes('Bacardi'), true);
assert.equal(s.weekdays.length, 7);
const s2 = (await call('view_sales', { start: '2026-11-29', end: '2026-12-01' })).view;
assert.equal(s2.daily.length, 3);
assert.equal(s2.prev.end, '2026-11-28');

// Invoices: list, spend, cost change 12.00 -> 13.50
const iv = (await call('view_invoices')).view;
assert.equal(iv.invoices.length, 2);
assert.equal(iv.invoices[0].invoice_no, 'A2');
assert.equal(iv.distributors[0].n, 2);
assert.equal(iv.ups, 1);
assert.equal(iv.changes[0].was, 12);
assert.equal(iv.changes[0].now, 13.5);
const det = (await call('view_invoice', { id: iv.invoices[0].id })).view;
assert.equal(det.lines.length, 1);
assert.ok(det.lines[0].product);

// Inventory: goals from onboarding, flags and fix prices
const inv = (await call('view_inventory', { goals: { spirits: 35, beer: 20, wine: 30, other: 30 } })).view;
assert.equal(inv.summary.n, 4);
const byName = (t) => inv.items.find((i) => i.name.toLowerCase().includes(t));
assert.equal(byName('moscato').flag, 'no_cost');
assert.equal(byName('tito').goal, 'spirits');
assert.equal(byName('tito').flag, 'under'); // (23.99-17.25)/23.99 = 28%
assert.equal(byName('tito').fix_price, 26.99); // 17.25/0.65 = 26.54 -> 26.99
assert.equal(byName('bud').goal, 'beer');
assert.equal(byName('bud').flag, 'under'); // 17.8% < 20%

assert.equal(goalKey('Tequila/Mezcal'), 'spirits');
assert.equal(goalKey('Beer/RTD'), 'beer');
assert.equal(goalKey('Snacks'), 'other');

// Brain: run, list, decide
await call('brain', { today: '2026-12-02' });
const b = (await call('view_brain')).view;
assert.ok(Array.isArray(b.findings));
assert.ok(b.last_run);
if (b.findings.length) {
  await call('decide', { id: b.findings[0].id, decision: 'skip' });
  const b2 = (await call('view_brain')).view;
  assert.equal(b2.findings.length, b.findings.length - 1);
}
console.log('storeviews ok', { sales: s.totals.sales, margin: s.totals.margin, changes: iv.changes.length, findings: b.findings.length });
