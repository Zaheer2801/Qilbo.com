// What a new store's dashboard reads: Sales, Invoices, Inventory and Brain, from the store's own database.
// Pilot stores keep sales amounts BEFORE tax (setting sales_tax_in_amounts = '0'), so tax is taken out only when that's '1'.
import { inventory, getSetting, addDays, TAX } from './db.js';
import { listFindings, findingsSummary } from './brain.js';

const r2 = (n) => +(Number(n) || 0).toFixed(2);
const pctChange = (a, b) => (b > 0 ? +(((a - b) / b) * 100).toFixed(1) : null);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

async function taxOf(db) {
  return (await getSetting(db, 'sales_tax_in_amounts')) === '1' ? TAX : 0;
}

// Which margin goal an item falls under (the owner set these in onboarding).
// Open-key rings are named after the register department ("CIGARS & CIGARILLOS", "LOTTERY+ SCRATCH OFF").
const DEPT_NAMES = /^(liquor|beer|wine|lottery.*|cigar.*|cigarettes?|vape.*|papers.*|soda.*|water|energy drinks?|juice.*|chips.*|candy.*|ice cream.*|dairy.*|deli.*|general food|grocery.*|household|cleaning.*|pet food|vitamins.*|donuts.*|t ?shirt|fruit.*|meat.*|misc\.?|tobacco)$/i;
export function deptFromName(name) { const n = String(name || '').trim(); return DEPT_NAMES.test(n) ? n : null; }

export function goalKey(category, department) {
  const c = `${category || ''} ${department || ''}`;
  if (/beer|malt|seltzer|cider|rtd/i.test(c)) return 'beer';
  if (/wine|champagne|sake|prosecco|sangria/i.test(c)) return 'wine';
  if (/spirit|liquor|vodka|whisk|bourbon|scotch|tequila|mezcal|rum|gin|cognac|brandy|cordial|liqueur|schnapps/i.test(c)) return 'spirits';
  return 'other';
}
export const DEFAULT_GOALS = { spirits: 35, beer: 20, wine: 30, other: 30 };

async function range(db, start, end) {
  const span = await db.prepare('SELECT MIN(sale_date) first, MAX(sale_date) last, COUNT(DISTINCT sale_date) days FROM sales').first();
  const dspan = await db.prepare('SELECT MIN(sale_date) first, MAX(sale_date) last FROM dept_sales').first();
  const last = [span?.last, dspan?.last].filter(Boolean).sort().pop() || null;
  const first = [span?.first, dspan?.first].filter(Boolean).sort()[0] || null;
  const e = end || last;
  const s = start || (e ? addDays(e, -29) : null);
  return { start: s, end: e, available: { first, last, days: span?.days || 0 } };
}

// Lottery earns a commission on what it sells (the owner's rate), not price minus cost; it carries no sales tax.
const LOTTO = "(p.category = 'Lottery' AND COALESCE(p.cost, 0) <= 0)";
export const isLotto = (category, cost) => category === 'Lottery' && !(cost > 0);

// Open-key tobacco sales have no cost per sale: when the owner gives a usual margin, profit is estimated with it.
const TOB = "(p.category = 'Tobacco' AND COALESCE(p.cost, 0) <= 0)";

async function totals(db, s, e, tax, rate = 0.04, tob = 0) {
  const it = await db.prepare('SELECT COALESCE(SUM(amount),0) a, COALESCE(SUM(qty),0) q, COUNT(DISTINCT sale_date) d FROM sales WHERE sale_date BETWEEN ? AND ?').bind(s, e).first();
  const dp = await db.prepare('SELECT COALESCE(SUM(amount),0) a FROM dept_sales WHERE sale_date BETWEEN ? AND ? AND department NOT LIKE \'%lotter%\'').bind(s, e).first();
  const cg = await db.prepare(`SELECT COALESCE(SUM(s.qty*p.cost),0) c, COALESCE(SUM(s.amount),0) a FROM sales s JOIN products p ON p.id=s.product_id
      WHERE s.sale_date BETWEEN ? AND ? AND p.cost IS NOT NULL AND p.cost > 0`).bind(s, e).first();
  const lo = await db.prepare(`SELECT COALESCE(SUM(s.amount),0) a FROM sales s JOIN products p ON p.id=s.product_id
      WHERE s.sale_date BETWEEN ? AND ? AND ${LOTTO}`).bind(s, e).first();
  const sales = (it.a - lo.a + dp.a) / (1 + tax) + lo.a;
  const costedSales = cg.a / (1 + tax);
  const lottoProfit = lo.a * rate;
  const tb = tob > 0 ? await db.prepare(`SELECT COALESCE(SUM(s.amount),0) a FROM sales s JOIN products p ON p.id=s.product_id WHERE s.sale_date BETWEEN ? AND ? AND ${TOB}`).bind(s, e).first() : { a: 0 };
  const tobSales = tb.a / (1 + tax), tobProfit = tobSales * tob;
  const profit = costedSales - cg.c + lottoProfit + tobProfit, base = costedSales + lo.a + tobSales;
  return {
    sales: r2(sales), items: it.q, days: it.d,
    costed_sales: r2(costedSales), cost: r2(cg.c), lottery_sales: r2(lo.a), lottery_profit: r2(lottoProfit), estimated_profit: r2(tobProfit),
    profit: r2(profit),
    margin: base > 0 ? +(profit / base).toFixed(3) : null,
    coverage: sales > 0 ? +(base / sales).toFixed(3) : 0,
  };
}

export async function salesView(db, { start, end, goals = {} } = {}) {
  const g = { ...DEFAULT_GOALS, ...Object.fromEntries(Object.entries(goals || {}).filter(([, v]) => v != null && v !== '' && Number.isFinite(Number(v)))) };
  const rate = (Number(g.lottery) >= 0 ? Number(g.lottery) : 4) / 100;
  const tob = Number(g.tobacco) > 0 ? Number(g.tobacco) / 100 : 0;
  const tax = await taxOf(db);
  const rg = await range(db, start, end);
  if (!rg.end) return { empty: true, available: rg.available };
  const { start: s, end: e } = rg;
  const len = daysBetween(s, e);
  const pe = addDays(s, -1), ps = addDays(pe, -len);
  const cur = await totals(db, s, e, tax, rate, tob), prev = await totals(db, ps, pe, tax, rate, tob);

  const dailyRows = (await db.prepare(`SELECT d, SUM(a) a FROM (
        SELECT sale_date d, amount a FROM sales WHERE sale_date BETWEEN ?1 AND ?2
        UNION ALL SELECT sale_date d, amount a FROM dept_sales WHERE sale_date BETWEEN ?1 AND ?2 AND department NOT LIKE '%lotter%')
      GROUP BY d ORDER BY d`).bind(s, e).all()).results;
  const byDay = new Map(dailyRows.map((r) => [r.d, r.a / (1 + tax)]));
  const daily = [];
  for (let d = s; d <= e; d = addDays(d, 1)) daily.push({ d, amount: r2(byDay.get(d) || 0), has: byDay.has(d) });

  const wk = Array.from({ length: 7 }, () => ({ a: 0, n: 0 }));
  for (const x of daily) if (x.has) { const w = new Date(x.d + 'T12:00:00Z').getUTCDay(); wk[w].a += x.amount; wk[w].n++; }
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((name, i) => ({ name, avg: wk[i].n ? r2(wk[i].a / wk[i].n) : null }));

  const cats = (await db.prepare(`SELECT COALESCE(NULLIF(p.category,''), NULLIF(p.department,''), 'Not matched') name, SUM(s.qty) qty,
        SUM(CASE WHEN ${LOTTO} THEN 0 ELSE s.amount END) taxed, SUM(CASE WHEN ${LOTTO} THEN s.amount ELSE 0 END) lotto, SUM(CASE WHEN ${TOB} THEN s.amount ELSE 0 END) tobn,
        SUM(CASE WHEN p.cost > 0 THEN s.qty*p.cost END) cost, SUM(CASE WHEN p.cost > 0 THEN s.amount END) costed
      FROM sales s LEFT JOIN products p ON p.id=s.product_id WHERE s.sale_date BETWEEN ? AND ? GROUP BY 1`).bind(s, e).all()).results
    .map((c) => {
      const tobs = tob > 0 ? (c.tobn || 0) / (1 + tax) : 0;
      const costed = (c.costed || 0) / (1 + tax), profit = costed - (c.cost || 0) + (c.lotto || 0) * rate + tobs * tob, base = costed + (c.lotto || 0) + tobs;
      return { target: c.lotto > 0 && !c.costed ? rate : g[goalKey(c.name)] / 100, name: c.name, qty: c.qty, amount: r2((c.taxed || 0) / (1 + tax) + (c.lotto || 0)),
        profit: base > 0 ? r2(profit) : null, margin: base > 0 ? +(profit / base).toFixed(3) : null, commission: c.lotto > 0 && !c.costed };
    }).sort((a, b) => b.amount - a.amount);
  const depts = (await db.prepare('SELECT department name, SUM(qty) qty, SUM(amount) amount FROM dept_sales WHERE sale_date BETWEEN ? AND ? GROUP BY 1 ORDER BY amount DESC').bind(s, e).all()).results
    .map((d) => ({ ...d, amount: r2(d.amount / (1 + tax)) }));

  const top = (await db.prepare(`SELECT COALESCE(p.clean_name, p.name, s.name) name, p.size, p.cost, p.category, p.department, SUM(s.qty) qty, SUM(s.amount) amount
      FROM sales s LEFT JOIN products p ON p.id=s.product_id WHERE s.sale_date BETWEEN ? AND ?
      GROUP BY COALESCE(p.id, s.upc) ORDER BY amount DESC LIMIT 20`).bind(s, e).all()).results
    .map((t) => {
      const lotto = isLotto(t.category, t.cost);
      const amt = lotto ? t.amount : t.amount / (1 + tax), avg = t.qty ? amt / t.qty : null;
      const est = !lotto && tob > 0 && t.category === 'Tobacco' && !(t.cost > 0);
      const profit = lotto ? amt * rate : t.cost > 0 ? amt - t.qty * t.cost : est ? amt * tob : null;
      return { target: lotto ? rate : g[goalKey(t.category, t.department)] / 100, name: t.name, size: t.size, category: t.category, department: deptFromName(t.name) || t.department, qty: t.qty, amount: r2(amt), avg_price: avg && r2(avg),
        profit: profit == null ? null : r2(profit), margin: profit == null || !amt ? null : +(profit / amt).toFixed(3), commission: lotto, estimated: est };
    });

  return {
    empty: false, start: s, end: e, available: rg.available, tax_included: tax > 0, lottery_rate: rate, tobacco_rate: tob,
    totals: cur, prev: { start: ps, end: pe, ...prev },
    // Compare only with a period that has about as many report days; a half-empty earlier period makes every number look like a jump.
    comparable: prev.days >= cur.days * 0.8,
    change: prev.days >= cur.days * 0.8 ? { sales: pctChange(cur.sales, prev.sales), items: pctChange(cur.items, prev.items), profit: pctChange(cur.profit, prev.profit) } : { sales: null, items: null, profit: null },
    daily, weekdays, categories: cats, departments: depts, top,
  };
}

export async function invoicesView(db) {
  const list = (await db.prepare(`SELECT i.id, i.distributor, i.invoice_no, i.invoice_date, i.total, i.source, i.status, i.created_at,
        COUNT(l.id) lines, COUNT(l.product_id) matched
      FROM invoices i LEFT JOIN invoice_lines l ON l.invoice_id=i.id GROUP BY i.id ORDER BY COALESCE(i.invoice_date, i.created_at) DESC, i.id DESC LIMIT 300`).all()).results;
  if (!list.length) return { empty: true, invoices: [] };
  const last = list[0].invoice_date || list[0].created_at.slice(0, 10);
  const from30 = addDays(last, -29);
  const dist = (await db.prepare(`SELECT COALESCE(distributor,'Unknown') name, COUNT(*) n, SUM(total) total,
        SUM(CASE WHEN invoice_date >= ? THEN total ELSE 0 END) last30, MAX(invoice_date) last FROM invoices GROUP BY 1 ORDER BY total DESC`).bind(from30).all()).results
    .map((d) => ({ ...d, total: r2(d.total), last30: r2(d.last30) }));
  const months = (await db.prepare(`SELECT substr(invoice_date,1,7) m, SUM(total) total, COUNT(*) n FROM invoices WHERE invoice_date IS NOT NULL
      GROUP BY 1 ORDER BY 1 DESC LIMIT 6`).all()).results.reverse().map((x) => ({ ...x, total: r2(x.total) }));
  // Cost changes: each product's newest invoice cost against the one before it.
  const lines = (await db.prepare(`SELECT l.product_id, l.unit_cost, i.invoice_date d, i.distributor, COALESCE(p.clean_name, p.name, l.description) name, p.size, p.price
      FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id LEFT JOIN products p ON p.id=l.product_id
      WHERE l.product_id IS NOT NULL AND l.unit_cost > 0 ORDER BY l.product_id, i.invoice_date, i.id`).all()).results;
  const byP = new Map();
  for (const l of lines) { if (!byP.has(l.product_id)) byP.set(l.product_id, []); byP.get(l.product_id).push(l); }
  const changes = [];
  for (const arr of byP.values()) {
    if (arr.length < 2) continue;
    const now = arr[arr.length - 1];
    let before = null;
    for (let i = arr.length - 2; i >= 0; i--) if (Math.abs(arr[i].unit_cost - now.unit_cost) >= 0.01) { before = arr[i]; break; }
    if (!before || now.d < addDays(last, -90)) continue;
    const diff = now.unit_cost - before.unit_cost;
    changes.push({ name: now.name, size: now.size, distributor: now.distributor, date: now.d, was: r2(before.unit_cost), now: r2(now.unit_cost),
      diff: r2(diff), pct: +((diff / before.unit_cost) * 100).toFixed(1), price: now.price,
      margin: now.price > 0 ? +((now.price - now.unit_cost) / now.price).toFixed(3) : null });
  }
  changes.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
  const tot = list.reduce((a, x) => a + (x.invoice_date >= from30 ? x.total || 0 : 0), 0);
  return {
    empty: false, last, invoices: list.map((x) => ({ ...x, total: r2(x.total) })), distributors: dist, months,
    spend30: r2(tot), count30: list.filter((x) => x.invoice_date >= from30).length,
    unmatched: list.reduce((a, x) => a + (x.lines - x.matched), 0),
    changes: changes.slice(0, 40), ups: changes.filter((c) => c.diff > 0).length, downs: changes.filter((c) => c.diff < 0).length,
  };
}

export async function invoiceDetail(db, id) {
  const inv = await db.prepare('SELECT id, distributor, invoice_no, invoice_date, total, source, file_key, status FROM invoices WHERE id=?').bind(Number(id)).first();
  if (!inv) throw new Error('invoice not found');
  const lines = (await db.prepare(`SELECT l.id, l.description, l.item_code, l.upc, l.cases, l.bottles, l.unit_cost, l.line_total, l.product_id,
        COALESCE(p.clean_name, p.name) product, p.size, p.price
      FROM invoice_lines l LEFT JOIN products p ON p.id=l.product_id WHERE l.invoice_id=? ORDER BY l.id`).bind(inv.id).all()).results
    .map((l) => ({ ...l, margin: l.price > 0 && l.unit_cost > 0 ? +((l.price - l.unit_cost) / l.price).toFixed(3) : null }));
  return { invoice: inv, lines };
}

export async function inventoryView(db, goals = {}) {
  const tax = await taxOf(db);
  const g = { ...DEFAULT_GOALS, ...Object.fromEntries(Object.entries(goals || {}).filter(([, v]) => Number.isFinite(Number(v)))) };
  const rows = await inventory(db, { onlyTracked: false, days: 30, tax });
  if (!rows.length) return { empty: true, items: [], goals: g };
  const items = rows.map((r) => {
    const key = goalKey(r.category, r.department);
    const target = g[key] / 100;
    const m = r.margin;
    return {
      id: r.id, name: r.clean_name || r.name, size: r.size, category: r.category || r.department || null, distributor: r.distributor,
      cost: r.cost, price: r.price, margin: m, goal: key, target,
      flag: r.cost == null || r.cost <= 0 ? 'no_cost' : r.price == null ? 'no_price' : m < 0 ? 'loss' : m < target ? 'under' : 'ok',
      fix_price: r.cost > 0 && (m == null || m < target) ? Math.ceil(r.cost / (1 - target)) - 0.01 : null,
      sold30: r.sold30, sales30: r.sales_range_amount, last_sold: r.last_sold, per_week: r.per_week,
      on_hand: r.on_hand, status: r.status, stock_value: r.stock_value,
    };
  });
  const n = (f) => items.filter(f).length;
  const cats = new Map();
  for (const i of items) {
    const c = i.category || 'Uncategorized';
    const x = cats.get(c) || { name: c, n: 0, under: 0, sales30: 0 };
    x.n++; if (i.flag === 'under' || i.flag === 'loss') x.under++; x.sales30 += i.sales30 || 0;
    cats.set(c, x);
  }
  return {
    empty: false, goals: g, items,
    summary: {
      n: items.length, costed: n((i) => i.cost > 0), priced: n((i) => i.price > 0),
      under: n((i) => i.flag === 'under'), loss: n((i) => i.flag === 'loss'), no_cost: n((i) => i.flag === 'no_cost'),
      selling: n((i) => i.sold30 > 0), not_selling: n((i) => !i.sold30), counted: n((i) => i.on_hand != null && i.status !== 'NOT COUNTED'),
      stock_value: r2(items.reduce((a, i) => a + (i.stock_value || 0), 0)),
    },
    categories: [...cats.values()].map((c) => ({ ...c, sales30: r2(c.sales30) })).sort((a, b) => b.sales30 - a.sales30),
  };
}

export async function brainView(db, store) {
  const findings = await listFindings(db, { status: 'open,approved', store, limit: 150 });
  const done = await listFindings(db, { status: 'verified,skipped', store, limit: 30 });
  let lastRun = null;
  try { lastRun = await db.prepare('SELECT * FROM brain_runs ORDER BY id DESC LIMIT 1').first(); } catch { lastRun = null; }
  return { findings, done, summary: await findingsSummary(db, store), last_run: lastRun };
}
