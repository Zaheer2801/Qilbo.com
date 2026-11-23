// Label list: the owner types items in plain chat ("patron silver 750, dj repo 375 29.99, titos handle x2"),
// they collect on a list, and labels are printed only in full A4 pages of 12 so no paper is wasted.
// "print" prints a part page on purpose. The label design is the usual one (labels.js).
import { findLabelItems, toLabelItem } from './labels.js';
import { getSetting, setSetting } from './db.js';

export const PER_PAGE = 12;
const LIST_KEY = 'tg_label_list';
const PICK_KEY = 'tg_label_pick';

// ---------- reading what was typed ----------
const SIZES = [
  [/\b(?:half\s*gal(?:lon)?|handle|1\.75\s*l(?:iter|tr)?s?|1750\s*ml|1\.75)\b/, '1.75'],
  [/\b(?:half\s*pint|200\s*ml|200)\b/, '200'],
  [/\b(?:fifth|750\s*ml|750)\b/, '750'],
  [/\b(?:pint|375\s*ml|375)\b/, '375'],
  [/\b(?:100\s*ml|100)\b/, '100'],
  [/\b(?:minis?|nips?|shooters?|50\s*ml|50)\b/, '50'],
  [/\b(?:1\s*l(?:iter|tr)?|1000\s*ml)\b/, '1'],
];
const ALIASES = [
  [/\bdj\b/g, 'don julio'], [/\bgg\b/g, 'grey goose'], [/\bgray goose\b/g, 'grey goose'], [/\bna\b/g, 'new amsterdam'],
  [/\bjd\b/g, 'jack daniels'], [/\bjw\b/g, 'johnnie walker'], [/\bhenny\b/g, 'hennessy'], [/\brepo\b|\brep\b|\brepasado\b/g, 'reposado'],
  [/\bslvr\b/g, 'silver'], [/\bteq\b/g, 'tequila'], [/\bcapt\b/g, 'captain'], [/\bcasa\b/g, 'casamigos'],
];
const FILLER = /\b(?:please|pls|can|could|you|me|i|need|want|print|make|add|put|labels?|tags?|for|the|a|an|of|bottles?|on|to|list|also|and|one|ones)\b/g;
const notPrice = new Set(['1.75', '1.5', '1.50', '0.75', '0.375', '1.0', '1.00']);

// One typed piece -> { q (search words incl. size), price, copies, text }
export function parseLine(raw) {
  const text = String(raw || '').trim();
  let s = ' ' + text.toLowerCase().replace(/[’']/g, '').replace(/^\s*(?:[-*•]|\d{1,2}[.)])\s+/, '') + ' ';
  let copies = 1;
  const cp = s.match(/\s(?:x\s?([1-9])|([1-9])\s?x|([1-9])\s+(?:copies|labels|tags))\s/);
  if (cp) { copies = Number(cp[1] || cp[2] || cp[3]); s = s.replace(cp[0], ' '); }
  let price = null;
  const pm = s.match(/(?:\$|@|\bat\s+|\bfor\s+\$?)\s*(\d{1,4}(?:\.\d{1,2})?)\b/) || s.match(/\s(\d{1,4}\.\d{2})\s/);
  if (pm && !notPrice.has(pm[1])) { price = Number(pm[1]); s = s.replace(pm[0], ' '); }
  let size = '';
  for (const [re, v] of SIZES) { const m = s.match(re); if (m) { size = v; s = s.replace(m[0], ' '); break; } }
  for (const [re, v] of ALIASES) s = s.replace(re, v);
  s = s.replace(/[^a-z0-9.\s]/g, ' ').replace(FILLER, ' ').replace(/\s+/g, ' ').trim();
  return { q: [s, size].filter(Boolean).join(' '), words: s, size, price: price > 0 ? price : null, copies, text };
}

// A whole message -> pieces (one per line, comma, semicolon or "and")
export function splitList(text) {
  return String(text || '')
    .replace(/^\s*(?:\/?labels?|tags?)\b[\s:,-]*/i, '')
    .split(/\n|;|,(?!\d)|\s+(?:and|&|plus)\s+/i)
    .map((x) => x.trim()).filter((x) => /[a-z]/i.test(x));
}

// ---------- finding the product for one piece ----------
const SHORT = { reposado: ['repo', 'rep', 'repasado'], tequila: ['teq'], silver: ['slvr'], vodka: ['vod', 'vdk'], grey: ['gray'], daniels: ['daniel'] };
const GENERIC = new Set(['old', 'no', 'black', 'original', 'classic', 'regular', 'proof', 'vodka', 'tequila', 'gin', 'rum', 'whiskey', 'whisky', 'bourbon', 'brandy', 'cognac', 'liqueur', 'ml', 'l', 'pet', 'bt', 'btl', 'plastic', 'glass', 'trav', 'traveler', 'spirits']);
const extraWords = (name, words) => {
  const typed = new Set(words.split(/\s+/));
  return String(name).toLowerCase().replace(/'/g, '').split(/[^a-z]+/)
    .filter((t) => t && !GENERIC.has(t) && ![...typed].some((w) => t === w || t === w + 's' || (w.length >= 5 && t.startsWith(w)))).length;
};

// -> { status: 'ok', item } | { status: 'pick', items } | { status: 'none' }
export async function resolveLine(db, line) {
  if (!line.words) return { status: 'none' };
  let found = await findLabelItems(db, line.q, 60);
  if (line.size) found = found.filter((i) => parseFloat(i.size?.num) === parseFloat(line.size));
  if (!line.price) found = found.filter((i) => i.price != null && Number(i.price) > 0);
  if (!found.length) return { status: 'none' };
  // only add without asking when every typed word is a whole word of the name ("royal" must not grab "royalechoco")
  const whole = (i) => { const toks = String(i.raw).toLowerCase().replace(/'/g, '').split(/[^a-z0-9]+/);
    return line.words.split(/\s+/).every((w) => toks.some((t) => t === w || t === w + 's' || t + 's' === w || (SHORT[w] || []).includes(t))); };
  if (found.length === 1) return whole(found[0]) ? { status: 'ok', item: found[0] } : { status: 'pick', items: found };
  // plain product beats flavours: "new amsterdam 750" -> the one with no extra words, if there is exactly one
  const scored = found.map((i) => ({ i, x: extraWords(i.raw, line.words) })).sort((a, b) => a.x - b.x);
  if (scored[0].x === 0 && scored[1].x > 0 && whole(scored[0].i)) return { status: 'ok', item: scored[0].i };
  return { status: 'pick', items: found };
}

// ---------- the list itself: [{ id, price }] one entry per printed label ----------
export async function getList(db) {
  try { const v = JSON.parse(await getSetting(db, LIST_KEY, '[]')); return Array.isArray(v) ? v : []; } catch { return []; }
}
export const saveList = (db, list) => setSetting(db, LIST_KEY, JSON.stringify(list.slice(0, 120)));
export function addToList(list, item, price, copies = 1) {
  for (let k = 0; k < copies; k++) list.push({ id: item.id, price: price ?? null });
  return list;
}

// Choices waiting for a tap (so "Add all" works); key -> { ids, price }
export async function savePick(db, ids, price) {
  let all = {};
  try { all = JSON.parse(await getSetting(db, PICK_KEY, '{}')) || {}; } catch {}
  const key = Date.now().toString(36).slice(-6) + Math.random().toString(36).slice(2, 4);
  const keys = Object.keys(all);
  if (keys.length > 20) delete all[keys[0]];
  all[key] = { ids, price };
  await setSetting(db, PICK_KEY, JSON.stringify(all));
  return key;
}
export async function takePick(db, key) {
  try { const all = JSON.parse(await getSetting(db, PICK_KEY, '{}')) || {}; return all[key] || null; } catch { return null; }
}

// List entries -> label items (fresh name, UPC, price from the product; a typed price wins)
export async function listItems(db, list) {
  const ids = [...new Set(list.map((e) => e.id))];
  if (!ids.length) return [];
  const rows = (await db.prepare(`SELECT p.*, (SELECT upc FROM product_upcs u WHERE u.product_id = p.id LIMIT 1) AS upc,
      (SELECT MAX(sale_date) FROM sales s WHERE s.product_id = p.id) AS last_sold
    FROM products p WHERE p.id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results;
  const byId = new Map(rows.map((r) => [r.id, toLabelItem(r)]));
  return list.map((e) => {
    const it = byId.get(e.id);
    if (!it) return null;
    return e.price ? { ...it, price: e.price, priceSource: 'typed', qilboPrice: it.price } : it;
  }).filter(Boolean);
}

export const pagesLeft = (n) => (n % PER_PAGE ? PER_PAGE - (n % PER_PAGE) : 0);
