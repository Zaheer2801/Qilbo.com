// Email for store notifications (morning brief, "file read" notes). Sends through Resend when RESEND_API_KEY is set;
// otherwise email is quietly skipped and Telegram carries the message.
export const emailReady = (env) => !!env.RESEND_API_KEY;

// Telegram HTML (<b>, <i>, line breaks) → simple email HTML.
export function toEmailHtml(text) {
  const body = String(text || '').split('\n').map((l) => l || '&nbsp;').join('<br>');
  return `<div style="font-family:Inter,Arial,sans-serif;font-size:14px;line-height:1.55;color:#0F1014;max-width:560px">${body}
<p style="color:#9A9BA1;font-size:12px;margin-top:24px">Qilbo · you get this because you chose email alerts. Change it in your Qilbo settings.</p></div>`;
}

export async function sendEmail(env, to, subject, text) {
  if (!emailReady(env) || !to) return { ok: false, skipped: true };
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM || 'Qilbo <brief@qilbo.app>', to: [to], subject, html: toEmailHtml(text) }),
  });
  return { ok: res.ok, status: res.status };
}

// The store's chosen channels (from onboarding); stores that never answered get Telegram as before.
export function channelsOf(store) {
  let a = {};
  try { a = JSON.parse(store.onboarding || '{}'); } catch { a = {}; }
  const n = a.notify || {};
  const list = Array.isArray(n.channels) && n.channels.length ? n.channels : ['telegram'];
  const hour = /^\d{2}:\d{2}$/.test(n.brief_time || '') ? parseInt(n.brief_time, 10) : 9;
  return { telegram: list.includes('telegram'), email: list.includes('email') ? n.email || store.email || '' : '', topics: n.topics || null, hour };
}
