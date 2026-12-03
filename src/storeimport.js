// Putting a pilot store's rows into that store's own database (see storedata.js). Works on any D1-style db,
// so the same code runs inside the store's Durable Object and in the tests.
// Sales amounts are kept BEFORE tax for pilot stores (setting sales_tax_in_amounts = 0), unlike Discount Liquor,
// whose NRS reports include 7% tax.
import { normUpc } from './db.js';
import { extractSizeAndCleanName, classifyProduct, isTopShelfItem } from './ingest.js';

const keyName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim();
// A sale row with no barcode still needs a key: the POS item name (or SKU) stands in for it.
export const nameKey = (name) => 'name:' + keyName(name).slice(0, 80);

// Matching the same item across files that write it differently: "Tito's Handmade Vodka" + "750 ml" (price book)
// and "Tito's Handmade Vodka 750ml" (sales report) both become "titos handmade vodka 750ml".
const UNIT = { ml: 'ml', l: 'l', lt: 'l', ltr: 'l', liter: 'l', litre: 'l', oz: 'oz', floz: 'oz', pk: 'pk', pack: 'pk', ct: 'ct' };
function sizeTokens(t) {
  return t.replace(/(\d+(?:\.\d+)?)\s*(fl\.?\s*oz|ml|ltr|lt|liter|litre|l|oz|pk|pack|ct)\b/g, (m, n, u) => ` ${+n}${UNIT[u.replace(/[\s.]/g, '')] || u} `);
}
export function matchKey(name, size = '') {
  const t = sizeTokens(`${name || ''} ${size || ''}`.toLowerCase().replace(/[’'`]/g, '')).replace(/[^a-z0-9.]+/g, ' ').replace(/(^|\s)\.+|\.+(\s|$)/g, ' ');
  const seen = new Set();
  return t.split(' ').filter((w) => w && !seen.has(w) && seen.add(w)).join(' ');
}
const SIZE_WORD = /^\d+(\.\d+)?(ml|l|oz|pk|ct)$/;
export const baseKey = (key) => key.split(' ').filter((w) => !SIZE_WORD.test(w)).join(' ');
const sizeOf = (key) => key.split(' ').filter((w) => SIZE_WORD.test(w)).join(' ');

// The store's own POS department decides the category, unless it's clearly wrong (a bottle with a cost filed
// under lottery): then the name decides.
const DEPT_CATEGORY = [
  [/lotter|scratch|lotto|powerball/i, 'Lottery'], [/beer|malt|seltzer|cider/i, 'Beer & RTD'], [/wine|champagne|sake/i, 'Wine'],
  [/liquor|spirit|vodka|whisk|tequila|rum|gin|cognac|cordial|liqueur/i, 'Spirits'],
  [/cigar|tobacco|vape|papers|wraps|hookah|smoke/i, 'Tobacco'], [/soda|water|energy|juice|mixer|drink|ice\b/i, 'Drinks & Mixers'],
];
export const LOTTO_GAME = /\bcash(?!ew)|payout|jackpot|million|\bbonus\b|\d+\s*x\b|\bx\s*\d+|\blucky\b|bingo|crossword|scratch|\blotto|powerball|mega ?millions|fantasy ?5|\bpick ?\d|\bjumbo bucks|^\$?\d{5,}\s/i;
export function deptCategory(dept, guessed, cost) {
  const hit = DEPT_CATEGORY.find(([re]) => re.test(dept || ''));
  if (!hit) return guessed || (dept ? 'Snacks & Grocery' : null);
  if (hit[1] === 'Lottery' && cost > 0) return guessed && guessed !== 'Lottery' ? guessed : 'Snacks & Grocery';
  return hit[1];
}

async function chunked(db, stmts, n = 400) {
  const out = [];
  for (let i = 0; i < stmts.length; i += n) out.push(...(await db.batch(stmts.slice(i, i + n))));
  return out;
}

async function loadIndex(db) {
  const [u, p] = await db.batch([
    db.prepare('SELECT upc, product_id FROM product_upcs'),
    db.prepare('SELECT id, name, size, price, cost FROM products'),
  ]);
  const key = new Map(), base = new Map();
  for (const r of p.results) {
    const k = matchKey(r.name, r.size);
    if (!key.has(k)) key.set(k, r.id);
    const b = baseKey(k);
    if (!base.has(b)) base.set(b, []);
    base.get(b).push({ id: r.id, size: sizeOf(k), price: r.price, cost: r.cost });
  }
  return {
    upc: new Map(u.results.map((r) => [r.upc, r.product_id])),
    name: new Map(p.results.map((r) => [keyName(r.name), r.id])),
    key, base,
  };
}

// Find the product for a name (and size) the way a person would: same name and size; else, among the items with
// that name in several sizes, the one whose price is closest to what it rang (within 20%).
function findByName(idx, name, size = '', rang = null) {
  const k = matchKey(name, size);
  if (idx.key.has(k)) return idx.key.get(k);
  const list = idx.base.get(baseKey(k)) || [];
  const sz = sizeOf(k);
  const same = sz ? list.filter((x) => x.size === sz) : list;
  if (same.length === 1) return same[0].id;
  const pool = same.length ? same : sz ? [] : list;
  if (!pool.length) return null;
  if (pool.length === 1 && !sz) return pool[0].id;
  if (rang > 0) {
    const best = pool.filter((x) => x.price > 0).sort((a, b) => Math.abs(a.price - rang) - Math.abs(b.price - rang))[0];
    if (best && Math.abs(best.price - rang) / best.price <= 0.2) return best.id;
  }
  return null;
}

// Spelling slips between files ("Don Julio Repasado" vs "Don Julio Reposado"): a close name (a letter or two off),
// the same size, and a price within 15%. Only used to fold a sales item into a price-book item.
function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
function fuzzyFind(idx, name, size = '', price = null) {
  const k = matchKey(name, size), b = baseKey(k), sz = sizeOf(k);
  if (b.length < 6) return null;
  let best = null, second = null;
  for (const [bk, list] of idx.base) {
    if (Math.abs(bk.length - b.length) > 2 || bk[0] !== b[0]) continue;
    const d = lev(bk, b);
    if (d === 0 || d > Math.max(1, Math.floor(b.length / 10))) continue;
    for (const x of list) {
      if (sz && x.size && x.size !== sz) continue;
      if (price > 0 && x.price > 0 && Math.abs(x.price - price) / x.price > 0.15) continue;
      const c = { id: x.id, d };
      if (!best || d < best.d) { second = best; best = c; } else if (!second || d < second.d) second = c;
    }
  }
  return best && (!second || second.d > best.d) ? best.id : null;
}

function newProduct(db, it) {
  const { clean_name, size } = extractSizeAndCleanName(it.name);
  const price = it.price != null && it.price > 0 ? it.price : null;
  const c = classifyProduct(it.name, price || 0, it.upc || '', it.category || '');
  const top = isTopShelfItem(it.name, c.department, c.sub_category, price || 0) ? 1 : 0;
  return db.prepare(`INSERT INTO products(name, clean_name, size, category, sub_category, department, is_top_shelf, price, price_source, cost)
      VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id`)
    .bind(it.name, clean_name || it.name, it.size || size || null, it.category ? deptCategory(it.category, classifyProduct(it.name, price || 0, it.upc || '', '').category, it.cost) : c.category || null, c.sub_category || null,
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
    const id = (upc && (idx.upc.get(upc) || idx.upc.get(upc.slice(0, -1)))) || (it.ref && idx.upc.get(it.ref)) || findByName(idx, it.name, it.size);
    if (id) {
      it._id = id;
      const cost = it.cost > 0 ? it.cost : null;
      // a price book ("cost_known") is the truth: its empty cost clears a wrong one; other lists only fill in
      upd.push(db.prepare(`UPDATE products SET
          price = CASE WHEN price_source = 'manual' THEN price ELSE COALESCE(?, price) END,
          price_source = CASE WHEN price_source = 'manual' OR ? IS NULL THEN price_source ELSE 'register' END,
          cost = ${it.cost_known ? '?' : 'COALESCE(?, cost)'}, size = COALESCE(?, size), department = COALESCE(?, department),
          category = COALESCE(?, category), updated_at = datetime('now')
        WHERE id = ?`).bind(it.price > 0 ? it.price : null, it.price > 0 ? it.price : null, cost, it.size || null, it.category || null,
          it.category ? deptCategory(it.category, classifyProduct(it.name, it.price || 0, it.upc || '', '').category, cost) : null, id));
      if (it.ref) upd.push(db.prepare('INSERT OR IGNORE INTO product_upcs(upc, product_id) VALUES (?,?)').bind(it.ref, id));
      updated++;
    } else {
      const k = upc || it.ref || matchKey(it.name, it.size);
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
    if (it.ref) { idx.upc.set(it.ref, it._id); links.push(db.prepare('INSERT OR IGNORE INTO product_upcs(upc, product_id) VALUES (?,?)').bind(it.ref, it._id)); }
    idx.key.set(matchKey(it.name, it.size), it._id);
  });
  for (const it of items) {
    if (it._id && it.on_hand != null && it.on_hand >= 0) {
      links.push(db.prepare('INSERT INTO stock_counts(product_id, qty, counted_at, note) VALUES (?,?,?,?)')
        .bind(it._id, it.on_hand, date ? `${date} 23:00:00` : new Date().toISOString().replace('T', ' ').slice(0, 19), note));
    }
  }
  await chunked(db, [...upd, ...links]);
  const counted = items.filter((it) => it._id && it.on_hand != null && it.on_hand >= 0).length;
  const merged = await relinkProducts(db);
  return { items: items.length, new_products: fresh.length, updated, counted, merged };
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
    const rang = s.qty > 0 && s.amount > 0 ? s.amount / s.qty : null;
    const id = (upc && (idx.upc.get(upc) || idx.upc.get(upc.slice(0, -1)))) || idx.upc.get(s._key) || findByName(idx, s.name, '', rang);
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
  const merged = await relinkProducts(db);
  return {
    merged,
    rows: rows.length, days: days.length, from: days.sort()[0], to: days[days.length - 1],
    new_products: fresh.size, amount: +rows.reduce((a, s) => a + (+s.amount || 0), 0).toFixed(2),
  };
}

// One item, one row: a product first seen in a sales report (real barcode, no cost) is folded into the price-book
// item with the same name and size (or the same name and a price within 20%), which keeps its cost and department.
export async function relinkProducts(db) {
  // open-key items named after a department ("LOTTERY+ SCRATCH OFF", "Tobacco") belong to that department
  const keys = (await db.prepare(`SELECT id, name, category, department, price_source FROM products WHERE COALESCE(cost, 0) <= 0
      AND id NOT IN (SELECT product_id FROM product_upcs WHERE upc LIKE 'nrs:%')`).all()).results;
  const fix = [];
  for (const r of keys) {
    const short = String(r.name).trim().split(/\s+/).length <= 3;
    const hit = short && DEPT_CATEGORY.find(([re]) => re.test(r.name));
    // scratch-off games the price book doesn't list ("Cashbacks", "500 x The Cash", "Holiday bonus 200x")
    const game = r.price_source === 'estimated' && LOTTO_GAME.test(r.name) ? 'Lottery' : null; // only items first seen in a sales report
    const cat = (hit && hit[1]) || game;
    if (cat && cat !== r.category) fix.push(db.prepare('UPDATE products SET category=? WHERE id=?').bind(cat, r.id));
  }
  if (fix.length) await chunked(db, fix);
  const [p, u] = await db.batch([
    db.prepare('SELECT id, name, size, price, cost FROM products'),
    db.prepare('SELECT upc, product_id FROM product_upcs'),
  ]);
  const real = new Map(), refOnly = new Set();
  for (const r of u.results) {
    if (/^\d+$/.test(r.upc)) real.set(r.product_id, (real.get(r.product_id) || 0) + 1);
    else if (r.upc.startsWith('nrs:')) refOnly.add(r.product_id);
  }
  // targets: price-book items without a real barcode yet
  const idx = { key: new Map(), base: new Map() };
  for (const r of p.results) {
    if (!refOnly.has(r.id) || real.has(r.id)) continue;
    const k = matchKey(r.name, r.size);
    if (!idx.key.has(k)) idx.key.set(k, r.id);
    const b = baseKey(k);
    if (!idx.base.has(b)) idx.base.set(b, []);
    idx.base.get(b).push({ id: r.id, size: sizeOf(k), price: r.price, cost: r.cost });
  }
  const stmts = [];
  let merged = 0;
  const taken = new Set();
  for (const r of p.results) {
    if (!real.has(r.id) || refOnly.has(r.id) || r.cost > 0) continue;
    const to = findByName(idx, r.name, r.size, r.price) || fuzzyFind(idx, r.name, r.size, r.price);
    if (!to || to === r.id || taken.has(to)) continue;
    taken.add(to);
    merged++;
    stmts.push(
      db.prepare('UPDATE sales SET product_id=? WHERE product_id=?').bind(to, r.id),
      db.prepare('UPDATE OR IGNORE product_upcs SET product_id=? WHERE product_id=?').bind(to, r.id),
      db.prepare('DELETE FROM product_upcs WHERE product_id=?').bind(r.id),
      db.prepare('UPDATE invoice_lines SET product_id=? WHERE product_id=?').bind(to, r.id),
      db.prepare('UPDATE stock_counts SET product_id=? WHERE product_id=?').bind(to, r.id),
      db.prepare('UPDATE adjustments SET product_id=? WHERE product_id=?').bind(to, r.id),
      db.prepare('UPDATE findings SET product_id=? WHERE product_id=?').bind(to, r.id),
      db.prepare('UPDATE OR IGNORE product_codes SET product_id=? WHERE product_id=?').bind(to, r.id),
      db.prepare('UPDATE OR IGNORE price_book SET product_id=? WHERE product_id=?').bind(to, r.id),
      db.prepare('UPDATE OR IGNORE price_alerts SET product_id=? WHERE product_id=?').bind(to, r.id),
      db.prepare('DELETE FROM product_codes WHERE product_id=?').bind(r.id),
      db.prepare('DELETE FROM price_book WHERE product_id=?').bind(r.id),
      db.prepare('DELETE FROM price_alerts WHERE product_id=?').bind(r.id),
      db.prepare('DELETE FROM category_review_suggestions WHERE product_id=?').bind(r.id),
      db.prepare('UPDATE OR IGNORE purchase_order_lines SET product_id=? WHERE product_id=?').bind(to, r.id),
      db.prepare('DELETE FROM purchase_order_lines WHERE product_id=?').bind(r.id),
      db.prepare('DELETE FROM products WHERE id=?').bind(r.id),
    );
  }
  if (stmts.length) await chunked(db, stmts);
  return merged;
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
