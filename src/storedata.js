// Each pilot store gets its own database: a SQLite-backed Durable Object named after the store code (QLB-0002 …).
// Its products, sales, invoices, counts and findings never mix with Discount Liquor's D1 database or with another
// store. Inside, it runs the same code as store 1 (brain checks, invoice staging) through a D1-style adapter.
import { STORE_SCHEMA, STORE_DEFAULTS } from './storeschema.js';
import { importItems, importSales, storeStats } from './storeimport.js';
import { stageInvoice, postInvoice } from './ingest.js';
import { runBrain, briefText, decide, findingsSummary } from './brain.js';
import { setSetting, getSetting } from './db.js';
import { relinkProducts } from './storeimport.js';
import { salesView, invoicesView, invoiceDetail, inventoryView, brainView } from './storeviews.js';

const clean = (a) => a.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));

// D1's prepare/bind/first/all/run/batch on top of Durable Object SQL storage (ctx.storage.sql).
export function d1FromSql(sql, transaction = (fn) => fn()) {
  const exec = (q, b) => sql.exec(q, ...clean(b));
  const stmt = (q) => ({
    q, b: [],
    bind(...a) { const s = stmt(q); s.b = a; return s; },
    async first(col) { const r = exec(q, this.b).toArray()[0] ?? null; return col && r ? r[col] : r; },
    async all() { return { results: exec(q, this.b).toArray(), success: true }; },
    async run() { return this._run(); },
    _run() {
      const cur = exec(q, this.b);
      const results = cur.toArray();
      const id = sql.exec('SELECT last_insert_rowid() AS id').toArray()[0]?.id;
      return { results, success: true, meta: { changes: cur.rowsWritten ?? 0, last_row_id: Number(id) } };
    },
  });
  return {
    prepare: stmt,
    batch: async (list) => transaction(() => list.map((s) => s._run())),
    exec: async (q) => { sql.exec(q); return { count: 1 }; },
  };
}

export function storeStub(env, code) {
  if (!env.STORE_DATA) throw new Error('STORE_DATA (per-store database) is not set up');
  return env.STORE_DATA.get(env.STORE_DATA.idFromName(String(code).toUpperCase()));
}

// Call one action on a store's database: storeCall(env, store, 'items', { items }).
export async function storeCall(env, store, action, body = {}) {
  const res = await storeStub(env, store.code).fetch(`https://store.qilbo/${action}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ store: { id: store.id, code: store.code, name: store.name }, ...body }),
  });
  const out = await res.json().catch(() => ({ ok: false, error: `store database answered ${res.status}` }));
  if (!out.ok) throw new Error(out.error || 'store database error');
  return out;
}

const WRITES = new Set(['items', 'sales', 'relink', 'invoice', 'brain', 'decide', 'setting', 'post', 'drop', 'reset']);
const EXTRA_SQL = `
CREATE TABLE IF NOT EXISTS view_cache (key TEXT PRIMARY KEY, version TEXT, json TEXT);
CREATE INDEX IF NOT EXISTS idx_findings_product ON findings(product_id);
CREATE INDEX IF NOT EXISTS idx_upcs_product ON product_upcs(product_id);
CREATE INDEX IF NOT EXISTS idx_alerts_product ON price_alerts(product_id);
CREATE INDEX IF NOT EXISTS idx_pol_product ON purchase_order_lines(product_id);
CREATE INDEX IF NOT EXISTS idx_codes_product ON product_codes(product_id);
`;

const VIEWS_V = '3';

export class StoreData {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.db = d1FromSql(state.storage.sql, (fn) => state.storage.transactionSync(fn));
    this.ready = false;
  }

  async init(store) {
    if (!this.ready) {
      this.state.storage.sql.exec(STORE_SCHEMA);
      this.state.storage.sql.exec(EXTRA_SQL);
      for (const [k, v] of Object.entries(STORE_DEFAULTS)) {
        if ((await getSetting(this.db, k)) == null) await setSetting(this.db, k, v);
      }
      this.ready = true;
    }
    if (store?.id) {
      await this.db.prepare('INSERT OR IGNORE INTO stores(id, name) VALUES (?, ?)').bind(Number(store.id), store.name || store.code || 'Store').run();
    }
  }

  async fetch(req) {
    const action = new URL(req.url).pathname.slice(1);
    let body = {};
    try { body = await req.json(); } catch { /* empty */ }
    try {
      await this.init(body.store);
      const out = await this.handle(action, body);
      return Response.json({ ok: true, ...out });
    } catch (e) {
      return Response.json({ ok: false, error: String(e?.message || e) }, { status: 500 });
    }
  }

  // Screens are read often and data changes rarely: keep each screen's answer until the next change.
  // VIEWS_V goes up when a screen's shape changes, so answers saved by older code aren't served.
  // (Every row read counts against the Durable Objects quota.)
  async handle(action, b) {
    const db = this.db;
    if (action.startsWith('view_')) {
      const { store: _s, ...rest } = b;
      const key = VIEWS_V + ':' + action + ':' + JSON.stringify(rest);
      const ver = (await getSetting(db, 'data_version')) || '0';
      const hit = await db.prepare('SELECT json FROM view_cache WHERE key=? AND version=?').bind(key, ver).first();
      if (hit) return JSON.parse(hit.json);
      const out = await this.run(action, b);
      await db.prepare('INSERT OR REPLACE INTO view_cache(key, version, json) VALUES (?,?,?)').bind(key, ver, JSON.stringify(out)).run();
      return out;
    }
    const out = await this.run(action, b);
    if (WRITES.has(action)) {
      await setSetting(db, 'data_version', String(Date.now()));
      await db.prepare('DELETE FROM view_cache').run();
    }
    return out;
  }

  async run(action, b) {
    const db = this.db, store = Number(b.store?.id);
    switch (action) {
      case 'items':
        if (b.tax_in_amounts) await setSetting(db, 'sales_tax_in_amounts', '1');
        return importItems(db, b.items || [], { date: b.date || null, note: b.note || 'item list' });
      case 'sales':
        if (b.tax_in_amounts) await setSetting(db, 'sales_tax_in_amounts', '1');
        return importSales(db, b.sales || [], { file: b.file || null });
      case 'relink': return { merged: await relinkProducts(db) };
      case 'invoice': {
        const staged = await stageInvoice(db, b.invoice || {}, { file_key: b.file_key || null, source: b.source || 'store upload' });
        if (staged.duplicate) return { duplicate: true, invoice_id: staged.id };
        const posted = await postInvoice(db, staged.id);
        return { invoice_id: staged.id, distributor: staged.distributor, invoice_no: staged.invoice_no, invoice_date: staged.invoice_date,
          total: staged.total, lines: staged.lines.length, new_products: posted.new_products };
      }
      case 'stats': return { stats: await storeStats(db) };
      case 'view_sales': return { view: await salesView(db, { start: b.start || null, end: b.end || null, goals: b.goals || {} }) };
      case 'view_invoices': return { view: await invoicesView(db) };
      case 'view_invoice': return { view: await invoiceDetail(db, b.id) };
      case 'view_inventory': return { view: await inventoryView(db, b.goals || {}) };
      case 'view_brain': return { view: await brainView(db, store) };
      case 'brain': {
        const run = await runBrain(db, { store, ...(b.today ? { today: b.today } : {}) });
        const brief = await briefText(db, { store, max: b.max || 6, more: 'next time' });
        return { run, brief, summary: await findingsSummary(db, store) };
      }
      case 'decide': return { finding: await decide(db, b.id, b.decision, store) };
      case 'setting': {
        if (b.value !== undefined) await setSetting(db, b.key, b.value);
        return { value: await getSetting(db, b.key) };
      }
      default: throw new Error('unknown action ' + action);
    }
  }
}
