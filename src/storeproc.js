// Phase B: read each file a pilot store sends (upload page, Telegram or email) into that store's own database,
// then, once there is enough data, run the Qilbo brain for the store and send its first brief.
// Item lists and sales reports: CSV / TSV / XLSX from any POS (readers.js). Invoices: photo, PDF or spreadsheet,
// read by the AI invoice reader and posted. Deal sheets and other files are kept for the Qilbo team to look at.
import { readTable, readItems, readSales, looksLike } from './readers.js';
import { extractInvoice } from './ai.js';
import { storeCall } from './storedata.js';
import { todayLocal } from './db.js';
import { channelsOf, sendEmail } from './mailer.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const n0 = (n) => Number(n || 0).toLocaleString('en-US');
const money = (n) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function setStatus(db, id, status, note) {
  await db.prepare('UPDATE store_files SET status=?, note=? WHERE id=?').bind(status, String(note || '').slice(0, 500), id).run();
}

// Enough for a first brief: an item list (prices, ideally costs) and at least 7 days of sales.
export function readiness(stats) {
  const days = stats?.sales?.days || 0;
  const products = stats?.products?.n || 0;
  return { ready: products >= 20 && days >= 7, products, days, costed: stats?.products?.costed || 0, invoices: stats?.invoices?.n || 0 };
}

// Process one store_files row. Returns { ok, status, message } where message is a short line for the store owner.
export async function processStoreFile(env, store, fileId, { bytes = null } = {}) {
  const db = env.DB;
  const f = await db.prepare('SELECT * FROM store_files WHERE id=? AND store_id=?').bind(Number(fileId), store.id).first();
  if (!f) return { ok: false, status: 'missing', message: 'File not found.' };
  if (f.kind === 'other' || f.kind === 'deals') return { ok: true, status: f.status, message: null };
  try {
    if (!bytes) {
      const obj = env.FILES ? await env.FILES.get(f.file_key) : null;
      if (!obj) throw new Error('the file could not be opened');
      bytes = new Uint8Array(await obj.arrayBuffer());
    }
    let out;
    if (f.kind === 'items' || f.kind === 'sales') out = await readSheet(env, store, f, bytes);
    else if (f.kind === 'invoice') out = await readInvoice(env, store, f, bytes);
    else return { ok: true, status: f.status, message: null };
    await setStatus(db, f.id, out.status, out.note);
    return { ok: out.status === 'processed', kind: out.kind || f.kind, ...out };
  } catch (e) {
    const msg = String(e?.message || e);
    await setStatus(db, f.id, 'failed', msg);
    return { ok: false, kind: f.kind, status: 'failed', note: msg, message: `⚠️ I couldn’t read <b>${esc(f.file_name)}</b>: ${esc(msg)}` };
  }
}

async function readSheet(env, store, f, bytes) {
  let rows;
  try { rows = await readTable(bytes, f.file_name, f.mime); }
  catch (e) {
    if (/not a spreadsheet/.test(e.message)) {
      return { status: 'received', note: 'PDF or photo report: kept for the Qilbo team',
        message: `📄 Got <b>${esc(f.file_name)}</b>. I read ${f.kind === 'items' ? 'item lists' : 'sales reports'} best as a spreadsheet (CSV or Excel). If your POS can export one, please send that too. The Qilbo team will look at this one.` };
    }
    throw e;
  }
  let kind = f.kind;
  const guess = looksLike(rows);
  if (guess && guess !== kind) {
    // The columns say otherwise (an item list sent as a sales report or the other way round): trust the columns.
    kind = guess;
    await env.DB.prepare('UPDATE store_files SET kind=? WHERE id=?').bind(kind, f.id).run();
  }
  if (kind === 'items') {
    const { items, pos, columns } = readItems(rows);
    if (!items.length) throw new Error('no items found under the column names');
    const r = await storeCall(env, store, 'items', { items, date: (f.created_at || '').slice(0, 10) || todayLocal(), tax_in_amounts: pos === 'NRS' });
    const got = [items.some((i) => i.price != null) && 'prices', items.some((i) => i.cost != null) && 'costs', r.counted && 'counts'].filter(Boolean);
    return {
      status: 'processed', kind, result: r,
      note: `${pos ? pos + ' ' : ''}item list: ${r.items} rows, ${r.new_products} new, ${r.updated} updated, ${r.counted} counted (${Object.keys(columns).join(', ')})`,
      message: `✅ Item list read: <b>${n0(r.items)}</b> items${got.length ? ` with ${got.join(', ')}` : ''}.${items.some((i) => i.cost != null) ? '' : '\nNo costs in this file. Your invoices will fill them in.'}`,
    };
  }
  const { sales, pos, period, missing_date: noDate } = readSales(rows, { name: f.file_name, date: f.report_date });
  if (!sales.length) throw new Error('no sales rows found under the column names');
  if (noDate) {
    // A summary with no date anywhere: count it on the day it arrived minus one (reports are usually "yesterday").
    const d = new Date(Date.parse(String(f.created_at || '').replace(' ', 'T') + 'Z') || Date.now());
    d.setUTCDate(d.getUTCDate() - 1);
    for (const s of sales) if (!s.date) s.date = d.toISOString().slice(0, 10);
  }
  // NRS 'Total Amount' includes sales tax: the store's numbers take it out
  const r = await storeCall(env, store, 'sales', { sales, file: f.file_key, tax_in_amounts: pos === 'NRS' });
  const range = r.from === r.to ? r.from : `${r.from} to ${r.to}`;
  const summary = period && r.days === 1 && period.from !== period.to; // one total for several days
  if (r.from) await env.DB.prepare('UPDATE store_files SET report_date=? WHERE id=?').bind(r.to, f.id).run();
  return {
    status: 'processed', kind, result: r,
    note: `${pos ? pos + ' ' : ''}sales: ${r.rows} rows, ${r.days} day(s) ${range}, ${money(r.amount)}${noDate ? ', no date in file' : ''}${summary ? `, covers ${period.from} to ${period.to}` : ''}`,
    message: `✅ Sales read: <b>${n0(r.rows)}</b> item lines, ${money(r.amount)} before tax, ${r.days > 1 ? `${r.days} days (${esc(range)})` : esc(range)}.` +
      (noDate ? '\n<i>The file had no date, so I counted it as yesterday. Put the date in the file name next time, like Sales_2026-11-05.csv.</i>' : '') +
      (summary ? '\n<i>This report is one total for several days. Daily reports give better advice.</i>' : ''),
  };
}

async function readInvoice(env, store, f, bytes) {
  let data = bytes, mime = f.mime || 'application/octet-stream';
  if (/\.(csv|txt|xlsx)$/i.test(f.file_name || '') || /csv|spreadsheet|text\/plain/.test(mime)) {
    const rows = await readTable(bytes, f.file_name, mime);
    data = new TextEncoder().encode(rows.map((r) => r.map((c) => /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c).join(',')).join('\n'));
    mime = 'text/plain';
  }
  if (!/^(application\/pdf|image\/|text\/plain)/.test(mime)) {
    if (/\.pdf$/i.test(f.file_name)) mime = 'application/pdf';
    else if (/\.(jpe?g)$/i.test(f.file_name)) mime = 'image/jpeg';
    else if (/\.png$/i.test(f.file_name)) mime = 'image/png';
  }
  if (!env.GEMINI_API_KEY) return { status: 'received', note: 'invoice reader is not set up', message: null };
  const inv = await extractInvoice(env, data, mime, store);
  if (!inv?.lines?.length) throw new Error('no product lines found on this invoice');
  const r = await storeCall(env, store, 'invoice', { invoice: inv, file_key: f.file_key, source: `store ${f.source || 'upload'}` });
  if (r.duplicate) return { status: 'processed', note: 'duplicate invoice', message: `ℹ️ That invoice is already in (${esc(inv.distributor)} ${esc(inv.invoice_no || '')}).` };
  return {
    status: 'processed', result: r,
    note: `invoice ${r.distributor} ${r.invoice_no} ${r.invoice_date || ''}: ${r.lines} lines, ${r.new_products} new items, total ${r.total ?? '?'}`,
    message: `✅ Invoice read: <b>${esc(r.distributor)}</b> ${esc(r.invoice_no || '')}${r.invoice_date ? ` (${esc(r.invoice_date)})` : ''}, ${r.lines} items${r.total != null ? `, ${money(r.total)}` : ''}.`,
  };
}

// Run the brain for one pilot store and build its brief. Returns null when the store isn't ready yet.
export async function storeBrief(env, store, { force = false, today = null } = {}) {
  const { stats } = await storeCall(env, store, 'stats');
  const rd = readiness(stats);
  if (!rd.ready && !force) return { ready: false, readiness: rd };
  const out = await storeCall(env, store, 'brain', today ? { today } : {});
  return { ready: true, readiness: rd, brief: out.brief, run: out.run };
}

// Buttons for a store's brief: sf:<storeId>:<findingId>:a|s (the store chat answers its own findings).
export function storeBriefButtons(store, items) {
  return items.map((f, i) => ([
    { text: `✅ ${i + 1} Done`, callback_data: `sf:${store.id}:${f.id}:a` },
    { text: `⏭ ${i + 1} Skip`, callback_data: `sf:${store.id}:${f.id}:s` },
  ]));
}

// After a file is read: tell the store; the first time the store has enough data, send its first brief
// and let the Qilbo owner know.
export async function afterFile(env, store, result, send) {
  const chat = store.tg_chat_id;
  if (result?.message && chat && channelsOf(store).telegram) await send(env, chat, result.message).catch(() => {});
  if (!result?.ok || !['items', 'sales', 'invoice'].includes(result.kind)) return;
  let flag = null;
  try { flag = await env.DB.prepare('SELECT first_brief_at FROM stores WHERE id=?').bind(store.id).first(); } catch { return; } // column not migrated yet
  if (flag?.first_brief_at) return;
  const b = await storeBrief(env, store);
  if (!b.ready) return;
  await env.DB.prepare("UPDATE stores SET first_brief_at=datetime('now') WHERE id=? AND first_brief_at IS NULL").bind(store.id).run();
  const ch = channelsOf(store);
  const intro = `🎉 That’s enough to start. Here is your first Qilbo brief for <b>${esc(store.name)}</b>. From now on it comes every morning.`;
  if (chat && ch.telegram) {
    await send(env, chat, intro).catch(() => {});
    await send(env, chat, b.brief.text, b.brief.items.length ? { reply_markup: { inline_keyboard: storeBriefButtons(store, b.brief.items) } } : {}).catch(() => {});
  }
  if (ch.email) await sendEmail(env, ch.email, `Your first Qilbo brief for ${store.name}`, intro + '\n\n' + b.brief.text).catch(() => {});
  if (env.OWNER_CHAT_ID) {
    await send(env, env.OWNER_CHAT_ID, `🧠 <b>${esc(store.name)}</b> (${esc(store.code)}) has enough data: ${n0(b.readiness.products)} items, ${b.readiness.days} days of sales, ${b.readiness.invoices} invoices. First brief sent (${b.brief.items.length} findings).`).catch(() => {});
  }
}

// Every morning: a brief for each pilot store that is ready and has Telegram connected.
// hour: the local hour now; each store gets its brief at the hour it picked in onboarding (default 9), once a day.
export async function morningStoreBriefs(env, send, { hour = null, today = todayLocal() } = {}) {
  const stores = (await env.DB.prepare(`SELECT * FROM stores WHERE status IN ('pilot','active') AND id <> 1 AND first_brief_at IS NOT NULL`).all()).results;
  const done = [];
  for (const st of stores) {
    try {
      const ch = channelsOf(st);
      if (!(st.tg_chat_id && ch.telegram) && !ch.email) continue;
      if (ch.topics && !ch.topics.includes('morning_brief')) continue;
      if (hour != null && ch.hour !== hour) continue;
      const sentKey = `brief_sent_${st.id}`;
      const sent = await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(sentKey).first();
      if (sent?.value === today) continue;
      await env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(sentKey, today).run();
      const b = await storeBrief(env, st);
      if (!b.ready) continue;
      const text = `☀️ <b>Good morning!</b> Here’s what Qilbo found for ${esc(st.name)}.\n\n` + b.brief.text;
      if (st.tg_chat_id && ch.telegram) {
        await send(env, st.tg_chat_id, text, b.brief.items.length ? { reply_markup: { inline_keyboard: storeBriefButtons(st, b.brief.items) } } : {});
      }
      if (ch.email) await sendEmail(env, ch.email, `Qilbo morning brief · ${st.name}`, text).catch(() => {});
      done.push(`${st.code}: ${b.brief.items.length}`);
    } catch (e) {
      done.push(`${st.code}: failed (${String(e.message || e).slice(0, 80)})`);
    }
  }
  return done;
}
