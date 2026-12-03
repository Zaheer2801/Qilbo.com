// Reading a pilot store's own files: item lists and sales reports from any POS (Clover, Square, Modisoft,
// NRS, Lightspeed, plain spreadsheets). Files come as CSV, TSV/TXT or Excel (.xlsx). We find the header row,
// work out which column is which from its name, and hand back plain rows. Nothing here touches a database.
import { parseCsv } from './ingest.js';

// ---------- tables from files ----------

// A tiny .zip reader (enough for .xlsx): stored and deflated entries, using the platform's DecompressionStream.
export async function unzip(bytes, want = () => true) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip file');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = {};
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (!want(name)) continue;
    const lnlen = dv.getUint16(local + 26, true), lxlen = dv.getUint16(local + 28, true);
    const data = u8.subarray(local + 30 + lnlen + lxlen, local + 30 + lnlen + lxlen + csize);
    if (method === 0) out[name] = data;
    else if (method === 8) out[name] = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  }
  return out;
}

const xmlText = (s) => String(s).replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
const colIndex = (ref) => { let n = 0; for (const c of String(ref).replace(/\d+/g, '')) n = n * 26 + (c.charCodeAt(0) - 64); return n - 1; };

// First sheet of an .xlsx as rows of strings.
export async function readXlsx(bytes) {
  const files = await unzip(bytes, (n) => /^xl\/(sharedStrings\.xml|workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(n));
  const dec = new TextDecoder();
  const get = (n) => (files[n] ? dec.decode(files[n]) : '');
  const shared = [...get('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map((m) => [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => xmlText(t[1])).join(''));
  // the first sheet in workbook order
  let sheet = 'xl/worksheets/sheet1.xml';
  const first = get('xl/workbook.xml').match(/<sheet\b[^>]*r:id="([^"]+)"/);
  if (first) {
    const rel = get('xl/_rels/workbook.xml.rels').match(new RegExp(`<Relationship\\b[^>]*Id="${first[1]}"[^>]*Target="([^"]+)"`))
      || get('xl/_rels/workbook.xml.rels').match(new RegExp(`<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${first[1]}"`));
    if (rel) sheet = 'xl/' + rel[1].replace(/^\/?xl\//, '').replace(/^\//, '');
  }
  if (!files[sheet]) sheet = Object.keys(files).filter((k) => k.startsWith('xl/worksheets/')).sort()[0];
  if (!sheet) throw new Error('no sheet in this Excel file');
  const rows = [];
  for (const rm of get(sheet).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    let auto = 0;
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], body = cm[2] || '';
      const ref = attrs.match(/\br="([A-Z]+\d+)"/);
      const i = ref ? colIndex(ref[1]) : auto;
      auto = i + 1;
      const t = (attrs.match(/\bt="(\w+)"/) || [])[1];
      let v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      if (t === 's') v = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') v = [...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => xmlText(x[1])).join('');
      else if (v != null) v = xmlText(v);
      row[i] = v ?? '';
    }
    for (let i = 0; i < row.length; i++) if (row[i] == null) row[i] = '';
    if (row.some((x) => String(x).trim() !== '')) rows.push(row.map((x) => String(x)));
  }
  return rows;
}

// Any supported file → rows of strings. Throws a plain-English error for what we can't read yet.
export async function readTable(bytes, name = '', mime = '') {
  const n = String(name).toLowerCase();
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (/\.xlsx$/.test(n) || (u8[0] === 0x50 && u8[1] === 0x4b)) return readXlsx(u8);
  if (/\.xls$/.test(n) || (u8[0] === 0xd0 && u8[1] === 0xcf)) throw new Error('Old Excel (.xls) files can’t be read yet. Please save it as .xlsx or CSV and send it again.');
  if (/\.pdf$/.test(n) || /pdf|image\//.test(mime)) throw new Error('not a spreadsheet');
  let text = new TextDecoder('utf-8').decode(u8).replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0];
  if ((firstLine.match(/\t/g) || []).length > (firstLine.match(/,/g) || []).length) {
    return text.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split('\t'));
  }
  if ((firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length + 1) {
    text = text.replace(/;/g, ',');
  }
  return parseCsv(text);
}

// ---------- which column is which ----------

const norm = (h) => String(h || '').toLowerCase().replace(/[_\-./#()]+/g, ' ').replace(/\s+/g, ' ').trim();
// Header names seen in POS exports, best first. A header matches when it equals one of these, or starts with
// one followed by a space (so "Current Quantity Main St" matches "current quantity").
const FIELDS = {
  upc: ['upc', 'upc code', 'upc plu', 'plu upc', 'barcode', 'bar code', 'gtin', 'ean', 'scan code', 'scancode', 'item upc', 'product code', 'item code', 'plu', 'item lookup code', 'sku upc'],
  sku: ['sku', 'item number', 'item no', 'item id', 'article', 'code'],
  name: ['item name', 'product name', 'name', 'item', 'description', 'item description', 'product', 'product description', 'desc', 'title'],
  variation: ['variation name', 'variation', 'variant', 'option'],
  size: ['size', 'unit size', 'pack size', 'volume', 'container size'],
  category: ['category', 'categories', 'reporting category', 'department', 'dept', 'department name', 'class', 'item type', 'product category', 'group'],
  price: ['price', 'retail', 'retail price', 'unit price', 'selling price', 'sell price', 'regular price', 'base price', 'price each', 'current price', 'default price', 'sale price'],
  cost: ['cost', 'unit cost', 'default unit cost', 'avg cost', 'average cost', 'last cost', 'cost price', 'item cost', 'case cost each'],
  on_hand: ['qty on hand', 'quantity on hand', 'on hand', 'qoh', 'current quantity', 'in stock', 'stock', 'stock qty', 'inventory', 'available', 'onhand', 'stock on hand', 'quantity'],
  sold: ['qty sold', 'quantity sold', 'sold', 'items sold', 'units sold', 'sold count', 'sold qty', 'net qty', 'net quantity', 'qty', 'quantity', 'count', 'units', 'sales qty', 'total qty', 'item count'],
  gross: ['gross sales', 'gross', 'gross amount', 'sales amount', 'total sales', 'amount', 'sales', 'total', 'sales $', 'revenue', 'ext price', 'extended price', 'sales total'],
  net: ['net sales', 'net amount', 'net', 'net total'],
  tax: ['tax', 'taxes', 'tax amount', 'sales tax'],
  date: ['date', 'sale date', 'business date', 'transaction date', 'day', 'sold date', 'order date'],
};

function fieldOf(h, field) {
  const n = norm(h);
  if (!n) return -1;
  const list = FIELDS[field];
  for (let i = 0; i < list.length; i++) {
    if (n === list[i] || n.startsWith(list[i] + ' ')) return i;
  }
  return -1;
}

// Map a header row to field → column index. Each column is used once; exact and earlier synonyms win.
export function mapColumns(header, fields = Object.keys(FIELDS)) {
  const cand = [];
  header.forEach((h, col) => fields.forEach((f) => { const r = fieldOf(h, f); if (r >= 0) cand.push({ f, col, r, exact: FIELDS[f].includes(norm(h)) }); }));
  cand.sort((a, b) => (b.exact - a.exact) || (a.r - b.r) || (a.col - b.col));
  const map = {}, used = new Set();
  // fields that are easily confused go last, so the specific ones claim their column first
  const order = ['upc', 'sku', 'variation', 'size', 'category', 'cost', 'net', 'tax', 'date', 'on_hand', 'sold', 'price', 'gross', 'name'];
  for (const f of order) {
    const c = cand.find((x) => x.f === f && !used.has(x.col));
    if (c) { map[f] = c.col; used.add(c.col); }
  }
  return map;
}

// The header is the row (in the first 20) whose cells match the most known column names.
export function findHeader(rows) {
  let best = -1, score = 0;
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const m = mapColumns(rows[i]);
    const s = Object.keys(m).length + (m.name != null ? 2 : 0);
    if (s > score) { score = s; best = i; }
  }
  return score >= 3 ? best : -1;
}

export function detectPos(header) {
  const h = header.map(norm).join('|');
  if (/clover id/.test(h)) return 'Clover';
  if (/\btoken\b/.test(h) && /variation name/.test(h)) return 'Square';
  if (/gross sales/.test(h) && /\bitem\b/.test(h) && /price point name|variation/.test(h)) return 'Square';
  if (/modisoft|qty sold/.test(h) && /department/.test(h)) return 'Modisoft';
  if (/^upc\|name\|/.test(h)) return 'NRS';
  if (/item lookup code/.test(h)) return 'Lightspeed/RMS';
  return null;
}

// ---------- values ----------

export function num(v) {
  if (v == null) return null;
  let s = String(v).trim();
  if (!s || s === '-' || /^n\/?a$/i.test(s)) return null;
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s.replace(/[$\s]/g, ''));
  s = s.replace(/[^\d.,]/g, '');
  if (/,\d{1,2}$/.test(s) && !/\./.test(s)) s = s.replace(/,/g, '.'); // 12,50 → 12.50
  s = s.replace(/,/g, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

// Barcodes: digits only; Excel turns long numbers into 1.2345E+11, which we expand.
export function cleanUpc(v) {
  let s = String(v ?? '').trim();
  if (/^\d+(\.\d+)?e\+\d+$/i.test(s)) s = BigInt(Math.round(Number(s))).toString();
  s = s.replace(/\.0+$/, '').replace(/[\s-]/g, '');
  return /^\d{4,14}$/.test(s) ? s : '';
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export function toYmd(v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/) || s.match(/(?:^|[^\d])(\d{1,2})\/(\d{1,2})\/(\d{4})(?!\d)/); // US month/day/year
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; }
  m = s.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})/);
  if (m && MONTHS[m[1].toLowerCase()]) return `${m[3]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  if (/^\d{5}(\.\d+)?$/.test(s)) { // Excel serial day
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  return null;
}

// "Sales 2026-11-01 to 2026-11-30.csv" → the range; one date → that day.
export function periodFromName(name) {
  const ds = [...String(name || '').matchAll(/(\d{4}-\d{2}-\d{2})|(\d{1,2}[.-]\d{1,2}[.-]\d{2,4})/g)].map((m) => toYmd((m[1] || m[2]).replace(/\./g, '-'))).filter(Boolean);
  if (!ds.length) return null;
  ds.sort();
  return { from: ds[0], to: ds[ds.length - 1] };
}

const TOTAL_ROW = /^(grand )?total|^subtotal|^sum\b|^all items|^report total/i;

// ---------- the two readers ----------

const ITEM_FIELDS = ['upc', 'sku', 'name', 'variation', 'size', 'category', 'price', 'cost', 'on_hand'];
const SALES_FIELDS = ['upc', 'sku', 'name', 'variation', 'category', 'sold', 'gross', 'net', 'tax', 'date'];

function cell(r, i) { return i == null ? '' : String(r[i] ?? '').trim(); }

// Item list: one row per item with barcode, name, size, category, price, cost and on-hand count when given.
// NRS back-office pricebook export: price and cost in cents ("cents", "cost_cents", per "qty" / "cost_qty" units),
// the department, and a scrambled UPC (NRS hides barcodes in this download), kept as a reference for re-imports.
function readNrsPricebook(rows, h) {
  const header = rows[h].map(norm);
  const col = (n) => header.indexOf(n);
  const c = { upc: col('upc'), dept: col('department'), qty: col('qty'), cents: col('cents'), name: col('name'), size: col('size'), cq: col('cost qty'), cc: col('cost cents') };
  const items = [];
  for (const r of rows.slice(h + 1)) {
    const name = cell(r, c.name);
    if (!name) continue;
    const per = (n) => (n > 0 ? n : 1);
    const cents = num(cell(r, c.cents)), costCents = num(cell(r, c.cc));
    const rawUpc = cell(r, c.upc).replace(/"/g, '').trim();
    const upc = cleanUpc(rawUpc);
    items.push({
      upc, ref: upc ? null : rawUpc ? 'nrs:' + rawUpc.split('|')[0].slice(0, 64) : null, sku: null, name,
      size: cell(r, c.size) || null,
      category: cell(r, c.dept) || null,
      price: cents > 0 ? +(cents / 100 / per(num(cell(r, c.qty)))).toFixed(2) : null,
      cost: costCents > 0 ? +(costCents / 100 / per(num(cell(r, c.cq)))).toFixed(2) : null,
      cost_known: true, // this list is the store's own price book: no cost here means no cost
      on_hand: null,
    });
  }
  return { items, pos: 'NRS', columns: { upc: 'Upc (scrambled by NRS)', name: 'Name', size: 'size', category: 'Department', price: 'cents', cost: 'cost_cents' } };
}

export function readItems(rows) {
  const nrs = rows.slice(0, 5).findIndex((r) => { const h = r.map(norm); return h.includes('cents') && h.includes('cost cents') && h.includes('name'); });
  if (nrs >= 0) return readNrsPricebook(rows, nrs);
  const h = findHeader(rows);
  if (h < 0) throw new Error('I couldn’t find the column names (like Name, UPC, Price) in this file.');
  const header = rows[h], map = mapColumns(header, ITEM_FIELDS);
  if (map.name == null) throw new Error('This file has no item name column.');
  if (map.price == null && map.cost == null && map.on_hand == null && map.upc == null) throw new Error('This file has names but no price, cost, barcode or quantity.');
  const items = [];
  for (const r of rows.slice(h + 1)) {
    let name = cell(r, map.name);
    if (!name || TOTAL_ROW.test(name)) continue;
    const vari = cell(r, map.variation);
    if (vari && !/^regular$/i.test(vari) && !name.toLowerCase().includes(vari.toLowerCase())) name = `${name} ${vari}`;
    const upc = cleanUpc(cell(r, map.upc)) || cleanUpc(cell(r, map.sku));
    items.push({
      upc, sku: cell(r, map.sku) || null, name,
      size: cell(r, map.size) || null,
      category: cell(r, map.category).split(/[,;]/)[0].trim() || null,
      price: num(cell(r, map.price)),
      cost: num(cell(r, map.cost)),
      on_hand: map.on_hand != null ? num(cell(r, map.on_hand)) : null,
    });
  }
  return { items, pos: detectPos(header), columns: Object.fromEntries(Object.entries(map).map(([f, i]) => [f, header[i]])) };
}

// Sales report: rows of item, qty sold and money. Amounts are kept BEFORE tax: net sales when the report has it,
// otherwise gross minus tax when both are there, otherwise the gross column as it is.
export function readSales(rows, { name = '', date = null } = {}) {
  const h = findHeader(rows);
  if (h < 0) throw new Error('I couldn’t find the column names (like Item, Qty Sold, Sales) in this file.');
  const header = rows[h], map = mapColumns(header, SALES_FIELDS);
  if (map.name == null && map.upc == null) throw new Error('This sales report has no item name or barcode column.');
  if (map.sold == null) throw new Error('This sales report has no quantity sold column.');
  if (map.net == null && map.gross == null) throw new Error('This sales report has no sales amount column.');
  // the report's day or period: a date column, the file name, or a date written above the header
  const above = rows.slice(0, h).flat().map(toYmd).filter(Boolean).sort();
  const period = periodFromName(name) || (above.length ? { from: above[0], to: above[above.length - 1] } : null);
  const fallback = date || period?.to || null;
  const sales = [];
  for (const r of rows.slice(h + 1)) {
    let nm = cell(r, map.name);
    if (TOTAL_ROW.test(nm) || TOTAL_ROW.test(cell(r, 0))) continue;
    const vari = cell(r, map.variation);
    if (vari && !/^regular$/i.test(vari) && !nm.toLowerCase().includes(vari.toLowerCase())) nm = `${nm} ${vari}`;
    const upc = cleanUpc(cell(r, map.upc)) || cleanUpc(cell(r, map.sku));
    if (!nm && !upc) continue;
    const qty = num(cell(r, map.sold));
    if (qty == null) continue;
    let amount;
    if (map.net != null) amount = num(cell(r, map.net));
    else {
      amount = num(cell(r, map.gross));
      const tax = map.tax != null ? num(cell(r, map.tax)) : null;
      if (amount != null && tax != null && tax > 0 && tax < amount) amount -= tax;
    }
    const d = map.date != null ? toYmd(cell(r, map.date)) : null;
    sales.push({ date: d || fallback, upc, name: nm, qty, amount: amount ?? 0, category: cell(r, map.category) || null });
  }
  const dates = [...new Set(sales.map((s) => s.date).filter(Boolean))].sort();
  return {
    sales, pos: detectPos(header),
    period: dates.length ? { from: period && map.date == null ? period.from : dates[0], to: dates[dates.length - 1] } : period,
    missing_date: sales.some((s) => !s.date),
    columns: Object.fromEntries(Object.entries(map).map(([f, i]) => [f, header[i]])),
  };
}

// Item list or sales report? Decided by the columns when the owner didn't say.
export function looksLike(rows) {
  if (rows.slice(0, 5).some((r) => { const h = r.map(norm); return h.includes('cents') && h.includes('cost cents'); })) return 'items';
  const h = findHeader(rows);
  if (h < 0) return null;
  const m = mapColumns(rows[h]);
  const hn = rows[h].map(norm);
  const soldWord = hn.some((x) => /\bsold\b|gross sales|net sales|sales amount|total sales/.test(x));
  if (soldWord && (m.gross != null || m.net != null)) return 'sales';
  if (m.on_hand != null || (m.price != null && m.gross == null && m.net == null)) return 'items';
  if (m.sold != null && (m.gross != null || m.net != null)) return 'sales';
  return null;
}
