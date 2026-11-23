// Shelf labels as a printable A4 PDF (no libraries): 2.375" x 1.25" tags with cut marks,
// 12 per page, for a metal gondola price channel. Same look as the first Seagram's sheet:
// store + date line, product name, big price, price per oz, green size badge, UPC barcode.
// Owner asks on Telegram ("🏷 Labels" → type a brand) and gets the PDF back.

const WIDTHS = {
  'Helvetica': [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500],
  'Helvetica-Bold': [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,761,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556]
};
const PT = 72;                       // points per inch
const MM = PT / 25.4;
const PAGE_W = 595.28, PAGE_H = 841.89;  // A4
const LW = 2.375 * PT, LH = 1.25 * PT;    // label size
const COLS = 2, ROWS = 6, PER_PAGE = COLS * ROWS;
const GREEN = '0 0.53 0.33';

// ---------- text helpers ----------
const ascii = (s) => String(s ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
  .normalize('NFKD').replace(/[̀-ͯ]/g, '');
export function textWidth(s, font, size) {
  const w = WIDTHS[font]; let t = 0;
  for (const ch of ascii(s)) { const c = ch.charCodeAt(0); t += (c >= 32 && c < 256 ? w[c - 32] : 556); }
  return t * size / 1000;
}
const pdfStr = (s) => '(' + ascii(s).replace(/[\\()]/g, (m) => '\\' + m).replace(/[^\x20-\x7e]/g, (c) => {
  const code = c.charCodeAt(0); return code < 256 ? '\\' + code.toString(8).padStart(3, '0') : '?';
}) + ')';
function fitSize(s, font, size, maxW, min = 5) {
  while (size > min && textWidth(s, font, size) > maxW) size -= 0.25;
  return size;
}

// ---------- UPC-A ----------
export function upc12(u) {
  u = String(u || '').replace(/\D/g, '');
  if (u.length === 11) {           // stored without the check digit? (or without the leading 0)
    const withZero = '0' + u;
    if (checkDigit(withZero.slice(0, 11)) === +withZero[11]) return withZero;
    return u + checkDigit(u);
  }
  if (u.length !== 12) return null;
  return checkDigit(u.slice(0, 11)) === +u[11] ? u : null;
}
function checkDigit(d11) {
  const d = [...d11].map(Number);
  return (10 - ((d[0] + d[2] + d[4] + d[6] + d[8] + d[10]) * 3 + d[1] + d[3] + d[5] + d[7] + d[9]) % 10) % 10;
}
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
export function upcModules(u12) {
  const R = L.map((p) => [...p].map((b) => (b === '1' ? '0' : '1')).join(''));
  return '101' + [...u12.slice(0, 6)].map((d) => L[d]).join('') + '01010' + [...u12.slice(6)].map((d) => R[d]).join('') + '101';
}

// ---------- size / unit price ----------
export function parseSize(p) {
  const s = `${p.size || ''} ${p.name || ''}`.toLowerCase();
  let m = s.match(/(\d+(?:\.\d+)?)\s*(ml|l|lt|liter|litre|oz|fl\.?\s*oz)\b/);
  if (m) {
    const n = parseFloat(m[1]), u = m[2].replace(/\s|\./g, '');
    if (u === 'ml') return { num: String(n), unit: 'ML', oz: n / 29.5735 };
    if (/^(l|lt|liter|litre)$/.test(u)) return { num: String(n), unit: 'L', oz: n * 1000 / 29.5735 };
    return { num: String(n), unit: 'OZ', oz: n };
  }
  m = s.match(/(\d+)\s*(pk|pack|ct|count)\b/);
  if (m) return { num: m[1], unit: m[2].startsWith('p') ? 'PK' : 'CT', oz: null };
  return null;
}
function cleanName(p) {
  let n = ascii(p.clean_name || p.name || '')
    .replace(/\b\d+(?:\.\d+)?\s*(ml|m|l|lt|liter|oz|fl\.?\s*oz|pk|pack|ct)\b/gi, '')   // sizes
    .replace(/\b(pint|pet|bt|btl|12b|sb)\b/gi, '')                                     // POS shorthand
    .replace(/\b(50|100|200|375|750|1000|1750)\s*$/g, '')                              // size left at the end
    .replace(/\bREPASADO\b/gi, 'REPOSADO').replace(/\bTEQ\b/gi, 'TEQUILA').replace(/\bSLVR\b/gi, 'SILVER')
    .replace(/\bGROOSE\b/gi, 'GOOSE').replace(/\bGRAY GOOSE\b/gi, 'GREY GOOSE').replace(/\bHANDMAE\b/gi, 'HANDMADE').replace(/\bTANGIRINE\b/gi, 'TANGERINE')
    .replace(/\s+\d\s*$/, '')                                                         // stray digit at the end
    .replace(/[:;,]+\s*$/, '').replace(/\s{2,}/g, ' ').trim();
  return n.toUpperCase();
}

// ---------- PDF drawing ----------

// ---------- fruit flavours: badge colour + a small fruit icon (regular stays green) ----------
export const FLAVORS = [
  { key: 'pineapple', re: /PINE\s?APPLE/i, badge: '0.98 0.79 0.08', text: '0 0 0' },
  { key: 'passion', re: /PASSION/i, badge: '0.45 0.2 0.62', text: '1 1 1' },
  { key: 'raspberry', re: /RASP/i, badge: '0.84 0.1 0.35', text: '1 1 1' },
  { key: 'tangerine', re: /TANGER|TANGIR/i, badge: '0.96 0.49 0.04', text: '1 1 1' },
  { key: 'peach', re: /PEACH/i, badge: '0.98 0.56 0.36', text: '1 1 1' },
];
export const flavorOf = (name = '') => FLAVORS.find((f) => f.re.test(name)) || null;
const circ = (cx, cy, r) => { const k = 0.5523 * r, f = (n) => n.toFixed(2);
  return `${f(cx + r)} ${f(cy)} m ${f(cx + r)} ${f(cy + k)} ${f(cx + k)} ${f(cy + r)} ${f(cx)} ${f(cy + r)} c ${f(cx - k)} ${f(cy + r)} ${f(cx - r)} ${f(cy + k)} ${f(cx - r)} ${f(cy)} c `
    + `${f(cx - r)} ${f(cy - k)} ${f(cx - k)} ${f(cy - r)} ${f(cx)} ${f(cy - r)} c ${f(cx + k)} ${f(cy - r)} ${f(cx + r)} ${f(cy - k)} ${f(cx + r)} ${f(cy)} c`; };
const leaf = (x, y, w, h) => { const f = (n) => n.toFixed(2);   // small almond leaf leaning right
  return `0.2 0.62 0.25 rg ${f(x)} ${f(y)} m ${f(x + w * 0.2)} ${f(y + h)} ${f(x + w)} ${f(y + h)} ${f(x + w)} ${f(y + h)} c ${f(x + w * 0.8)} ${f(y + h * 0.2)} ${f(x + w * 0.3)} ${f(y)} ${f(x)} ${f(y)} c f`; };
// draws a fruit about `s` points tall with its bottom-left at (x, y)
export function fruitIcon(ops, key, x, y, s) {
  const r = s * 0.36, cx = x + s * 0.42, cy = y + r;
  if (key === 'peach') {
    ops.push(`0.98 0.56 0.36 rg ${circ(cx, cy, r)} f`);
    ops.push(`0.9 0.35 0.25 RG 0.4 w ${cx.toFixed(2)} ${(cy + r * 0.9).toFixed(2)} m ${(cx - r * 0.25).toFixed(2)} ${cy.toFixed(2)} ${cx.toFixed(2)} ${(cy - r * 0.6).toFixed(2)} ${cx.toFixed(2)} ${(cy - r * 0.6).toFixed(2)} c S`);
    ops.push(leaf(cx, cy + r * 0.85, s * 0.42, s * 0.24));
  } else if (key === 'tangerine') {
    ops.push(`0.96 0.49 0.04 rg ${circ(cx, cy, r)} f`);
    ops.push(`1 0.75 0.4 rg ${circ(cx - r * 0.35, cy + r * 0.3, r * 0.22)} f`);
    ops.push(leaf(cx, cy + r * 0.9, s * 0.4, s * 0.22));
  } else if (key === 'passion') {
    ops.push(`0.45 0.2 0.62 rg ${circ(cx, cy, r)} f`);
    ops.push(`0.72 0.55 0.85 rg ${circ(cx - r * 0.35, cy + r * 0.35, r * 0.22)} f`);
    ops.push(`0.3 0.5 0.2 RG 0.6 w ${cx.toFixed(2)} ${(cy + r).toFixed(2)} m ${(cx + r * 0.3).toFixed(2)} ${(cy + r * 1.45).toFixed(2)} l S`);
  } else if (key === 'raspberry') {
    const rr = r * 0.42;
    for (const [dx, dy] of [[-0.55, 0.5], [0, 0.55], [0.55, 0.5], [-0.3, 0], [0.3, 0], [0, -0.5]])
      ops.push(`0.84 0.1 0.35 rg ${circ(cx + dx * r, cy + dy * r, rr)} f`);
    ops.push(leaf(cx - s * 0.05, cy + r * 1.0, s * 0.36, s * 0.2));
  } else if (key === 'pineapple') {
    const w = r * 0.8, h = r * 1.05, by = y, bx = cx;   // oval body
    const k = 0.5523, f = (n) => n.toFixed(2);
    ops.push(`0.98 0.79 0.08 rg ${f(bx + w)} ${f(by + h)} m ${f(bx + w)} ${f(by + h + h * k)} ${f(bx + w * k)} ${f(by + 2 * h)} ${f(bx)} ${f(by + 2 * h)} c `
      + `${f(bx - w * k)} ${f(by + 2 * h)} ${f(bx - w)} ${f(by + h + h * k)} ${f(bx - w)} ${f(by + h)} c ${f(bx - w)} ${f(by + h - h * k)} ${f(bx - w * k)} ${f(by)} ${f(bx)} ${f(by)} c `
      + `${f(bx + w * k)} ${f(by)} ${f(bx + w)} ${f(by + h - h * k)} ${f(bx + w)} ${f(by + h)} c f`);
    ops.push(`0.75 0.5 0.0 RG 0.3 w ${f(bx - w * 0.6)} ${f(by + h * 0.5)} m ${f(bx + w * 0.6)} ${f(by + h * 1.5)} l ${f(bx + w * 0.6)} ${f(by + h * 0.5)} m ${f(bx - w * 0.6)} ${f(by + h * 1.5)} l S`);
    const ty = by + 2 * h;   // crown
    ops.push(`0.2 0.62 0.25 rg ${f(bx - w * 0.7)} ${f(ty - 0.3)} m ${f(bx - w * 0.2)} ${f(ty + s * 0.3)} l ${f(bx)} ${f(ty - 0.3)} l f `
      + `${f(bx - w * 0.15)} ${f(ty - 0.3)} m ${f(bx)} ${f(ty + s * 0.38)} l ${f(bx + w * 0.3)} ${f(ty - 0.3)} l f `
      + `${f(bx + w * 0.1)} ${f(ty - 0.3)} m ${f(bx + w * 0.55)} ${f(ty + s * 0.28)} l ${f(bx + w * 0.75)} ${f(ty - 0.3)} l f`);
  }
}

function drawLabel(ops, x, y, it, store, date) {
  const fl = flavorOf(it.name);
  const pad = 2.2 * MM;
  const t = (s, font, size, tx, ty, color = '0 0 0') => ops.push(`BT ${color} rg /${font === 'Helvetica' ? 'F1' : 'F2'} ${size.toFixed(2)} Tf ${tx.toFixed(2)} ${ty.toFixed(2)} Td ${pdfStr(s)} Tj ET`);
  const tr = (s, font, size, rx, ty, color) => t(s, font, size, rx - textWidth(s, font, size), ty, color);
  const tc = (s, font, size, cx, ty, color) => t(s, font, size, cx - textWidth(s, font, size) / 2, ty, color);
  // border
  ops.push(`0.75 0.75 0.75 RG 0.4 w ${x.toFixed(2)} ${y.toFixed(2)} ${LW.toFixed(2)} ${LH.toFixed(2)} re S`);
  // top line
  const top = [it.code, it.cat, date].filter(Boolean).join('   ');
  t(top, 'Helvetica', 5, x + pad, y + LH - 3.2 * MM, '0.25 0.25 0.25');
  tr(store, 'Helvetica', 5, x + LW - pad, y + LH - 3.2 * MM, '0.25 0.25 0.25');
  // name
  const iconW = fl ? 4.2 * MM : 0;
  const ns = fitSize(it.name, 'Helvetica-Bold', 8.5, LW - 2 * pad - iconW);
  t(it.name, 'Helvetica-Bold', ns, x + pad, y + LH - 7.0 * MM);
  if (fl) fruitIcon(ops, fl.key, x + pad + textWidth(it.name, 'Helvetica-Bold', ns) + 1.2 * MM, y + LH - 7.3 * MM, 3.6 * MM);
  // price
  const price = Number(it.price).toFixed(2);
  const py = y + 11.6 * MM;
  const badgeW = it.size ? 11 * MM : 0;
  const ps = fitSize(price, 'Helvetica-Bold', 30, LW - 2 * pad - badgeW - 14 * MM, 18);
  t(price, 'Helvetica-Bold', ps, x + pad, py);
  const pw = textWidth(price, 'Helvetica-Bold', ps);
  if (it.size?.oz) {
    const c = (it.price / it.size.oz) * 100;
    const per = c >= 100 ? '$' + (c / 100).toFixed(2) : c.toFixed(1) + '¢';
    t(per, 'Helvetica-Bold', 9, x + pad + pw + 1.5 * MM, py + 5.2 * MM);
    t('PER OZ', 'Helvetica', 5.5, x + pad + pw + 1.5 * MM, py + 2.6 * MM);
  }
  // size badge (rounded green box)
  if (it.size) {
    const bw = 11 * MM, bh = 8.5 * MM, bx = x + LW - pad - bw, by = py, r = 1.2 * MM, k = 0.5523 * r;
    ops.push(`${fl ? fl.badge : GREEN} rg ${(bx + r).toFixed(2)} ${by.toFixed(2)} m ${(bx + bw - r).toFixed(2)} ${by.toFixed(2)} l `
      + `${(bx + bw - r + k).toFixed(2)} ${by.toFixed(2)} ${(bx + bw).toFixed(2)} ${(by + r - k).toFixed(2)} ${(bx + bw).toFixed(2)} ${(by + r).toFixed(2)} c `
      + `${(bx + bw).toFixed(2)} ${(by + bh - r).toFixed(2)} l ${(bx + bw).toFixed(2)} ${(by + bh - r + k).toFixed(2)} ${(bx + bw - r + k).toFixed(2)} ${(by + bh).toFixed(2)} ${(bx + bw - r).toFixed(2)} ${(by + bh).toFixed(2)} c `
      + `${(bx + r).toFixed(2)} ${(by + bh).toFixed(2)} l ${(bx + r - k).toFixed(2)} ${(by + bh).toFixed(2)} ${bx.toFixed(2)} ${(by + bh - r + k).toFixed(2)} ${bx.toFixed(2)} ${(by + bh - r).toFixed(2)} c `
      + `${bx.toFixed(2)} ${(by + r).toFixed(2)} l ${bx.toFixed(2)} ${(by + r - k).toFixed(2)} ${(bx + r - k).toFixed(2)} ${by.toFixed(2)} ${(bx + r).toFixed(2)} ${by.toFixed(2)} c f`);
    const nsz = fitSize(it.size.num, 'Helvetica-Bold', 10, bw - 1.5 * MM, 6);
    const bt = fl ? fl.text : '1 1 1';
    tc(it.size.num, 'Helvetica-Bold', nsz, bx + bw / 2, by + 3.8 * MM, bt);
    tc(it.size.unit, 'Helvetica-Bold', 6, bx + bw / 2, by + 1.3 * MM, bt);
  }
  // UPC text + size
  const u = it.upc;
  t(u ? `${u[0]} ${u.slice(1, 6)}-${u.slice(6, 11)} ${u[11]}` : 'UPC: add after first scan', 'Helvetica', 6, x + pad, y + 6.3 * MM);
  if (it.size) tr(`${it.size.num} ${it.size.unit}`, 'Helvetica', 6, x + LW - pad, y + 6.3 * MM);
  // barcode
  if (u) {
    const mods = upcModules(u), mw = 0.62, bh = 4.2 * MM, bx = x + pad, by = y + 1.4 * MM;
    const bars = [];
    for (let i = 0; i < mods.length; ) {
      if (mods[i] === '1') { let j = i; while (mods[j] === '1') j++; bars.push(`${(bx + i * mw).toFixed(3)} ${by.toFixed(2)} ${((j - i) * mw).toFixed(3)} ${bh.toFixed(2)} re`); i = j; }
      else i++;
    }
    ops.push('0 0 0 rg ' + bars.join(' ') + ' f');
  }
}

// ---------- new looks ----------
// Category colours (r g b, 0..1) so each aisle has its own colour.
const CAT_COLORS = [
  [/vodka/i, [0.07, 0.38, 0.78]], [/tequila|mezcal/i, [0.0, 0.52, 0.42]], [/whisk|bourbon|scotch|rye/i, [0.72, 0.42, 0.06]],
  [/rum/i, [0.62, 0.18, 0.12]], [/gin/i, [0.0, 0.5, 0.6]], [/cognac|brandy/i, [0.48, 0.1, 0.22]],
  [/wine|champ|moscato/i, [0.5, 0.1, 0.35]], [/beer|seltzer/i, [0.85, 0.55, 0.0]],
];
export function catColor(cat = '', name = '') {
  for (const [re, c] of CAT_COLORS) if (re.test(cat) || re.test(name)) return c;
  return [0.15, 0.15, 0.2];
}
const rgb = (c) => c.map((v) => v.toFixed(3)).join(' ');
const shade = (c, k) => c.map((v) => Math.max(0, Math.min(1, v * k)));
function wrap2(s, font, size, maxW, min = 5.5) {
  // up to two lines; shrink until it fits
  for (let sz = size; sz >= min; sz -= 0.25) {
    if (textWidth(s, font, sz) <= maxW) return { lines: [s], size: sz };
    const words = s.split(' ');
    for (let i = words.length - 1; i > 0; i--) {
      const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
      if (textWidth(a, font, sz) <= maxW && textWidth(b, font, sz) <= maxW) return { lines: [a, b], size: sz };
    }
  }
  return { lines: [s], size: fitSize(s, font, min, maxW, 4) };
}
function makePen(ops) {
  const t = (s, font, size, tx, ty, color = '0 0 0') => ops.push(`BT ${color} rg /${font === 'Helvetica' ? 'F1' : 'F2'} ${size.toFixed(2)} Tf ${tx.toFixed(2)} ${ty.toFixed(2)} Td ${pdfStr(s)} Tj ET`);
  const tr = (s, font, size, rx, ty, color) => t(s, font, size, rx - textWidth(s, font, size), ty, color);
  const tc = (s, font, size, cx, ty, color) => t(s, font, size, cx - textWidth(s, font, size) / 2, ty, color);
  const box = (x, y, w, h, color) => ops.push(`${color} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  const rbox = (bx, by, bw, bh, r, color, stroke = false) => {
    const k = 0.5523 * r, f = (n) => n.toFixed(2);
    ops.push(`${color} ${stroke ? 'RG 0.9 w' : 'rg'} ${f(bx + r)} ${f(by)} m ${f(bx + bw - r)} ${f(by)} l ${f(bx + bw - r + k)} ${f(by)} ${f(bx + bw)} ${f(by + r - k)} ${f(bx + bw)} ${f(by + r)} c `
      + `${f(bx + bw)} ${f(by + bh - r)} l ${f(bx + bw)} ${f(by + bh - r + k)} ${f(bx + bw - r + k)} ${f(by + bh)} ${f(bx + bw - r)} ${f(by + bh)} c `
      + `${f(bx + r)} ${f(by + bh)} l ${f(bx + r - k)} ${f(by + bh)} ${f(bx)} ${f(by + bh - r + k)} ${f(bx)} ${f(by + bh - r)} c `
      + `${f(bx)} ${f(by + r)} l ${f(bx)} ${f(by + r - k)} ${f(bx + r - k)} ${f(by)} ${f(bx + r)} ${f(by)} c ${stroke ? 'S' : 'f'}`);
  };
  // big price with small raised cents: 23⁹⁹
  const price = (p, x, y, size, color = '0 0 0', font = 'Helvetica-Bold') => {
    const [d, c] = Number(p).toFixed(2).split('.');
    const ds = d;
    t('$', font, size * 0.38, x, y + size * 0.44, color);
    const sx = x + textWidth('$', font, size * 0.38) + 0.6;
    t(ds, font, size, sx, y, color);
    const cx = sx + textWidth(ds, font, size) + 0.8;
    t(c, font, size * 0.45, cx, y + size * 0.36, color);
    return cx + textWidth(c, font, size * 0.45) - x;
  };
  const priceWidth = (p, size, font = 'Helvetica-Bold') => {
    const [d, c] = Number(p).toFixed(2).split('.');
    return textWidth('$', font, size * 0.38) + 0.6 + textWidth(d, font, size) + 0.8 + textWidth(c, font, size * 0.45);
  };
  const barcode = (u, bx, by, bh, mw = 0.62, color = '0 0 0') => {
    const mods = upcModules(u), bars = [];
    for (let i = 0; i < mods.length;) {
      if (mods[i] === '1') { let j = i; while (mods[j] === '1') j++; bars.push(`${(bx + i * mw).toFixed(3)} ${by.toFixed(2)} ${((j - i) * mw).toFixed(3)} ${bh.toFixed(2)} re`); i = j; } else i++;
    }
    ops.push(`${color} rg ` + bars.join(' ') + ' f');
    return mods.length * mw;
  };
  const perOz = (it) => {
    if (!it.size?.oz) return '';
    const c = (it.price / it.size.oz) * 100;
    return (c >= 100 ? '$' + (c / 100).toFixed(2) : c.toFixed(1) + '¢') + ' / oz';
  };
  const upcText = (u) => `${u[0]} ${u.slice(1, 6)} ${u.slice(6, 11)} ${u[11]}`;
  return { t, tr, tc, box, rbox, price, priceWidth, barcode, perOz, upcText };
}

// A "Price Block": coloured panel on the left with a huge white price, details on the right
function drawBlock(ops, x, y, it, store, date) {
  const P = makePen(ops), col = catColor(it.cat, it.name), pad = 2 * MM;
  const pw = 0.46 * LW;
  P.box(x, y, pw, LH, rgb(shade(col, 0.8)));
  // price
  let ps = 30; while (ps > 16 && P.priceWidth(it.price, ps) > pw - 2 * pad) ps -= 0.5;
  P.price(it.price, x + (pw - P.priceWidth(it.price, ps)) / 2, y + LH / 2 - ps * 0.28, ps, '1 1 1');
  P.tc('CASH PRICE', 'Helvetica-Bold', 5, x + pw / 2, y + LH - 4.2 * MM, '1 1 1');
  const po = P.perOz(it); if (po) P.tc(po, 'Helvetica', 5.5, x + pw / 2, y + 3 * MM, '1 1 1');
  // right side
  const rx = x + pw + pad, rw = LW - pw - 2 * pad;
  P.tr(store, 'Helvetica-Bold', 4.6, x + LW - pad, y + LH - 3.4 * MM, rgb(col));
  const nm = wrap2(it.name, 'Helvetica-Bold', 8.5, rw);
  nm.lines.forEach((ln, i) => P.t(ln, 'Helvetica-Bold', nm.size, rx, y + LH - 7.4 * MM - i * (nm.size + 1.2)));
  if (it.size) {
    const label = `${it.size.num} ${it.size.unit}`, w = textWidth(label, 'Helvetica-Bold', 7) + 4 * MM;
    const sy = y + LH - 7.4 * MM - nm.lines.length * (nm.size + 1.2) - 6.2 * MM;
    P.rbox(rx, sy, w, 4.6 * MM, 2.3 * MM, rgb(col));
    P.t(label, 'Helvetica-Bold', 7, rx + 2 * MM, sy + 1.35 * MM, '1 1 1');
  }
  if (it.upc) { const mw = Math.min(0.62, rw / 95); P.barcode(it.upc, rx, y + 4.4 * MM, 4.6 * MM, mw); P.t(P.upcText(it.upc), 'Helvetica', 4.6, rx, y + 2 * MM, '0.3 0.3 0.3'); }
  P.tr(date, 'Helvetica', 4.4, x + LW - pad, y + 2 * MM, '0.45 0.45 0.45');
  ops.push(`0.7 0.7 0.7 RG 0.4 w ${x.toFixed(2)} ${y.toFixed(2)} ${LW.toFixed(2)} ${LH.toFixed(2)} re S`);
}

// B "Colour Band": coloured top band with the name, big price below, size in a bold circle
function drawBand(ops, x, y, it, store, date) {
  const P = makePen(ops), col = catColor(it.cat, it.name), pad = 2.2 * MM, bh = 8.6 * MM;
  P.box(x, y + LH - bh, LW, bh, rgb(col));
  const nm = wrap2(it.name, 'Helvetica-Bold', 8.5, LW - 2 * pad, 5.5);
  if (nm.lines.length === 1) P.t(nm.lines[0], 'Helvetica-Bold', nm.size, x + pad, y + LH - bh + (bh - nm.size) / 2 + 1, '1 1 1');
  else nm.lines.forEach((ln, i) => P.t(ln, 'Helvetica-Bold', nm.size, x + pad, y + LH - 1.2 * MM - nm.size - i * (nm.size + 0.6), '1 1 1'));
  // size circle
  const r = 6.4 * MM, cx = x + LW - pad - r, cy = y + LH - bh - 1.2 * MM - r;
  if (it.size) {
    P.rbox(cx - r, cy - r, 2 * r, 2 * r, r, rgb(col), true);
    P.tc(it.size.num, 'Helvetica-Bold', it.size.num.length > 3 ? 9 : 11, cx, cy - 0.4 * MM, rgb(col));
    P.tc(it.size.unit, 'Helvetica-Bold', 5.5, cx, cy - 3.6 * MM, rgb(col));
  }
  let ps = 31; const maxPw = LW - 2 * pad - (it.size ? 2 * r + 2 * MM : 0);
  while (ps > 16 && P.priceWidth(it.price, ps) > maxPw) ps -= 0.5;
  P.price(it.price, x + pad, y + 10.6 * MM, ps);
  const po = P.perOz(it); if (po) P.t(po, 'Helvetica', 5.5, x + pad, y + 7.6 * MM, '0.35 0.35 0.35');
  // bottom row
  ops.push(`${rgb(col)} RG 0.5 w ${(x + pad).toFixed(2)} ${(y + 6.6 * MM).toFixed(2)} m ${(x + LW - pad).toFixed(2)} ${(y + 6.6 * MM).toFixed(2)} l S`);
  if (it.upc) { P.barcode(it.upc, x + pad, y + 1.3 * MM, 4.6 * MM); P.t(P.upcText(it.upc), 'Helvetica', 4.6, x + pad + 61, y + 2.2 * MM, '0.3 0.3 0.3'); }
  P.tr(store, 'Helvetica-Bold', 4.6, x + LW - pad, y + 4.4 * MM, rgb(col));
  P.tr(date, 'Helvetica', 4.4, x + LW - pad, y + 1.8 * MM, '0.45 0.45 0.45');
  ops.push(`0.7 0.7 0.7 RG 0.4 w ${x.toFixed(2)} ${y.toFixed(2)} ${LW.toFixed(2)} ${LH.toFixed(2)} re S`);
}

// C "Side Stripe": clean white tag with a thick coloured stripe that names the aisle (VODKA) sideways
function drawStripe(ops, x, y, it, store, date) {
  const P = makePen(ops), col = catColor(it.cat, it.name), sw = 6.2 * MM, pad = 2 * MM;
  P.box(x, y, sw, LH, rgb(col));
  const word = (it.cat || '').split(/[\/\s]/)[0] || 'SPIRITS';
  const ws = fitSize(word, 'Helvetica-Bold', 9, LH - 4 * MM, 5);
  const tw = textWidth(word, 'Helvetica-Bold', ws);
  ops.push(`BT 1 1 1 rg /F2 ${ws.toFixed(2)} Tf 0 1 -1 0 ${(x + sw / 2 + ws * 0.36).toFixed(2)} ${(y + (LH - tw) / 2).toFixed(2)} Tm ${pdfStr(word)} Tj ET`);
  const lx = x + sw + pad, rw = LW - sw - 2 * pad;
  P.t(store, 'Helvetica-Bold', 4.6, lx, y + LH - 3.4 * MM, rgb(col));
  P.tr(date, 'Helvetica', 4.4, x + LW - pad, y + LH - 3.4 * MM, '0.45 0.45 0.45');
  const nm = wrap2(it.name, 'Helvetica-Bold', 9, rw);
  nm.lines.forEach((ln, i) => P.t(ln, 'Helvetica-Bold', nm.size, lx, y + LH - 7.6 * MM - i * (nm.size + 1)));
  // price + size tag
  const py = y + 10.4 * MM;
  let ps = 30; const tagW = it.size ? 12 * MM : 0;
  while (ps > 16 && P.priceWidth(it.price, ps) > rw - tagW - 2 * MM) ps -= 0.5;
  P.price(it.price, lx, py, ps, rgb(shade(col, 0.55)));
  if (it.size) {
    const bx = x + LW - pad - tagW, by = py + 0.6 * MM;
    P.rbox(bx, by, tagW, 9 * MM, 1.5 * MM, rgb(col), true);
    P.tc(it.size.num, 'Helvetica-Bold', it.size.num.length > 3 ? 8.5 : 10.5, bx + tagW / 2, by + 4 * MM, rgb(col));
    P.tc(it.size.unit, 'Helvetica-Bold', 5.5, bx + tagW / 2, by + 1.4 * MM, rgb(col));
    const po = P.perOz(it); if (po) P.tc(po, 'Helvetica', 4.8, bx + tagW / 2, by - 2.6 * MM, '0.35 0.35 0.35');
  }
  if (it.upc) { P.barcode(it.upc, lx, y + 1.4 * MM, 4.4 * MM); P.t(P.upcText(it.upc), 'Helvetica', 4.6, lx + 61, y + 2.2 * MM, '0.3 0.3 0.3'); }
}

// D "Yellow Price": black & white tag, the price huge on a bright yellow block
const YELLOW = '1 0.84 0';
function drawYellow(ops, x, y, it, store, date) {
  const P = makePen(ops), pad = 2 * MM;
  // top line + name
  P.t(store, 'Helvetica-Bold', 4.8, x + pad, y + LH - 3.3 * MM);
  P.tr(`${it.cat ? it.cat.split(/[\/\s]/)[0] + '   ' : ''}${date}`, 'Helvetica', 4.6, x + LW - pad, y + LH - 3.3 * MM, '0.3 0.3 0.3');
  const nm = wrap2(it.name, 'Helvetica-Bold', 9, LW - 2 * pad, 6);
  const nameTop = y + LH - 7.2 * MM;
  nm.lines.forEach((ln, i) => P.t(ln, 'Helvetica-Bold', nm.size, x + pad, nameTop - i * (nm.size + 0.8)));
  // yellow price block (full width), size badge in black on the right
  const bh = 14.2 * MM, by = y + 6.6 * MM, bx = x + pad - 0.6 * MM, bw = LW - 2 * pad + 1.2 * MM;
  P.box(bx, by, bw, bh, YELLOW);
  const badgeW = it.size ? 11.5 * MM : 0;
  let ps = 38; const maxW = bw - badgeW - 4 * MM;
  while (ps > 18 && P.priceWidth(it.price, ps) > maxW) ps -= 0.5;
  P.price(it.price, bx + 1.6 * MM, by + (bh - ps * 0.72) / 2, ps);
  if (it.size) {
    const sx = bx + bw - badgeW - 1.4 * MM, sy = by + 2.4 * MM, sh = bh - 4.8 * MM;
    P.rbox(sx, sy, badgeW, sh, 1.4 * MM, '0 0 0');
    P.tc(it.size.num, 'Helvetica-Bold', it.size.num.length > 3 ? 8.5 : 10.5, sx + badgeW / 2, sy + sh / 2 - 0.2 * MM, '1 1 0.0');
    P.tc(it.size.unit, 'Helvetica-Bold', 5.5, sx + badgeW / 2, sy + 1.4 * MM, '1 1 1');
  }
  // bottom: barcode, UPC, price per oz
  if (it.upc) { P.barcode(it.upc, x + pad, y + 1.3 * MM, 4.4 * MM); P.t(P.upcText(it.upc), 'Helvetica', 4.6, x + pad + 61, y + 2.3 * MM, '0.25 0.25 0.25'); }
  const po = P.perOz(it); if (po) P.tr(po, 'Helvetica-Bold', 6, x + LW - pad, y + 2.3 * MM);
  ops.push(`0 0 0 RG 0.6 w ${x.toFixed(2)} ${y.toFixed(2)} ${LW.toFixed(2)} ${LH.toFixed(2)} re S`);
}
const STYLES = { classic: null, block: drawBlock, band: drawBand, stripe: drawStripe, yellow: drawYellow };

function cropMarks(ops, x, y) {
  const len = 3 * MM, g = 1 * MM, seg = [];
  for (const [cx, sx] of [[x, -1], [x + LW, 1]]) for (const [cy, sy] of [[y, -1], [y + LH, 1]]) {
    seg.push(`${(cx + sx * g).toFixed(2)} ${cy.toFixed(2)} m ${(cx + sx * (g + len)).toFixed(2)} ${cy.toFixed(2)} l`);
    seg.push(`${cx.toFixed(2)} ${(cy + sy * g).toFixed(2)} m ${cx.toFixed(2)} ${(cy + sy * (g + len)).toFixed(2)} l`);
  }
  ops.push('0 0 0 RG 0.3 w ' + seg.join(' ') + ' S');
}

// items: [{ name, price, size:{num,unit,oz}|null, upc:'012345678905'|null, code, cat }]
export function labelPdf(items, { store = 'DISCOUNT LIQUOR', date = '', title = 'Shelf labels', style = 'classic' } = {}) {
  const draw = STYLES[style] || drawLabel;
  const pages = [];
  for (let p = 0; p < Math.max(1, Math.ceil(items.length / PER_PAGE)); p++) {
    const ops = [];
    const gapX = 12 * MM, gapY = 9 * MM;
    const gx = (PAGE_W - (COLS * LW + (COLS - 1) * gapX)) / 2;
    const top = PAGE_H - 30 * MM;
    ops.push(`BT 0 0 0 rg /F2 11 Tf ${(20 * MM).toFixed(2)} ${(PAGE_H - 16 * MM).toFixed(2)} Td ${pdfStr(title + (pages.length || items.length > PER_PAGE ? `  (page ${p + 1})` : ''))} Tj ET`);
    ops.push(`BT 0 0 0 rg /F1 8 Tf ${(20 * MM).toFixed(2)} ${(PAGE_H - 21 * MM).toFixed(2)} Td ${pdfStr('Print at 100% / "Actual size", not "Fit to page". Each label is 2.375 x 1.25 in (60.3 x 31.8 mm). The ruler should measure 100 mm.')} Tj ET`);
    const ry = PAGE_H - 25 * MM, ticks = [`${(20 * MM).toFixed(2)} ${ry.toFixed(2)} m ${(120 * MM).toFixed(2)} ${ry.toFixed(2)} l`];
    for (let tk = 0; tk <= 100; tk += 10) ticks.push(`${((20 + tk) * MM).toFixed(2)} ${ry.toFixed(2)} m ${((20 + tk) * MM).toFixed(2)} ${(ry + 1.5 * MM).toFixed(2)} l`);
    ops.push('0 0 0 RG 0.5 w ' + ticks.join(' ') + ' S');
    items.slice(p * PER_PAGE, (p + 1) * PER_PAGE).forEach((it, i) => {
      const r = Math.floor(i / COLS), k = i % COLS;
      const x = gx + k * (LW + gapX), y = top - (r + 1) * LH - r * gapY;
      draw(ops, x, y, it, store, date); cropMarks(ops, x, y);
    });
    pages.push(ops.join('\n'));
  }
  // assemble the PDF
  const objs = [];
  const add = (s) => { objs.push(s); return objs.length; };
  const catalog = add(null), pagesObj = add(null);
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids = [];
  for (const content of pages) {
    const bytes = new TextEncoder().encode(content);
    const c = add(`<< /Length ${bytes.length} >>\nstream\n${content}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${c} 0 R >>`));
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);   // content is ASCII only, so string length == byte length
}

// ---------- finding the items ----------
// Products whose name matches every word typed (size like "375" narrows). Returns label-ready items.
// Register names use shorthand, so a typed word also matches its short forms
const SYNONYMS = {
  reposado: ['reposado', 'repo', 'rep', 'repasado'], tequila: ['tequila', 'teq'], silver: ['silver', 'slvr'],
  blanco: ['blanco', 'blnc'], vodka: ['vodka', 'vod', 'vdk'], whiskey: ['whiskey', 'whisky'],
  grey: ['grey', 'gray'], daniels: ['daniels', 'daniel'], titos: ['titos', 'tito'],
};
const SIZE_NUMS = new Set(['50', '100', '200', '375', '700', '750', '1', '1.5', '1.75', '3', '1000', '1750']);
export async function findLabelItems(db, query, limit = 36) {
  const q = ascii(query).toLowerCase().replace(/'/g, '').replace(/[^a-z0-9.\s]/g, ' ').trim();
  if (!q) return [];
  // a bare number is a size only if it looks like one (1800, 99, 1942 are brand names)
  const toks0 = q.split(/\s+/).filter(Boolean);
  const unitSize = (q.match(/\b(\d+(?:\.\d+)?)\s*(?:ml|l|oz)\b/) || [])[1];
  const sizeWord = unitSize || toks0.find((w) => SIZE_NUMS.has(w));
  const words = toks0.filter((w) => !/^\d+(\.\d+)?(ml|l|oz)$/.test(w) && w !== sizeWord && !['ml', 'l', 'oz', 'the', 'of', 'label', 'labels', 'for'].includes(w));
  if (!words.length) return [];
  const alts = words.map((w) => SYNONYMS[w] || (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? [w, w.slice(0, -1)] : [w]));
  const like = "lower(replace(name, '''', '')) LIKE ?";
  const where = alts.map((a) => '(' + a.map(() => like).join(' OR ') + ')').join(' AND ');
  let rows = (await db.prepare(`SELECT p.*, (SELECT upc FROM product_upcs u WHERE u.product_id = p.id LIMIT 1) AS upc,
      (SELECT MAX(sale_date) FROM sales s WHERE s.product_id = p.id) AS last_sold
    FROM products p WHERE ${where} AND active = 1 ORDER BY name LIMIT 300`).bind(...alts.flat().map((w) => `%${w}%`)).all()).results;
  // whole words only: "gin" must not match "ginger"; plurals and long prefixes are fine
  const tokens = (name) => ascii(name).toLowerCase().replace(/'/g, '').split(/[^a-z0-9.]+/);
  const hit = (w, toks) => toks.some((t) => t === w || t === w + 's' || (w.length >= 5 && t.startsWith(w)));
  rows = rows.filter((r) => { const toks = tokens(r.name); return alts.every((a) => a.some((w) => hit(w, toks))); });
  if (sizeWord) {
    const n = parseFloat(sizeWord);
    const sized = rows.filter((r) => { const s = parseSize(r); return s && parseFloat(s.num) === n; });
    if (sized.length) rows = sized;
  }
  const items = rows.map(toLabelItem);
  // biggest bottle first within each product, like a shelf left to right
  items.sort((a, b) => a.name.localeCompare(b.name) || (b.size?.oz || 0) - (a.size?.oz || 0));
  return items.slice(0, limit);
}

// A products row (with an optional upc column) -> a label item
export function toLabelItem(r) {
  return {
    id: r.id,
    name: cleanName(r),
    raw: r.name,
    price: r.price,
    priceSource: r.price_source,
    size: parseSize(r),
    upc: upc12(r.upc),
    code: String(r.id).padStart(4, '0'),
    cat: String(r.sub_category || r.category || '').toUpperCase(),
    lastSold: r.last_sold || null,
  };
}

export function labelDate(today) {           // 2026-11-20 -> 11/20/26
  const [y, m, d] = String(today).split('-');
  return `${m}/${d}/${String(y).slice(2)}`;
}
