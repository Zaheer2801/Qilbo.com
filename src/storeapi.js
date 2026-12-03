// Organic signup for new stores: accounts, sessions, the onboarding questions and the store's own (empty) dashboard.
// Everything here lives under /api/store/* and uses its own cookie (qs). Discount Liquor's dashboard login (dl) is separate.
import { ensureToken, storeEmail, setupUrl, saveStoreFile, onboarding as fileProgress, recentFiles } from './intake.js';
import { storeCall } from './storedata.js';
import { processStoreFile, afterFile } from './storeproc.js';
import { gmailStartUrl, gmailCallback, gmailSync, gmailReady, gmailSalesScan, gmailSalesBatch, gmailSamples } from './gmail.js';

const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const clean = (v, max = 120) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max);
const json = (d, s = 200, h = {}) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...h } });
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

// ---------- the questions (the app shows them; the server only keeps known answers) ----------
export const OPTIONS = {
  store_types: ['Liquor store', 'Convenience store', 'Smoke & vape shop', 'Gas station', 'Grocery / market', 'Mixed'],
  pos: ['NRS', 'Clover', 'Square', 'Modisoft', 'Verifone Commander / Ruby', 'Gilbarco Passport', 'Petrosoft', 'Lightspeed', 'Toast', 'Shopify POS', 'Other', 'No POS (cash register)'],
  sales_sources: ['email', 'download', 'paper', 'app', 'not_sure'],
  invoice_methods: ['paper', 'email', 'portal', 'not_sure'],
  distributors: ["Southern Glazer's", 'Breakthru Beverage', 'Republic National (RNDC)', 'Johnson Brothers', 'Reyes / Gold Coast', 'Anheuser-Busch wholesaler', 'MillerCoors / Molson wholesaler', 'Core-Mark', 'McLane', 'Eby-Brown', 'H.T. Hackney', 'Coca-Cola', 'Pepsi', 'Frito-Lay', 'Other'],
  topics: ['morning_brief', 'low_stock', 'price_changes', 'invoices_read', 'cost_increases', 'weekly_summary'],
  problems: ["I don't know my real margin", 'Wrong prices at the register', 'I miss distributor deals', 'Best sellers run out', 'Money stuck in dead stock', 'Invoices take too long', 'Theft, voids or $0 sales'],
  channels: ['telegram', 'email'],
};
export const STEPS = ['store', 'pos', 'sales', 'invoices', 'inbox', 'notify', 'goals', 'review'];

const one = (v, list) => (list.includes(v) ? v : null);
const many = (v, list) => (Array.isArray(v) ? [...new Set(v.filter((x) => list.includes(x)))] : []);
const pct = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? Math.max(5, Math.min(80, Math.round(n))) : d; };
const mail = (v) => { const e = clean(v, 120).toLowerCase(); return EMAIL.test(e) ? e : ''; };

// Clean one section of answers. Unknown keys are dropped.
export function cleanSection(name, a = {}) {
  switch (name) {
    case 'store': return {
      name: clean(a.name, 80), type: one(a.type, OPTIONS.store_types), address: clean(a.address, 120), city: clean(a.city, 60),
      state: clean(a.state, 2).toUpperCase(), zip: clean(a.zip, 10), phone: clean(a.phone, 30),
      registers: Math.max(1, Math.min(20, parseInt(a.registers, 10) || 1)), open: clean(a.open, 5), close: clean(a.close, 5),
    };
    case 'pos': return {
      name: one(a.name, OPTIONS.pos), other: clean(a.other, 60),
      export_items: one(a.export_items, ['yes', 'no', 'not_sure']), back_office: one(a.back_office, ['yes', 'no', 'not_sure']),
    };
    case 'sales': return {
      source: one(a.source, OPTIONS.sales_sources), email: mail(a.email), when: clean(a.when, 40),
      // how to spot the report emails in Gmail: who sends them and words in the subject
      ...(a.match && (a.match.from || a.match.subject) ? { match: { from: mail(a.match.from), subject: clean(String(a.match.subject || '').replace(/["()]/g, ' '), 100) } } : {}),
    };
    case 'invoices': return {
      distributors: (Array.isArray(a.distributors) ? a.distributors : []).slice(0, 20).map((d) => ({
        name: OPTIONS.distributors.includes(d?.name) ? d.name : clean(d?.name, 60),
        method: one(d?.method, OPTIONS.invoice_methods) || 'not_sure',
        email: mail(d?.email), portal: clean(d?.portal, 60),
      })).filter((d) => d.name),
    };
    case 'inbox': return { email: mail(a.email), provider: one(a.provider, ['gmail', 'outlook', 'yahoo', 'other']), choice: one(a.choice, ['connect', 'forward', 'later']) };
    case 'notify': return {
      channels: many(a.channels, OPTIONS.channels), email: mail(a.email), topics: many(a.topics, OPTIONS.topics),
      brief_time: /^\d{2}:\d{2}$/.test(a.brief_time || '') ? a.brief_time : '08:00',
    };
    case 'goals': return {
      spirits: pct(a.spirits, 35), beer: pct(a.beer, 20), wine: pct(a.wine, 30), other: pct(a.other, 30), lottery: (() => { const n = parseFloat(a.lottery); return Number.isFinite(n) ? Math.max(0, Math.min(20, Math.round(n * 10) / 10)) : 4; })(),
      tobacco: (() => { const n = parseFloat(a.tobacco); return Number.isFinite(n) && n > 0 ? Math.min(80, Math.round(n * 10) / 10) : null; })(),
      problems: many(a.problems, OPTIONS.problems), notes: clean(a.notes, 500),
    };
    default: return null;
  }
}

// What the store still has to do before Qilbo can help, worked out from the answers (shown in the dashboard).
export function needsEmail(ans = {}) {
  return ans.sales?.source === 'email' || (ans.invoices?.distributors || []).some((d) => d.method === 'email');
}

// ---------- passwords and sessions ----------
async function hashPassword(password, saltB64) {
  const salt = saltB64 ? Uint8Array.from(atob(saltB64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
  return { hash: b64u(bits), salt: b64u(salt) };
}
const secretOf = (env) => env.SESSION_SECRET || `${env.DASHBOARD_PASSWORD || ''}|${env.INGEST_KEY || ''}|qilbo-store`;
export async function sig(env, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secretOf(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}
async function sessionCookie(env, userId, days = 30) {
  const exp = Date.now() + days * 864e5;
  const v = `${userId}.${exp}`;
  return `qs=${v}.${await sig(env, 'qs:' + v)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${days * 86400}`;
}
const CLEAR = 'qs=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';

export async function currentUser(env, req) {
  const m = (req.headers.get('cookie') || '').match(/(?:^|;\s*)qs=(\d+)\.(\d+)\.([\w-]+)/);
  if (!m || Number(m[2]) < Date.now()) return null;
  if (m[3] !== (await sig(env, `qs:${m[1]}.${m[2]}`))) return null;
  const u = await env.DB.prepare(`SELECT s.*, u.id AS user_id, u.email AS user_email, u.name AS user_name, u.store_id AS store_id
      FROM store_users u JOIN stores s ON s.id = u.store_id WHERE u.id = ? AND s.status <> 'declined'`).bind(Number(m[1])).first();
  return u || null;
}

// ---------- what the app reads ----------
async function meView(env, u) {
  const store = await env.DB.prepare('SELECT * FROM stores WHERE id=?').bind(u.store_id).first();
  let answers = {};
  try { answers = JSON.parse(store.onboarding || '{}'); } catch { answers = {}; }
  const token = store.intake_token || (await ensureToken(env.DB, store.id));
  const conn = (await env.DB.prepare("SELECT kind, account, status, last_sync, note FROM store_connections WHERE store_id=?").bind(store.id).all()).results;
  const files = await fileProgress(env.DB, store);
  let stats = null;
  if (env.STORE_DATA) { try { stats = (await storeCall(env, store, 'stats')).stats; } catch { stats = null; } }
  const base = env.APP_URL || env.PUBLIC_URL || '';
  return {
    user: { name: u.user_name, email: u.user_email },
    store: { id: store.id, code: store.code, name: store.name, city: store.city, state: store.state, pos: store.pos, status: store.status },
    onboarding: { answers, step: store.onboarding_step || 0, done: !!store.onboarded_at, steps: STEPS },
    options: OPTIONS,
    channels: {
      forward_email: storeEmail(env.INTAKE_INBOX, store.code),
      telegram: !!store.tg_chat_id,
      telegram_link: env.TELEGRAM_BOT_TOKEN ? `/api/store/telegram` : null,
      upload_page: setupUrl(base, token),
      gmail: conn.find((c) => c.kind === 'gmail') || null,
      gmail_available: gmailReady(env),
      email_sending: !!env.RESEND_API_KEY,
    },
    files, stats,
    recent_files: await recentFiles(env.DB, store.id, 10),
  };
}

// ---------- routes ----------
export async function handleStoreApi(req, env, url, ctx, { send } = {}) {
  const p = url.pathname, db = env.DB, m = req.method;
  const body = async () => { try { return await req.json(); } catch { return {}; } };

  // Google sends the owner back here after "Connect Gmail" (no session needed: the state is signed)
  if (p === '/api/store/gmail/callback' && m === 'GET') {
    const r = await gmailCallback(env, url);
    // The owner is asked next which dates of past sales reports to bring in (see /api/store/gmail/import/*).
    return Response.redirect(`${url.origin}/start/${r.back || 'app'}?gmail=${r.ok ? 'connected' : 'error'}${r.ok ? '' : '&why=' + encodeURIComponent(r.error || '')}`, 302);
  }

  if (p === '/api/store/signup' && m === 'POST') {
    const b = await body();
    const email = mail(b.email), name = clean(b.name, 80), storeName = clean(b.store_name, 80), phone = clean(b.phone, 30);
    const errors = [];
    if (!name) errors.push('Your name is required.');
    if (!storeName) errors.push('Your store’s name is required.');
    if (!email) errors.push('Enter a valid email.');
    if (String(b.password || '').length < 8) errors.push('Password needs at least 8 characters.');
    if (!/\d{7,}/.test(phone.replace(/\D/g, ''))) errors.push('Enter a phone number.');
    if (!b.agree) errors.push('Please agree to the Terms and Privacy Policy.');
    if (errors.length) return json({ ok: false, errors }, 400);
    if (await db.prepare('SELECT 1 FROM store_users WHERE email=?').bind(email).first()) return json({ ok: false, errors: ['That email already has an account. Sign in instead.'] }, 409);
    const ip = req.headers.get('cf-connecting-ip') || '';
    const recent = ip ? await db.prepare("SELECT COUNT(*) n FROM stores WHERE signup_ip = ? AND created_at > datetime('now','-1 hour')").bind(ip).first() : null;
    if (recent && recent.n >= 5) return json({ ok: false, errors: ['Too many signups from here. Try again in an hour.'] }, 429);
    const answers = { store: cleanSection('store', { name: storeName, phone }) };
    const ins = await db.prepare(`INSERT INTO stores(name, status, owner_name, phone, email, signup_ip, source, onboarding, onboarding_step, profile)
        VALUES (?, 'pilot', ?, ?, ?, ?, 'app', ?, 0, '{}')`).bind(storeName, name, phone, email, ip || null, JSON.stringify(answers)).run();
    const storeId = ins.meta?.last_row_id;
    const code = 'QLB-' + String(storeId).padStart(4, '0');
    await db.prepare("UPDATE stores SET code=?, decided_at=datetime('now') WHERE id=?").bind(code, storeId).run();
    await ensureToken(db, storeId);
    const { hash, salt } = await hashPassword(String(b.password));
    const u = await db.prepare("INSERT INTO store_users(store_id, email, name, pass_hash, pass_salt, last_login) VALUES (?,?,?,?,?,datetime('now'))")
      .bind(storeId, email, name, hash, salt).run();
    if (send && env.OWNER_CHAT_ID) ctx?.waitUntil?.(send(env, env.OWNER_CHAT_ID, `🆕 <b>${escH(storeName)}</b> (${code}) signed up in the app · ${escH(name)} ${escH(phone)} ${escH(email)}. Onboarding started.`).catch(() => {}));
    return json({ ok: true, code }, 200, { 'set-cookie': await sessionCookie(env, u.meta?.last_row_id) });
  }

  if (p === '/api/store/login' && m === 'POST') {
    const b = await body();
    const row = await db.prepare('SELECT * FROM store_users WHERE email=?').bind(mail(b.email)).first();
    if (!row || (await hashPassword(String(b.password || ''), row.pass_salt)).hash !== row.pass_hash) return json({ ok: false, errors: ['Wrong email or password.'] }, 401);
    await db.prepare("UPDATE store_users SET last_login=datetime('now') WHERE id=?").bind(row.id).run();
    return json({ ok: true }, 200, { 'set-cookie': await sessionCookie(env, row.id) });
  }
  if (p === '/api/store/logout') return json({ ok: true }, 200, { 'set-cookie': CLEAR });

  const u = await currentUser(env, req);
  if (!u) return json({ ok: false, error: 'login required' }, 401);

  if (p === '/api/store/me' && m === 'GET') return json({ ok: true, ...(await meView(env, u)) });

  // Save one step's answers (each step saves as the owner goes, so nothing is lost)
  if (p === '/api/store/onboarding' && m === 'PUT') {
    const b = await body();
    const st = await db.prepare('SELECT onboarding, onboarding_step FROM stores WHERE id=?').bind(u.store_id).first();
    let answers = {};
    try { answers = JSON.parse(st.onboarding || '{}'); } catch { answers = {}; }
    for (const [k, v] of Object.entries(b.answers || {})) {
      const c = cleanSection(k, v);
      if (c) answers[k] = c;
    }
    const step = Math.max(st.onboarding_step || 0, Math.min(STEPS.length - 1, parseInt(b.step, 10) || 0));
    const s = answers.store || {}, pos = answers.pos || {};
    const typeKey = /liquor/i.test(s.type || '') ? 'liquor' : /conven|gas/i.test(s.type || '') ? 'convenience' : /smoke/i.test(s.type || '') ? 'smoke' : s.type ? 'mixed' : null;
    await db.prepare(`UPDATE stores SET onboarding=?, onboarding_step=?, name=COALESCE(NULLIF(?,''), name), address=COALESCE(NULLIF(?,''), address),
        city=COALESCE(NULLIF(?,''), city), state=COALESCE(NULLIF(?,''), state), zip=COALESCE(NULLIF(?,''), zip), phone=COALESCE(NULLIF(?,''), phone),
        pos=COALESCE(?, pos), store_type=COALESCE(?, store_type) WHERE id=?`)
      .bind(JSON.stringify(answers), step, s.name || '', s.address || '', s.city || '', s.state || '', s.zip || '', s.phone || '',
        pos.name ? (pos.name === 'Other' && pos.other ? pos.other : pos.name) : null, typeKey, u.store_id).run();
    return json({ ok: true, answers, step });
  }

  if (p === '/api/store/onboarding/finish' && m === 'POST') {
    const st = await db.prepare('SELECT * FROM stores WHERE id=?').bind(u.store_id).first();
    let a = {};
    try { a = JSON.parse(st.onboarding || '{}'); } catch { a = {}; }
    const missing = ['store', 'pos', 'sales', 'notify'].filter((k) => !a[k]);
    if (!a.store?.city || !a.store?.state) missing.push('store address');
    if (missing.length) return json({ ok: false, errors: [`Please answer: ${missing.join(', ')}`] }, 400);
    // goals become the store's margin targets in its own database
    if (env.STORE_DATA && a.goals) {
      for (const [k, v] of [['margin_target', a.goals.spirits], ['margin_target_beer', a.goals.beer], ['margin_target_wine', a.goals.wine], ['margin_target_other', a.goals.other]]) {
        try { await storeCall(env, st, 'setting', { key: k, value: String(v / 100) }); } catch { /* store db not ready: kept in answers */ }
      }
    }
    const first = !st.onboarded_at;
    await db.prepare("UPDATE stores SET onboarded_at=COALESCE(onboarded_at, datetime('now')), onboarding_step=? WHERE id=?").bind(STEPS.length - 1, u.store_id).run();
    if (first && send && env.OWNER_CHAT_ID) ctx?.waitUntil?.(send(env, env.OWNER_CHAT_ID, summaryText(st, a)).catch(() => {}));
    return json({ ok: true });
  }

  // What the Telegram connect card shows: the bot's name, the one-tap link, and the code to send by hand.
  if (p === '/api/store/telegram/info' && m === 'GET') {
    const st = await db.prepare('SELECT intake_token, tg_chat_id FROM stores WHERE id=?').bind(u.store_id).first();
    if (st.tg_chat_id) return json({ ok: true, connected: true });
    if (!env.TELEGRAM_BOT_TOKEN) return json({ ok: false, error: 'Telegram is not set up yet' }, 503);
    const { botUsername } = await import('./telegram.js');
    const bot = await botUsername(env).catch(() => '');
    if (!bot) return json({ ok: false, error: 'Telegram is not set up yet' }, 503);
    return json({ ok: true, connected: false, bot, link: `https://t.me/${bot}?start=${st.intake_token}`, code: st.intake_token });
  }

  if (p === '/api/store/telegram' && m === 'GET') {
    const st = await db.prepare('SELECT intake_token FROM stores WHERE id=?').bind(u.store_id).first();
    const { botUsername } = await import('./telegram.js');
    const bot = await botUsername(env).catch(() => '');
    if (!bot) return json({ ok: false, error: 'Telegram is not set up yet' }, 503);
    return Response.redirect(`https://t.me/${bot}?start=${st.intake_token}`, 302);
  }

  // The store's own uploaded or emailed file, to look at or download again.
  if (p === '/api/store/file' && m === 'GET') {
    const f = await db.prepare('SELECT file_key, file_name, mime FROM store_files WHERE id=? AND store_id=?').bind(Number(url.searchParams.get('id')), u.store_id).first();
    const obj = f?.file_key && env.FILES ? await env.FILES.get(f.file_key) : null;
    if (!obj) return json({ ok: false, error: 'file not found' }, 404);
    return new Response(obj.body, { headers: { 'content-type': f.mime || 'application/octet-stream', 'content-disposition': `inline; filename="${String(f.file_name || 'file').replace(/[^\w.() -]/g, '_')}"`, 'cache-control': 'private, no-store' } });
  }

  // Read an uploaded file again (after Qilbo learns a format better), e.g. an NRS price book.
  if (p === '/api/store/file/reprocess' && m === 'POST') {
    const b = await body();
    const st = await db.prepare('SELECT * FROM stores WHERE id=?').bind(u.store_id).first();
    const f = await db.prepare('SELECT id FROM store_files WHERE id=? AND store_id=?').bind(Number(b.id), u.store_id).first();
    if (!f) return json({ ok: false, error: 'file not found' }, 404);
    const r = await processStoreFile(env, st, f.id);
    return json({ ok: r.status !== 'error', status: r.status, message: r.message || null, note: r.note || null });
  }

  if (p === '/api/store/upload' && m === 'POST') {
    let form;
    try { form = await req.formData(); } catch { return json({ ok: false, error: 'Bad upload' }, 400); }
    const file = form.get('file');
    if (!file || typeof file === 'string') return json({ ok: false, error: 'No file' }, 400);
    const st = await db.prepare('SELECT * FROM stores WHERE id=?').bind(u.store_id).first();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const r = await saveStoreFile(env, st, { bytes, name: file.name, mime: file.type, kind: String(form.get('kind') || ''), source: 'app' });
    if (r.ok && env.STORE_DATA) {
      const done = processStoreFile(env, st, r.id, { bytes }).then((x) => (send ? afterFile(env, st, x, send) : null)).catch(() => {});
      ctx?.waitUntil?.(done);
    }
    return json(r, r.ok ? 200 : 400);
  }

  // The store's own screens: Sales, Invoices, Inventory, Brain (read from its own database)
  if (p.startsWith('/api/store/view/') || p.startsWith('/api/store/brain/')) {
    if (!env.STORE_DATA) return json({ ok: false, error: 'store database not available' }, 503);
    const st = await db.prepare('SELECT * FROM stores WHERE id=?').bind(u.store_id).first();
    const q = url.searchParams, ymd = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
    let og = {};
    try { og = JSON.parse(st.onboarding || '{}').goals || {}; } catch { og = {}; }
    const goals = { spirits: og.spirits, beer: og.beer, wine: og.wine, other: og.other, lottery: og.lottery, tobacco: og.tobacco };
    try {
      if (p === '/api/store/view/sales' && m === 'GET') return json({ ok: true, ...(await storeCall(env, st, 'view_sales', { start: ymd(q.get('start')), end: ymd(q.get('end')), goals })).view });
      if (p === '/api/store/view/invoices' && m === 'GET') return json({ ok: true, ...(await storeCall(env, st, 'view_invoices')).view });
      if (p === '/api/store/view/invoice' && m === 'GET') return json({ ok: true, ...(await storeCall(env, st, 'view_invoice', { id: Number(q.get('id')) })).view });
      if (p === '/api/store/view/inventory' && m === 'GET') return json({ ok: true, ...(await storeCall(env, st, 'view_inventory', { goals })).view });
      if (p === '/api/store/view/brain' && m === 'GET') return json({ ok: true, ...(await storeCall(env, st, 'view_brain')).view });
      if (p === '/api/store/brain/decide' && m === 'POST') {
        const b = await req.json().catch(() => ({}));
        return json({ ok: true, ...(await storeCall(env, st, 'decide', { id: Number(b.id), decision: String(b.decision || '') })) });
      }
      if (p === '/api/store/brain/run' && m === 'POST') {
        const r = await storeCall(env, st, 'brain');
        return json({ ok: true, run: r.run, summary: r.summary });
      }
    } catch (e) {
      return json({ ok: false, error: String(e?.message || e) }, 400);
    }
    return json({ ok: false, error: 'not found' }, 404);
  }

  if (p === '/api/store/gmail/start' && m === 'GET') {
    const r = await gmailStartUrl(env, u, url.origin, url.searchParams.get('back') === 'onboarding' ? 'onboarding' : 'app', url.searchParams.get('hint') || '');
    if (!r.ok) return json(r, 503);
    return Response.redirect(r.url, 302);
  }
  if (p === '/api/store/gmail/sync' && m === 'POST') {
    const st = await db.prepare('SELECT * FROM stores WHERE id=?').bind(u.store_id).first();
    const b = await body();
    const days = Math.min(90, Math.max(1, Number(b.days) || 14));
    return json(await gmailSync(env, st, { send, days, max: days > 14 ? 40 : 25 }));
  }
  // Recent emails that might be the daily sales report, so the owner can point at the right one.
  if (p === '/api/store/gmail/samples' && m === 'GET') {
    const st = await db.prepare('SELECT * FROM stores WHERE id=?').bind(u.store_id).first();
    const r = await gmailSamples(env, st);
    return json(r, r.ok ? 200 : 400);
  }
  // Bring in past sales reports from Gmail for the dates the owner picks: find the emails, then read them in small batches.
  if (p.startsWith('/api/store/gmail/import/') && m === 'POST') {
    let st = await db.prepare('SELECT * FROM stores WHERE id=?').bind(u.store_id).first();
    const b = await body();
    // the owner told us how to spot the report emails: keep it (also used by the hourly check)
    if (b.match && (b.match.from || b.match.subject)) {
      let ans = {};
      try { ans = JSON.parse(st.onboarding || '{}'); } catch { ans = {}; }
      const em = String(b.match.from || '').trim().toLowerCase();
      const match = { from: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em) ? em.slice(0, 120) : '', subject: String(b.match.subject || '').replace(/["()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) };
      if (match.from || match.subject) {
        ans.sales = { ...(ans.sales || {}), match };
        await db.prepare('UPDATE stores SET onboarding=? WHERE id=?').bind(JSON.stringify(ans), st.id).run();
        st = { ...st, onboarding: JSON.stringify(ans) };
      }
    }
    const ymd = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
    const from = ymd(b.from), to = ymd(b.to);
    if (!from || !to || from > to) return json({ ok: false, error: 'Pick a start and end date' }, 400);
    if (p === '/api/store/gmail/import/scan') {
      const r = await gmailSalesScan(env, st, { from, to });
      return json(r, r.ok ? 200 : 400);
    }
    if (p === '/api/store/gmail/import/batch') {
      const r = await gmailSalesBatch(env, st, { ids: Array.isArray(b.ids) ? b.ids : [], from, to });
      return json(r, r.ok ? 200 : 400);
    }
  }
  if (p === '/api/store/gmail/disconnect' && m === 'POST') {
    await db.prepare("UPDATE store_connections SET status='disconnected', secret=NULL WHERE store_id=? AND kind='gmail'").bind(u.store_id).run();
    return json({ ok: true });
  }

  return json({ ok: false, error: 'not found' }, 404);
}

function escH(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

const SALES_LABEL = { email: 'emailed by the POS', download: 'downloaded from the POS back office', paper: 'printed (paper Z-report)', app: 'POS phone app', not_sure: 'not sure' };
const METHOD_LABEL = { paper: 'paper', email: 'email', portal: 'online portal', not_sure: 'not sure' };

// The note Zaheer gets when a store finishes onboarding.
export function summaryText(st, a) {
  const d = (a.invoices?.distributors || []).map((x) => `${x.name} (${METHOD_LABEL[x.method] || x.method})`).join(', ') || '—';
  return [
    `✅ <b>${escH(st.name)}</b> (${escH(st.code)}) finished onboarding`,
    `📍 ${escH([a.store?.address, a.store?.city, a.store?.state].filter(Boolean).join(', '))} · ${escH(a.store?.type || '')} · ${a.store?.registers || 1} register(s)`,
    `🖥 POS: ${escH(a.pos?.name === 'Other' ? a.pos?.other || 'Other' : a.pos?.name || '—')} · daily sales: ${SALES_LABEL[a.sales?.source] || '—'}`,
    `🧾 Invoices: ${escH(d)}`,
    `📧 Inbox: ${escH(a.inbox?.email || '—')} (${a.inbox?.choice || '—'})`,
    `🔔 Alerts: ${(a.notify?.channels || []).join(' + ') || '—'} at ${a.notify?.brief_time || '08:00'}`,
    a.goals?.problems?.length ? `😣 ${escH(a.goals.problems.join(' · '))}` : '',
  ].filter(Boolean).join('\n');
}
