// Price watch: each morning, compare what the register charged yesterday with the price the owner approved.
// NRS daily sales are totals per item per day, with 7% tax inside, and card sales also carry a 4% card fee.
// So one item at a $59.99 cash price can show $64.19 (cash) up to $66.76 (card) each. Anything outside that
// band means the price was changed at the register (an employee override), up or down.
import { addDays } from './db.js';

export const TAX = 1.07, CARD = 1.04;
const SLACK = 0.02;                 // cents of rounding per line

// Each-price with tax -> the shelf (cash) price behind it: cash .99 → card .99 → cash .49 → card .49 → cash x9 → card x9 → round dollars
export function cashFrom(eachWithTax) {
  const v = Number(eachWithTax) / TAX;
  if (!(v > 0)) return null;
  const ends = (c, list, ds) => { for (const d of ds) { const x = Math.round((c + d) * 100) / 100; if (list.includes(Math.round(x * 100) % 100)) return x; } return null; };
  const nines = Array.from({ length: 10 }, (_, k) => k * 10 + 9);
  // exact cents first, then allow a cent of rounding
  for (const ds of [[0], [0.01, -0.01]])
    for (const [c, list] of [[v, [99]], [v / CARD, [99]], [v, [49]], [v / CARD, [49]], [v, nines], [v / CARD, nines], [v, [0]], [v / CARD, [0]]]) {
      const x = ends(c, list, ds);
      if (x != null) return x;
    }
  return null;
}

// Was this day's average each-price possible at the approved cash price (any mix of cash and card)?
export function fits(eachWithTax, approved) {
  const lo = approved * TAX, hi = approved * TAX * CARD;
  return eachWithTax >= lo - SLACK - lo * 0.002 && eachWithTax <= hi + SLACK + hi * 0.002;
}

// The approved price for an item: owner's price book > a price the owner typed > what it usually rang the last 4 weeks
export async function approvedPrices(db, ids, day) {
  const out = new Map();
  if (!ids.length) return out;
  const ph = ids.map(() => '?').join(',');
  for (const r of (await db.prepare(`SELECT product_id, cash_price FROM price_book WHERE product_id IN (${ph})`).bind(...ids).all()).results)
    out.set(r.product_id, { price: r.cash_price, from: 'approved' });
  for (const r of (await db.prepare(`SELECT id, price FROM products WHERE id IN (${ph}) AND price_source = 'manual' AND price > 0`).bind(...ids).all()).results)
    if (!out.has(r.id)) out.set(r.id, { price: r.price, from: 'set' });
  const hist = (await db.prepare(`SELECT product_id, sale_date, qty, amount FROM sales
      WHERE product_id IN (${ph}) AND sale_date >= ? AND sale_date < ? AND qty > 0 AND amount > 0`).bind(...ids, addDays(day, -28), day).all()).results;
  const by = new Map();
  for (const h of hist) {
    const p = cashFrom(h.amount / h.qty);
    if (p == null) continue;
    if (!by.has(h.product_id)) by.set(h.product_id, new Map());
    const m = by.get(h.product_id); m.set(p, (m.get(p) || 0) + 1);
  }
  for (const [id, m] of by) {
    if (out.has(id)) continue;
    const tot = [...m.values()].reduce((a, b) => a + b, 0);
    const [p, n] = [...m].sort((a, b) => b[1] - a[1])[0];
    if (n >= 2 && n / tot >= 0.5) out.set(id, { price: p, from: 'usual' });
  }
  return out;
}

// Find yesterday's off-price items and save them as alerts. Returns the new alerts.
export async function checkPrices(db, day) {
  const rows = (await db.prepare(`SELECT s.product_id, s.qty, s.amount, p.name, p.category
      FROM sales s JOIN products p ON p.id = s.product_id
      WHERE s.sale_date = ? AND s.qty > 0 AND s.amount > 0 AND s.upc NOT LIKE '798028%' AND p.category IN ('Spirits', 'Wine', 'Beer & RTD')`).bind(day).all()).results;
  if (!rows.length) return [];
  // one line per product (a product can ring under two barcodes)
  const per = new Map();
  for (const r of rows) {
    const x = per.get(r.product_id) || { ...r, qty: 0, amount: 0 };
    x.qty += r.qty; x.amount += r.amount; per.set(r.product_id, x);
  }
  const ids = [...per.keys()];
  const ok = await approvedPrices(db, ids, day);
  const found = [];
  for (const [id, r] of per) {
    const a = ok.get(id);
    if (!a) continue;
    const each = r.amount / r.qty;
    if (fits(each, a.price)) continue;
    // best guess at the price it rang; with a mix of sales on one day it's an average
    const rang = cashFrom(each) ?? Math.round((each / TAX / (each > a.price * TAX ? CARD : 1)) * 100) / 100;
    const diff = rang - a.price;
    if (Math.abs(diff) < 0.5 || Math.abs(diff) / a.price < 0.03) continue;   // ignore pennies
    found.push({ id, name: r.name, approved: a.price, from: a.from, rang, qty: r.qty, exact: cashFrom(each) != null });
  }
  if (!found.length) return [];
  // how many of the last 7 days it rang off-price (one day = maybe a one-time discount; several = the price was changed)
  const week = (await db.prepare(`SELECT product_id, sale_date, SUM(qty) qty, SUM(amount) amount FROM sales
      WHERE product_id IN (${found.map(() => '?').join(',')}) AND sale_date > ? AND sale_date <= ? AND qty > 0 GROUP BY product_id, sale_date`)
    .bind(...found.map((f) => f.id), addDays(day, -7), day).all()).results;
  for (const f of found) f.days = week.filter((w) => w.product_id === f.id && !fits(w.amount / w.qty, f.approved)).length || 1;
  const fresh = [];
  for (const f of found) {
    const prev = await db.prepare(`SELECT status, rang, sale_date FROM price_alerts WHERE product_id = ? AND sale_date < ? ORDER BY sale_date DESC LIMIT 1`).bind(f.id, day).first();
    const same = prev && Math.abs(prev.rang - f.rang) < 0.01;
    if (same && prev.status === 'kept') continue;                                          // owner already said keep
    if (same && ['pending', 'asked'].includes(prev.status) && prev.sale_date >= addDays(day, -14)) continue;   // already asked, still waiting
    f.stale = f.from === 'set' && f.days >= 4;
    const r = await db.prepare(`INSERT OR IGNORE INTO price_alerts(product_id, sale_date, approved, rang, qty, days) VALUES (?,?,?,?,?,?) RETURNING id`)
      .bind(f.id, day, f.approved, f.rang, f.qty, f.days).first();
    if (r?.id) fresh.push({ ...f, alertId: r.id, again: prev?.status === 'back' });
  }
  return fresh;
}

const $ = (n) => '$' + Number(n).toFixed(2);
const escH = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function alertText(day, alerts) {
  const lines = [`💲 <b>Price changes at the register (${day})</b>`,
    'These rang at a different price than you set. Keep the new price, or change it back in NRS.', ''];
  alerts.forEach((a, k) => {
    const dir = a.rang < a.approved ? '🔻' : '🔺';
    const how = a.again ? ' · <b>still wrong after you said change it back</b>' : a.stale ? ' · rang this way all week, maybe the price in Qilbo is old' : a.days >= 2 ? ` · ${a.days} days this week, looks changed in NRS` : a.qty <= 1 ? ' · one sale, maybe a one-time discount' : '';
    lines.push(`${k + 1}. ${dir} <b>${escH(a.name)}</b>: ${$(a.approved)} → <b>${a.exact ? '' : '~'}${$(a.rang)}</b> (${a.qty} sold${how})`);
  });
  lines.push('', '<i>Prices are cash prices before tax.</i>');
  return lines.join('\n');
}

export function alertButtons(alerts) {
  return alerts.slice(0, 15).map((a, k) => [
    { text: `✅ ${k + 1} Keep ${$(a.rang)}`, callback_data: `pk:${a.alertId}` },
    { text: `↩️ Back ${$(a.approved)}`, callback_data: `pb:${a.alertId}` },
    { text: '💬 Ask', callback_data: `pq:${a.alertId}` },
  ]);
}

// Owner's answer. Returns text to send back.
export async function decideAlert(db, alertId, act) {
  const a = await db.prepare(`SELECT a.*, p.name FROM price_alerts a JOIN products p ON p.id = a.product_id WHERE a.id = ?`).bind(alertId).first();
  if (!a) return { text: 'That alert is gone.' };
  if (act === 'keep') {
    await db.batch([
      db.prepare(`UPDATE price_alerts SET status='kept', decided_at=datetime('now') WHERE id=?`).bind(alertId),
      db.prepare(`INSERT INTO price_book(product_id, cash_price, source, approved_at) VALUES (?,?, 'kept', datetime('now'))
        ON CONFLICT(product_id) DO UPDATE SET cash_price=excluded.cash_price, source='kept', approved_at=excluded.approved_at`).bind(a.product_id, a.rang),
      db.prepare(`UPDATE products SET price=?, price_source='manual', price_warning=NULL, updated_at=datetime('now') WHERE id=?`).bind(a.rang, a.product_id),
    ]);
    return { text: `✅ Kept <b>${escH(a.name)}</b> at ${$(a.rang)}. Make sure NRS back office has ${$(a.rang)} as the Org price too.\nNew shelf label added to your label list.`, label: { id: a.product_id, price: a.rang } };
  }
  if (act === 'back') {
    await db.batch([
      db.prepare(`UPDATE price_alerts SET status='back', decided_at=datetime('now') WHERE id=?`).bind(alertId),
      db.prepare(`INSERT INTO price_book(product_id, cash_price, source, approved_at) VALUES (?,?, 'owner', datetime('now'))
        ON CONFLICT(product_id) DO UPDATE SET cash_price=excluded.cash_price, source='owner', approved_at=excluded.approved_at`).bind(a.product_id, a.approved),
    ]);
    return { text: `↩️ <b>${escH(a.name)}</b> stays ${$(a.approved)}.\nIn NRS back office, set its Org price back to <b>${$(a.approved)}</b>. I'll check again tomorrow and tell you if it still rings ${$(a.rang)}.` };
  }
  await db.prepare(`UPDATE price_alerts SET status='asked', decided_at=datetime('now') WHERE id=?`).bind(alertId).run();
  return {
    text: `💬 Forward this to your employee 👇`,
    forward: `Hi, on ${a.sale_date} ${a.name} rang up at ${$(a.rang)} instead of ${$(a.approved)}. Did you change the price? Please tell me why. Don't change prices at the register without asking me. Thanks!`,
  };
}
