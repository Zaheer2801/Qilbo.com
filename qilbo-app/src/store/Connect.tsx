// Connecting Telegram and Gmail, spelled out: what to tap, what you'll see, and what Qilbo can and can't do.
import { useEffect, useRef, useState, type ReactNode } from "react";
import QRCode from "qrcode";
import { Check, Loader2, Send, Smartphone, ShieldCheck, X, ExternalLink } from "lucide-react";
import { Button, Copy, cx } from "./ui";

type TgInfo = { ok: boolean; connected?: boolean; bot?: string; link?: string; code?: string; error?: string };

function StepRow({ n, done, active, title, children }: { n: number; done?: boolean; active?: boolean; title: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className={cx("w-7 h-7 rounded-full shrink-0 flex items-center justify-center text-[12px] font-semibold",
        done ? "bg-emerald-500 text-white" : active ? "bg-accent text-white" : "bg-[#F4F4F5] dark:bg-white/[0.06] text-[#74757B]")}>
        {done ? <Check className="w-3.5 h-3.5" strokeWidth={3} /> : n}
      </span>
      <div className="min-w-0 pt-0.5 pb-1">
        <div className={cx("text-[14px] font-medium", !active && !done && "text-[#74757B]")}>{title}</div>
        {children && <div className="mt-1.5 text-[13px] text-[#74757B] leading-relaxed">{children}</div>}
      </div>
    </li>
  );
}

// Telegram: open the bot (button or QR code), tap Start, and this card turns green by itself.
export function TelegramConnect({ connected, refresh }: { connected: boolean; refresh: () => Promise<unknown> | void }) {
  const [info, setInfo] = useState<TgInfo | null>(null);
  const [qr, setQr] = useState("");
  const [opened, setOpened] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (connected) return;
    fetch("/api/store/telegram/info", { credentials: "include" }).then((r) => r.json()).then(async (j: TgInfo) => {
      setInfo(j);
      if (j.link) setQr(await QRCode.toDataURL(j.link, { margin: 1, width: 220, color: { dark: "#111216", light: "#ffffff" } }));
    }).catch(() => setInfo({ ok: false, error: "Couldn’t reach Qilbo. Refresh the page." }));
  }, [connected]);

  // While waiting, check every 3 seconds whether the bot got the Start.
  useEffect(() => {
    if (connected || !info?.link) return;
    timer.current = window.setInterval(() => { refresh(); }, 3000);
    return () => { if (timer.current) window.clearInterval(timer.current); };
  }, [connected, info?.link, refresh]);

  if (connected)
    return (
      <div className="flex items-center gap-3 p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300">
        <span className="w-9 h-9 rounded-xl bg-emerald-500 text-white flex items-center justify-center"><Check className="w-4 h-4" strokeWidth={3} /></span>
        <div className="text-[13px]"><b>Telegram is connected.</b> You got a welcome message from Qilbo in Telegram. Briefs and alerts will come there.</div>
      </div>
    );
  if (info && !info.ok) return <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 text-[13px]">{info.error}</div>;

  return (
    <div className="rounded-2xl border border-[#EAEAEC] dark:border-white/10 overflow-hidden">
      <div className="px-4 py-3 bg-[#F7F7F8] dark:bg-white/[0.03] flex items-center justify-between gap-3">
        <div className="text-[13px] font-semibold flex items-center gap-2"><Send className="w-4 h-4 text-[#229ED9]" /> Connect Telegram <span className="font-normal text-[#9A9BA1]">· about 20 seconds</span></div>
        <span className="inline-flex items-center gap-1.5 text-[12px] text-[#74757B]"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Waiting for you</span>
      </div>
      <div className="p-4 grid sm:grid-cols-[1fr_auto] gap-5">
        <ol className="space-y-3">
          <StepRow n={1} active={!opened} done={opened} title="Open the Qilbo bot in Telegram">
            <div className="flex flex-wrap items-center gap-2 mt-1">
              {info?.link ? (
                <Button href={info.link} onClick={() => setOpened(true)} className="bg-[#229ED9] hover:bg-[#1B8CC2]"><Send className="w-4 h-4" /> Open Telegram</Button>
              ) : <Loader2 className="w-4 h-4 animate-spin" />}
              {info?.bot && <span className="text-[12px]">or search for <b className="text-ink dark:text-white">@{info.bot}</b></span>}
            </div>
            <span className="hidden sm:block mt-2">On a computer? Scan the code with your phone’s camera instead.</span>
          </StepRow>
          <StepRow n={2} active={opened} title={<>Tap <b>Start</b> at the bottom of the chat</>}>
            Telegram opens a chat with Qilbo. The blue <b>Start</b> button is where you’d normally type.
          </StepRow>
          <StepRow n={3} title="This page turns green by itself">You’ll also get a welcome message from Qilbo in Telegram. Nothing else to do.</StepRow>
        </ol>
        {qr && (
          <div className="hidden sm:flex flex-col items-center gap-2">
            <img src={qr} alt="Scan to open the Qilbo bot in Telegram" className="w-[150px] h-[150px] rounded-xl border border-[#EAEAEC]" />
            <span className="text-[11px] text-[#9A9BA1] flex items-center gap-1"><Smartphone className="w-3 h-3" /> Scan with your phone</span>
          </div>
        )}
      </div>
      {info?.code && (
        <details className="px-4 pb-4 text-[12px] text-[#74757B]">
          <summary className="cursor-pointer select-none">Start button not there, or no Telegram yet?</summary>
          <div className="mt-2 space-y-2 leading-relaxed">
            <p>No Telegram? Get it free for <a className="text-accent underline" href="https://telegram.org/apps" target="_blank" rel="noreferrer">iPhone, Android or computer</a>, then come back and tap Open Telegram.</p>
            <p>Already chatted with the bot before? Send it this message instead:</p>
            <div className="flex items-center gap-2"><code className="px-2.5 py-1.5 rounded-lg bg-[#F4F4F5] dark:bg-white/[0.05] text-[12px] break-all">/start {info.code}</code><Copy text={`/start ${info.code}`} /></div>
          </div>
        </details>
      )}
    </div>
  );
}

// Gmail: what happens on Google's screen, and exactly what Qilbo can and can't do with the inbox.
export function GmailConnect({ email, distributors, account, available, onConnect }: {
  email?: string; distributors: string[]; account?: string | null; available: boolean; onConnect: () => void;
}) {
  if (account)
    return (
      <div className="flex items-center gap-3 p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300">
        <span className="w-9 h-9 rounded-xl bg-emerald-500 text-white flex items-center justify-center"><Check className="w-4 h-4" strokeWidth={3} /></span>
        <div className="text-[13px]"><b>Gmail is connected</b> as {account}. Qilbo checks it every hour for new invoices and reports.</div>
      </div>
    );
  const who = distributors.filter(Boolean);
  return (
    <div className="rounded-2xl border border-[#EAEAEC] dark:border-white/10 overflow-hidden">
      <div className="px-4 py-3 bg-[#F7F7F8] dark:bg-white/[0.03] text-[13px] font-semibold flex items-center gap-2">
        <GIcon /> Connect Gmail <span className="font-normal text-[#9A9BA1]">· about 30 seconds</span>
      </div>
      <div className="p-4 space-y-4">
        <ol className="space-y-3">
          <StepRow n={1} active title="Click Continue with Google">Google’s own sign-in page opens. Qilbo never sees your password.</StepRow>
          <StepRow n={2} title={<>Pick {email ? <b>{email}</b> : "your email"} and click <b>Allow</b></>}>
            Google will say Qilbo wants to <i>“view your email messages”</i>. That’s the read-only permission; Qilbo can’t send or delete anything.
            <span className="block mt-1">If Google says <i>“Google hasn’t verified this app”</i>, click <b>Advanced → Go to Qilbo</b>. That shows during the pilot until Google finishes its review.</span>
          </StepRow>
          <StepRow n={3} title="You come back here, connected">Qilbo then picks up your invoices every hour.</StepRow>
        </ol>
        <div className="grid sm:grid-cols-2 gap-3 text-[13px]">
          <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/5">
            <div className="font-medium text-emerald-800 dark:text-emerald-300 mb-1.5 flex items-center gap-1.5"><ShieldCheck className="w-4 h-4" /> Qilbo reads only</div>
            <ul className="space-y-1 text-[#3F4046] dark:text-[#D4D4D8]">
              <li className="flex gap-1.5"><Check className="w-3.5 h-3.5 mt-0.5 text-emerald-600 shrink-0" /> Emails from {who.length ? who.join(", ") : "your distributors"}</li>
              <li className="flex gap-1.5"><Check className="w-3.5 h-3.5 mt-0.5 text-emerald-600 shrink-0" /> Emails with an invoice or sales report attached</li>
            </ul>
          </div>
          <div className="p-3 rounded-xl bg-[#F7F7F8] dark:bg-white/[0.03]">
            <div className="font-medium mb-1.5">Qilbo never</div>
            <ul className="space-y-1 text-[#3F4046] dark:text-[#D4D4D8]">
              {["Sends, deletes or changes an email", "Reads your personal mail", "Shares your email with anyone"].map((t) => (
                <li key={t} className="flex gap-1.5"><X className="w-3.5 h-3.5 mt-0.5 text-rose-500 shrink-0" /> {t}</li>
              ))}
            </ul>
          </div>
        </div>
        {available ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button kind="dark" onClick={onConnect}><GIcon white /> Continue with Google</Button>
            <span className="text-[12px] text-[#9A9BA1]">Disconnect any time from Connections in your dashboard, or from your Google account.</span>
          </div>
        ) : (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 text-[13px]">
            Connect Gmail isn’t switched on yet. Use the forwarding address below for now; you can connect Gmail later from Connections.
          </div>
        )}
        <a className="inline-flex items-center gap-1 text-[12px] text-[#9A9BA1] hover:text-accent" href="https://myaccount.google.com/connections" target="_blank" rel="noreferrer">
          See or remove apps with access to your Google account <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
}

function GIcon({ white = false }: { white?: boolean }) {
  return (
    <svg viewBox="0 0 48 48" className="w-4 h-4" aria-hidden>
      {white ? <path fill="#fff" d="M44 24c0-1.4-.1-2.7-.4-4H24v8h11.3A11 11 0 0 1 24 36a12 12 0 1 1 7.9-21l5.7-5.7A20 20 0 1 0 44 24Z" /> : (
        <>
          <path fill="#FFC107" d="M43.6 20H24v8h11.3C33.7 32.7 29.3 36 24 36a12 12 0 1 1 7.9-21l5.7-5.7A20 20 0 1 0 44 24c0-1.4-.1-2.7-.4-4Z" />
          <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8A12 12 0 0 1 31.9 15l5.7-5.7A20 20 0 0 0 6.3 14.7Z" />
          <path fill="#4CAF50" d="M24 44a20 20 0 0 0 13.5-5.2l-6.2-5.3A12 12 0 0 1 12.7 28l-6.5 5A20 20 0 0 0 24 44Z" />
          <path fill="#1976D2" d="M43.6 20H24v8h11.3a12 12 0 0 1-4 5.5l6.2 5.3C41.4 35.2 44 30 44 24c0-1.4-.1-2.7-.4-4Z" />
        </>
      )}
    </svg>
  );
}
