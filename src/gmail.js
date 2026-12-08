// "Connect Gmail": a store lets Qilbo read the invoice and sales-report emails in its Gmail (read-only).
// Google sign-in (OAuth) gives a refresh token, kept encrypted in store_connections. Every hour Qilbo looks for new
// emails with attachments that look like invoices or sales reports (or come from the senders the owner named during
// onboarding) and files each attachment once, exactly like an upload.
// Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (a Google Cloud OAuth app). Without them, stores use their
// forwarding address instead.
import { saveStoreFile, guessKind } from './intake.js';
import { processStoreFile, afterFile } from './storeproc.js';

const enc = new TextEncoder(), dec = new TextDecoder();
const SCOPE = 'openid email https://www.googleapis.com/auth/gmail.readonly';
const b64u = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export const gmailReady = (env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
const secretOf = (env) => env.TOKEN_KEY || env.SESSION_SECRET || `${env.DASHBOARD_PASSWORD || ''}|${env.INGEST_KEY || ''}|qilbo-store`;
const redirectUri = (env, origin) => env.GOOGLE_REDIRECT_URI || `${origin}/api/store/gmail/callback`;

async function hmac(env, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secretOf(env) + '|gmail-state'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data))));
}
async function aesKey(env) {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(secretOf(env) + '|token-key'));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function seal(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), enc.encode(text)));
  return b64u(iv) + '.' + b64u(ct);
}
export async function unseal(env, sealed) {
  const [iv, ct] = String(sealed || '').split('.');
  return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(iv) }, await aesKey(env), unb64u(ct)));
}

// Step 1: send the owner to Google. The state carries the store, an expiry and where to come back, signed.
export async function gmailStartUrl(env, user, origin, back = 'app', hint = '') {
  if (!gmailReady(env)) return { ok: false, error: 'Gmail connect is not set up yet. Use your forwarding address for now.' };
  const v = `${user.store_id}.${Date.now() + 60 * 60e3}.${back}`;
  const state = `${v}.${await hmac(env, v)}`;
  const q = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(env, origin), response_type: 'code', scope: SCOPE,
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state,
  });
  if (hint) q.set('login_hint', hint);
  return { ok: true, url: 'https://accounts.google.com/o/oauth2/v2/auth?' + q };
}

// Step 2: Google sends the owner back with a code; swap it for tokens and keep the refresh token (encrypted).
export async function gmailCallback(env, url) {
  const [storeId, exp, back, s] = String(url.searchParams.get('state') || '').split('.');
  const backTo = back === 'onboarding' ? 'onboarding' : 'app';
  if (!storeId || s !== (await hmac(env, `${storeId}.${exp}.${back}`)) || Number(exp) < Date.now()) return { ok: false, back: backTo, error: 'link expired, try again' };
  if (url.searchParams.get('error')) return { ok: false, back: backTo, error: url.searchParams.get('error') };
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: url.searchParams.get('code') || '', client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri(env, url.origin), grant_type: 'authorization_code' }),
  });
  const tok = await res.json().catch(() => ({}));
  if (!res.ok || !tok.refresh_token) return { ok: false, back: backTo, error: tok.error_description || tok.error || 'Google did not give access' };
  let account = '';
  try { account = JSON.parse(dec.decode(unb64u(String(tok.id_token).split('.')[1]))).email || ''; } catch { account = ''; }
  await env.DB.prepare(`INSERT INTO store_connections(store_id, kind, account, secret, status, note) VALUES (?, 'gmail', ?, ?, 'connected', NULL)
      ON CONFLICT(store_id, kind) DO UPDATE SET account=excluded.account, secret=excluded.secret, status='connected', note=NULL`)
    .bind(Number(storeId), account, await seal(env, tok.refresh_token)).run();
  return { ok: true, back: backTo, account, store_id: Number(storeId) };
}

async function accessToken(env, conn) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ refresh_token: await unseal(env, conn.secret), client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, grant_type: 'refresh_token' }),
  });
  const t = await res.json().catch(() => ({}));
  if (!res.ok || !t.access_token) throw new Error(t.error === 'invalid_grant' ? 'Gmail access was removed. Connect again.' : `Google token error ${res.status}`);
  return t.access_token;
}

// Who sends each POS's daily report by email (checked against real reports). More get added as stores join.
export const POS_SENDERS = { NRS: ['no-reply@nrsplus.com'] };
export const posSenders = (answers = {}) => POS_SENDERS[String(answers.pos?.name || '').trim()] || [];
const ownEmails = (answers = {}) => new Set([answers.inbox?.email, answers.notify?.email].filter(Boolean).map((e) => String(e).toLowerCase()));
// Where sales reports come from: the POS's sender, plus the address the owner gave if it isn't his own inbox.
export function salesSenders(answers = {}) {
  const own = ownEmails(answers), given = String(answers.sales?.email || '').toLowerCase();
  return [...posSenders(answers), ...(given && !own.has(given) ? [given] : [])];
}

// The Gmail search: attachments that look like invoices/sales reports, or anything from the POS or the distributors.
// The store's own addresses are left out: "from me" would match every file the owner ever sent.
export function gmailQuery(answers = {}, days = 14) {
  const senders = [...new Set([...salesSenders(answers), ...(answers.invoices?.distributors || []).map((d) => d.email)].filter(Boolean))]
    .filter((e) => !ownEmails(answers).has(String(e).toLowerCase()));
  const words = '(invoice OR invoices OR statement OR bill OR receipt OR "delivery" OR "sales report" OR "daily sales" OR "z report" OR "item sales")';
  const files = '(filename:pdf OR filename:csv OR filename:xlsx OR filename:jpg OR filename:jpeg OR filename:png)';
  const who = senders.length ? ` OR from:(${senders.join(' OR ')})` : '';
  const m = answers.sales?.match;
  const own = m && (m.from || m.subject) ? ` OR (${[m.from ? `from:(${m.from})` : '', m.subject ? `subject:("${m.subject}")` : ''].filter(Boolean).join(' ')})` : '';
  return `has:attachment newer_than:${days}d ${files} (${words}${who}${own}) -in:chats`;
}

function attachments(part, out = []) {
  if (!part) return out;
  if (part.filename && part.body?.attachmentId) out.push({ name: part.filename, mime: part.mimeType, id: part.body.attachmentId, size: part.body.size || 0 });
  for (const p of part.parts || []) attachments(p, out);
  return out;
}
const header = (msg, n) => (msg.payload?.headers || []).find((h) => h.name.toLowerCase() === n)?.value || '';

// The day a sales report is for. POS emails name it in the subject ("Daily Sales Report Oct 19, 2026 for …",
// "… 10/19/2026"); without that, the email's own date.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function subjectDate(subject = '') {
  const pad = (n) => String(n).padStart(2, '0');
  const ok = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${pad(m)}-${pad(d)}` : null);
  let x = String(subject).match(/([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (x && MONTHS.includes(x[1].slice(0, 3).toLowerCase())) return ok(+x[3], MONTHS.indexOf(x[1].slice(0, 3).toLowerCase()) + 1, +x[2]);
  x = String(subject).match(/(\d{4})-(\d{2})-(\d{2})/);
  if (x) return ok(+x[1], +x[2], +x[3]);
  x = String(subject).match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (x) return ok(+x[3], +x[1], +x[2]);
  return null;
}

// A Gmail client for one store, or why there isn't one.
async function gmailFor(env, store) {
  const conn = await env.DB.prepare("SELECT * FROM store_connections WHERE store_id=? AND kind='gmail' AND status IN ('connected','error') AND secret IS NOT NULL").bind(store.id).first();
  if (!conn) return { error: 'Gmail is not connected' };
  if (!gmailReady(env)) return { error: 'Gmail connect is not set up' };
  let answers = {};
  try { answers = JSON.parse(store.onboarding || '{}'); } catch { answers = {}; }
  let token;
  try { token = await accessToken(env, conn); }
  catch (e) {
    await env.DB.prepare("UPDATE store_connections SET status='error', note=? WHERE id=?").bind(String(e.message), conn.id).run();
    return { error: e.message };
  }
  const api = (path) => fetch('https://gmail.googleapis.com/gmail/v1/users/me/' + path, { headers: { authorization: 'Bearer ' + token } }).then((r) => r.json());
  return { conn, answers, api };
}

// The owner's own rule wins: "from X" and/or "subject has Y". Without one, the POS sender or usual report words.
export const isSalesMail = (answers, from, subject) => {
  const m = answers.sales?.match;
  // the saved subject has its quotes and brackets taken out ("Discount Liquor 87287"): compare the same way
  const plain = (x) => String(x || '').toLowerCase().replace(/["()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (m && (m.from || m.subject)) return (!m.from || from.includes(m.from.toLowerCase())) && (!m.subject || plain(subject).includes(plain(m.subject)));
  return salesSenders(answers).some((e) => from.includes(e.toLowerCase())) || /sales report|daily sales|item sales|z.?report/i.test(subject);
};

// File every useful attachment of one email once (exactly like an upload). onlySales: skip anything that isn't a
// sales report; range: only reports dated inside [from, to].
async function pullMessage(env, store, g, id, { send = null, onlySales = false, range = null } = {}) {
  const msg = await g.api(`messages/${id}?format=full`);
  const from = header(msg, 'from').toLowerCase(), subject = header(msg, 'subject');
  const sales = isSalesMail(g.answers, from, subject);
  const mailDate = new Date(Number(msg.internalDate || Date.now())).toISOString().slice(0, 10);
  const day = sales ? subjectDate(subject) || mailDate : null;
  const out = { id, subject, date: day, files: [] };
  // The owner's own emails (his sheet's daily summary with charts, notes to himself) aren't reports or invoices,
  // unless he forwarded something.
  const own = String(g.conn?.account || '').toLowerCase();
  if (own && from.includes(own) && !/^\s*(fwd?|fw)\s*:/i.test(subject) && !sales) return { ...out, skipped: 'your own email' };
  if (onlySales && !sales) return { ...out, skipped: 'not a sales report' };
  if (range && day && (day < range.from || day > range.to)) return { ...out, skipped: 'outside the dates' };
  const all = attachments(msg.payload);
  // a sales email's logo or picture isn't a report when the email also carries a spreadsheet or PDF
  const hasSheet = all.some((a) => /\.(csv|xlsx|pdf|txt)$/i.test(a.name));
  for (const a of all) {
    if (a.size > 15 * 1024 * 1024 || !/\.(pdf|csv|xlsx|jpe?g|png|txt)$/i.test(a.name)) continue;
    if (sales && hasSheet && /\.(jpe?g|png)$/i.test(a.name)) continue;
    const ref = `gmail:${id}:${a.name}`.slice(0, 250);
    const had = await env.DB.prepare("SELECT id, kind, status, note, created_at > datetime('now', '-7 days') recent FROM store_files WHERE store_id=? AND source_ref=?").bind(store.id, ref).first();
    if (had) {
      // A file that failed to read (e.g. the store's database was busy that day) gets read again on the next check:
      // sales reports for a week, invoices only when the failure looks temporary.
      const retry = env.STORE_DATA && had.recent && (had.status === 'failed' || had.status === 'received') &&
        (had.kind === 'sales' || (had.kind === 'invoice' && /limit|quota|429|busy|timeout|temporar|exceeded|try again/i.test(had.note || '')));
      if (!retry) { out.files.push({ file: a.name, status: 'already' }); continue; }
      const x = await processStoreFile(env, store, had.id).catch(() => null);
      if (x && send) await afterFile(env, store, x, send).catch(() => {});
      out.files.push({ file: a.name, kind: had.kind, status: x?.status || had.status, saved: x?.status === 'processed', retried: true });
      continue;
    }
    const data = await g.api(`messages/${id}/attachments/${a.id}`);
    if (!data.data) continue;
    const bytes = unb64u(data.data);
    const hint = sales ? 'sales' : guessKind(a.name, a.mime) === 'other' ? 'invoice' : '';
    const r = await saveStoreFile(env, store, { bytes, name: a.name, mime: a.mime, kind: hint, source: 'gmail', date: hint === 'sales' ? day : null });
    if (!r.ok) continue;
    await env.DB.prepare('UPDATE store_files SET source_ref=? WHERE id=?').bind(ref, r.id).run();
    let status = 'received';
    if (env.STORE_DATA) {
      const x = await processStoreFile(env, store, r.id, { bytes }).catch(() => null);
      if (x && send) await afterFile(env, store, x, send).catch(() => {});
      status = x?.status || 'received';
    }
    out.files.push({ file: a.name, kind: r.kind, status, saved: true });
  }
  return out;
}

// Pull new invoice / sales-report attachments for one store. Safe to run often: each attachment is filed once.
export async function gmailSync(env, store, { send = null, days = 14, max = 25 } = {}) {
  const g = await gmailFor(env, store);
  if (g.error) return { ok: false, error: g.error };
  const list = await g.api('messages?maxResults=' + max + '&q=' + encodeURIComponent(gmailQuery(g.answers, days)));
  let found = 0, saved = 0;
  const results = [];
  for (const { id } of list.messages || []) {
    const m = await pullMessage(env, store, g, id, { send });
    for (const f of m.files) { found++; if (f.saved) { saved++; results.push(f); } }
  }
  await env.DB.prepare("UPDATE store_connections SET last_sync=datetime('now'), status='connected', note=? WHERE id=?").bind(`${saved} new of ${found} attachments`, g.conn.id).run();
  return { ok: true, found, saved, results };
}

// Bringing in past sales reports for dates the owner picks. Step 1 finds the emails (ids only, cheap);
// step 2 reads them a few at a time so a year of reports never hits a time limit.
const gday = (d, add = 0) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + add); return t.toISOString().slice(0, 10).replace(/-/g, '/'); };
export function salesRangeQuery(answers, from, to) {
  const m = answers.sales?.match;
  if (m && (m.from || m.subject)) {
    const parts = [m.from ? `from:(${m.from})` : '', m.subject ? `subject:("${m.subject}")` : ''].filter(Boolean).join(' ');
    return `has:attachment after:${gday(from, -1)} before:${gday(to, 2)} ${parts} -in:chats`;
  }
  const senders = salesSenders(answers);
  const words = 'subject:("daily sales" OR "sales report" OR "item sales" OR "z report")';
  const who = senders.length ? `from:(${senders.join(' OR ')}) OR ` : '';
  // reports are often emailed the morning after, so look one day past the end
  return `has:attachment after:${gday(from, -1)} before:${gday(to, 2)} (${who}${words}) -in:chats`;
}
export async function gmailSalesScan(env, store, { from, to }) {
  const g = await gmailFor(env, store);
  if (g.error) return { ok: false, error: g.error };
  const q = salesRangeQuery(g.answers, from, to);
  const ids = [];
  let page = '';
  for (let i = 0; i < 6; i++) {
    const r = await g.api(`messages?maxResults=100&q=${encodeURIComponent(q)}${page ? '&pageToken=' + page : ''}`);
    if (r.error) return { ok: false, error: r.error.message || 'Gmail search failed' };
    for (const m of r.messages || []) ids.push(m.id);
    if (!r.nextPageToken) break;
    page = r.nextPageToken;
  }
  return { ok: true, ids, account: g.conn.account, more: !!page && ids.length >= 600 };
}
// The part of a subject that stays the same every day: "Daily Sales Report Oct 19, 2026 for X (1)" -> "Daily Sales Report".
export function subjectPattern(subject = '') {
  const s = String(subject).replace(/^(re|fwd?):\s*/i, '');
  const cut = s.search(/([A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4})|(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})|(\d{4}-\d{2}-\d{2})/);
  const head = (cut > 0 ? s.slice(0, cut) : s).replace(/["()]/g, ' ').replace(/[-–:|#]+\s*$/, '').replace(/\s+/g, ' ').trim();
  return head.slice(0, 100);
}

// Recent emails with an attached file that could be a sales report, for the owner to point at.
export async function gmailSamples(env, store) {
  const g = await gmailFor(env, store);
  if (g.error) return { ok: false, error: g.error };
  const senders = salesSenders(g.answers);
  const who = senders.length ? ` OR from:(${senders.join(' OR ')})` : '';
  const q = `has:attachment newer_than:60d (filename:csv OR filename:xlsx OR filename:xls OR filename:pdf OR filename:txt) (subject:(sales OR report OR "z report" OR daily OR summary)${who}) -in:chats`;
  const list = await g.api('messages?maxResults=12&q=' + encodeURIComponent(q));
  const out = [];
  for (const { id } of list.messages || []) {
    const msg = await g.api(`messages/${id}?format=full`);
    const fromRaw = header(msg, 'from');
    const email = (fromRaw.match(/<([^>]+)>/)?.[1] || fromRaw).trim().toLowerCase();
    const subject = header(msg, 'subject');
    out.push({ id, from: fromRaw.slice(0, 120), email, subject: subject.slice(0, 200), date: new Date(Number(msg.internalDate || 0)).toISOString().slice(0, 10),
      files: attachments(msg.payload).map((a) => a.name).slice(0, 3), pattern: subjectPattern(subject) });
  }
  // group: one row per sender + subject pattern, newest first, with how many of them there are
  const groups = new Map();
  for (const x of out) {
    const k = x.email + '|' + x.pattern.toLowerCase();
    const gr = groups.get(k) || { ...x, count: 0 };
    gr.count++;
    groups.set(k, gr);
  }
  return { ok: true, account: g.conn.account, samples: [...groups.values()], match: g.answers.sales?.match || null };
}

export async function gmailSalesBatch(env, store, { ids, from, to }) {
  const g = await gmailFor(env, store);
  if (g.error) return { ok: false, error: g.error };
  const results = [];
  for (const id of (ids || []).slice(0, 5)) {
    try { results.push(await pullMessage(env, store, g, String(id), { onlySales: true, range: { from, to } })); }
    catch (e) { results.push({ id, error: String(e.message || e) }); }
  }
  await env.DB.prepare("UPDATE store_connections SET last_sync=datetime('now'), status='connected' WHERE id=?").bind(g.conn.id).run();
  return { ok: true, results };
}

// Every hour: each store with Gmail connected.
export async function gmailSyncAll(env, send) {
  if (!gmailReady(env)) return [];
  const stores = (await env.DB.prepare("SELECT s.* FROM stores s JOIN store_connections c ON c.store_id = s.id AND c.kind='gmail' AND c.status='connected' WHERE s.status IN ('pilot','active')").all()).results;
  const out = [];
  for (const st of stores) {
    try { out.push({ code: st.code, ...(await gmailSync(env, st, { send, days: 3 })) }); }
    catch (e) { out.push({ code: st.code, ok: false, error: String(e.message || e) }); }
  }
  return out;
}
