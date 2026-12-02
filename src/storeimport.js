// Putting a pilot store's rows into that store's own database (see storedata.js). Works on any D1-style db,
// so the same code runs inside the store's Durable Object and in the tests.
// Sales amounts are kept BEFORE tax for pilot stores (setting sales_tax_in_amounts = 0), unlike Discount Liquor,
// whose NRS reports include 7% tax.
import { normUpc } from './db.js';
import { extractSizeAndCleanName, classifyProduct, isTopShelfItem } from './ingest.js';

const keyName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim();
// A sale row with no barcode still needs a key: the POS item name (or SKU) stands in for it.
export const nameKey = (name) => 'name:' + keyName(name).slice(0, 80);

async function chunked(db, stmts, n = 400) {
  const out = [];
  for (let i = 0; i < stmts.length; i += n) out.push(...(await db.batch(stmts.slice(i, i + n))));
  return out;
}

async function loadIndex(db) {
  const [u, p] = await db.batch([
    db.prepare('SELECT upc, product_id FROM product_upcs'),
    db.prepare('SELECT id, name, size FROM products'),
  ]);
  return {
    upc: new Map(u.results.map((r) => [r.upc, r.product_id])),
    name: new Map(p.results.map((r) => [keyName(r.name), r.id])),
  };
}

function newProduct(db, it) {
  const { clean_name, size } = extractSizeAndCleanName(it.name);
  const price = it.price != null && it.price > 0 ? it.price : null;
  const c = classifyProduct(it.name, price || 0, it.upc || '', it.category || '');
  const top = isTopShelfItem(it.name, c.department, c.sub_category, price || 0) ? 1 : 0;
  return db.prepare(`INSERT INTO products(name, clean_name, size, category, sub_category, department, is_top_shelf, price, price_source, cost)
      VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id`)
    .bind(it.name, clean_name || it.name, it.size || size || null, c.category || it.category || null, c.sub_category || null,
      it.category || c.department || null, top, price, price != null ? (it.price_source || 'register') : 'estimated', it.cost ?? null);
}

// Item list from the POS: adds new items, fills price and cost, and records on-hand as a shelf count.
// Never overwrites a price the owner set by hand (price_source = 'manual').
export async function importItems(db, items, { date = null, note = 'item list' } = {}) {
  const idx = await loadIndex(db);
  const fresh = [], seen = new Set();
  let updated = 0;
  const upd = [];
  for (const it of items) {
    const upc = normUpc(it.upc || '');
    const id = (upc && (idx.upc.get(upc) || idx.upc.get(upc.slice(0, -1)))) || idx.name.get(keyName(it.name));
    if (id) {
      it._id = id;
      upd.push(db.prepare(`UPDATE products SET
          price = CASE WHEN price_source = 'manual' THEN price ELSE COALESCE(?, price) END,
          price_source = CASE WHEN price_source = 'manual' OR ? IS NULL THEN price_source ELSE 'register' END,
          cost = COALESCE(?, cost), size = COALESCE(size, ?), department = COALESCE(department, ?), updated_at = datetime('now')
        WHERE id = ?`).bind(it.price > 0 ? it.price : null, it.price > 0 ? it.price : null, it.cost > 0 ? it.cost : null, it.size || null, it.category || null, id));
      updated++;
    } else {
      const k = upc || keyName(it.name);
      if (seen.has(k)) continue;
      seen.add(k);
      fresh.push(it);
    }
  }
  const res = await chunked(db, fresh.map((it) => newProduct(db, it)));
  const links = [];
  fresh.forEach((it, i) => {
    it._id = res[i].results[0].id;
    idx.name.set(keyName(it.name), it._id);
    const upc = normUpc(it.upc || '');
    if (upc) { idx.upc.set(upc, it._id); links.push(db.prepare('INSERT OR IGNORE INTO product_upcs(upc, product_id) VALUES (?,?)').bind(upc, it._id)); }
  });
  for (const it of items) {
    if (it._id && it.on_hand != null && it.on_hand >= 0) {
      links.push(db.prepare('INSERT INTO stock_counts(product_id, qty, counted_at, note) VALUES (?,?,?,?)')
        .bind(it._id, it.on_hand, date ? `${date} 23:00:00` : new Date().toISOString().replace('T', ' ').slice(0, 19), note));
    }
  }
  await chunked(db, [...upd, ...links]);
  const counted = items.filter((it) => it._id && it.on_hand != null && it.on_hand >= 0).length;
  return { items: items.length, new_products: fresh.length, updated, counted };
}

// Sales rows ({date, upc, name, qty, amount}); amounts before tax. A day already loaded is replaced by the new file,
// so sending the same report twice never doubles the sales.
export async function importSales(db, sales, { file = null } = {}) {
  const rows = sales.filter((s) => s.date && (s.upc || s.name));
  if (!rows.length) return { rows: 0, days: 0, new_products: 0, amount: 0 };
  const idx = await loadIndex(db);
  const fresh = new Map();
  for (const s of rows) {
    const upc = normUpc(s.upc || '');
    s._key = upc || nameKey(s.name);
    const id = (upc && (idx.upc.get(upc) || idx.upc.get(upc.slice(0, -1)))) || idx.upc.get(s._key) || idx.name.get(keyName(s.name));
    if (id) s._id = id;
    else if (!fresh.has(s._key)) {
      const price = s.qty > 0 && s.amount > 0 ? +(s.amount / s.qty).toFixed(2) : null;
      fresh.set(s._key, { name: s.name || s.upc, upc, price, price_source: 'estimated', category: s.category });
    }
  }
  const list = [...fresh.entries()];
  const res = await chunked(db, list.map(([, it]) => newProduct(db, it)));
  const links = [];
  list.forEach(([k, it], i) => {
    const id = res[i].results[0].id;
    idx.upc.set(k, id);
    idx.name.set(keyName(it.name), id);
    links.push(db.prepare('INSERT OR IGNORE INTO product_upcs(upc, product_id) VALUES (?,?)').bind(k, id));
  });
  for (const s of rows) if (!s._id) s._id = idx.upc.get(s._key);
  const days = [...new Set(rows.map((s) => s.date))];
  const stmts = [...links, ...days.map((d) => db.prepare('DELETE FROM sales WHERE sale_date=?').bind(d))];
  for (const s of rows) {
    stmts.push(db.prepare(`INSERT INTO sales(sale_date, upc, name, qty, amount, product_id) VALUES (?,?,?,?,?,?)
        ON CONFLICT(sale_date, upc) DO UPDATE SET qty = qty + excluded.qty, amount = amount + excluded.amount`)
      .bind(s.date, s._key, s.name || null, s.qty, +(+s.amount || 0).toFixed(2), s._id));
  }
  if (file) stmts.push(db.prepare('INSERT OR REPLACE INTO processed_files(name) VALUES (?)').bind(String(file)));
  await chunked(db, stmts);

  // Products first seen in sales get their price from what they rang (most common single-unit price in the file).
  const est = new Map();
  for (const s of rows) {
    if (!fresh.has(s._key) || !(s.qty > 0) || !(s.amount > 0)) continue;
    const e = est.get(s._id) || { q: 0, a: 0 };
    e.q += s.qty; e.a += s.amount;
    est.set(s._id, e);
  }
  await chunked(db, [...est].map(([id, e]) => db.prepare("UPDATE products SET price = ? WHERE id = ? AND price_source = 'estimated'").bind(+(e.a / e.q).toFixed(2), id)));
  return {
    rows: rows.length, days: days.length, from: days.sort()[0], to: days[days.length - 1],
    new_products: fresh.size, amount: +rows.reduce((a, s) => a + (+s.amount || 0), 0).toFixed(2),
  };
}

// What's in a store's database, for the progress message and the onboarding checklist.
export async function storeStats(db) {
  const [p, s, i, c] = await db.batch([
    db.prepare('SELECT COUNT(*) n, SUM(CASE WHEN cost > 0 THEN 1 ELSE 0 END) costed, SUM(CASE WHEN price > 0 THEN 1 ELSE 0 END) priced FROM products'),
    db.prepare('SELECT COUNT(DISTINCT sale_date) days, MIN(sale_date) first, MAX(sale_date) last, COALESCE(SUM(amount),0) amount FROM sales'),
    db.prepare("SELECT COUNT(*) n, MIN(invoice_date) first, MAX(invoice_date) last FROM invoices WHERE status = 'posted'"),
    db.prepare('SELECT COUNT(DISTINCT product_id) n FROM stock_counts'),
  ]);
  const one = (r) => r.results[0] || {};
  return { products: one(p), sales: one(s), invoices: one(i), counted: one(c).n || 0 };
}
