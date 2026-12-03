// Every way this store can get its sales reports, invoices or item list into Qilbo, based on what it has connected.
import { useState } from "react";
import { Upload, Send, Mail, Loader2, Check, RefreshCw, Copy as CopyIcon } from "lucide-react";
import { storeApi, type Me } from "../api";
import { posLabel } from "../GmailImport";
import { Button, cx } from "../ui";

type Kind = "sales" | "invoices" | "items";
const WHAT: Record<Kind, string> = { sales: "daily sales reports", invoices: "distributor invoices", items: "item list" };

function Option({ icon, title, sub, children, tone }: { icon: React.ReactNode; title: string; sub: React.ReactNode; children?: React.ReactNode; tone?: "good" }) {
  return (
    <div className={cx("text-left p-4 rounded-2xl border flex flex-col gap-3", tone === "good" ? "border-emerald-200 bg-emerald-50/50 dark:border-emerald-500/20 dark:bg-emerald-500/5" : "border-[#EAEAEC] dark:border-white/10 bg-white dark:bg-white/[0.02]")}>
      <div className="flex gap-3">
        <span className="w-9 h-9 rounded-xl bg-[#F4F4F5] dark:bg-white/[0.05] text-[#55565C] flex items-center justify-center shrink-0">{icon}</span>
        <div className="min-w-0">
          <div className="text-[14px] font-semibold">{title}</div>
          <div className="text-[12px] text-[#74757B] mt-0.5 leading-relaxed">{sub}</div>
        </div>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2 pl-12">{children}</div>}
    </div>
  );
}

export default function GetData({ me, kind, onUpload, onConnections, reload, onImport }: { me: Me; kind: Kind; onUpload: () => void; onConnections: () => void; reload: () => void; onImport?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const a = me.onboarding.answers;
  const gmail = me.channels.gmail?.status === "connected" ? me.channels.gmail : null;
  const m = a.sales?.match;
  const lookFor = kind === "sales"
    ? m && (m.from || m.subject)
      ? `emails${m.from ? ` from ${m.from}` : ""}${m.subject ? ` with “${m.subject}” in the subject` : ""}`
      : `the daily sales report ${posLabel(a.pos?.name || me.store.pos)} emails you (tap “Bring in past reports” to show Qilbo which email it is)`
    : `emails from ${(a.invoices?.distributors || []).filter((d) => d.method === "email").map((d) => d.name).join(", ") || "your distributors"} with an invoice attached`;

  const check = async () => {
    setBusy(true); setMsg(null);
    const r = await storeApi.gmailSync(45);
    setBusy(false);
    if (r.status && r.status >= 400) { setMsg(r.error || "Couldn’t reach Gmail. Try again."); return; }
    setMsg(r.saved ? `Found ${r.saved} new file${r.saved === 1 ? "" : "s"}. Reading ${r.saved === 1 ? "it" : "them"} now; this page fills in shortly.` : `Nothing new in the last 45 days (${r.found} attachment${r.found === 1 ? "" : "s"} checked).`);
    if (r.saved) setTimeout(reload, 4000);
  };

  const opts = [];
  if (kind !== "items") {
    if (gmail)
      opts.push(
        <Option key="g" tone="good" icon={<Mail className="w-4 h-4" />} title="From your Gmail (connected)" sub={<>Qilbo checks <b>{gmail.account}</b> every hour for {lookFor}.{gmail.last_sync ? ` Last checked ${gmail.last_sync}${gmail.note ? ` · ${gmail.note}` : ""}.` : " First check is running."}</>}>
          {kind === "sales" && onImport && <Button onClick={onImport}>Bring in past reports</Button>}
          <Button kind="ghost" onClick={check} disabled={busy}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Check Gmail now</Button>
          {msg && <span className="text-[12px] text-[#55565C] dark:text-[#A1A1AA]">{msg}</span>}
        </Option>,
      );
    else if (me.channels.gmail_available)
      opts.push(
        <Option key="g" icon={<Mail className="w-4 h-4" />} title="Connect Gmail" sub={<>Qilbo finds {lookFor} for you, every hour. Read-only.</>}>
          <Button kind="dark" href={`/api/store/gmail/start?back=app&hint=${encodeURIComponent(a.inbox?.email || me.user.email || "")}`}>Connect Gmail</Button>
        </Option>,
      );
  }
  opts.push(
    <Option key="u" icon={<Upload className="w-4 h-4" />} title="Upload a file" sub={kind === "sales" ? "Your POS’s item sales report for a day (CSV, Excel or PDF). Upload as many days as you have." : kind === "invoices" ? "A PDF, or a photo of a paper invoice." : "Your item list exported from your POS (CSV or Excel), with cost and price if you have them."}>
      <Button onClick={onUpload}><Upload className="w-4 h-4" /> Upload</Button>
    </Option>,
  );
  opts.push(
    me.channels.telegram ? (
      <Option key="t" icon={<Send className="w-4 h-4" />} title="Send it on Telegram" sub="Send the file or a photo to the Qilbo bot, the same chat your morning brief comes to." />
    ) : (
      <Option key="t" icon={<Send className="w-4 h-4" />} title="Send it on Telegram" sub="Connect Telegram, then send files or photos to the Qilbo bot from your phone.">
        <Button kind="ghost" onClick={onConnections}>Connect Telegram</Button>
      </Option>
    ),
  );
  if (me.channels.forward_email && kind !== "items")
    opts.push(
      <Option key="f" icon={<Mail className="w-4 h-4" />} title="Forward the email" sub={<>Forward any {WHAT[kind].replace(/s$/, "")} email to <b className="break-all">{me.channels.forward_email}</b>.</>}>
        <Button kind="ghost" onClick={() => navigator.clipboard?.writeText(me.channels.forward_email)}><CopyIcon className="w-4 h-4" /> Copy address</Button>
      </Option>,
    );

  return (
    <div className="w-full max-w-3xl mx-auto text-left">
      <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-[#9A9BA1] mb-3 text-center">{gmail && kind !== "items" ? "How your " + WHAT[kind] + " get here" : "Pick any way to send your " + WHAT[kind]}</div>
      <div className="grid sm:grid-cols-2 gap-3">{opts}</div>
      {gmail && kind !== "items" && <p className="mt-3 text-[12px] text-[#9A9BA1] text-center flex items-center justify-center gap-1"><Check className="w-3.5 h-3.5" /> Nothing to do if they’re in your Gmail. Qilbo picks them up by itself.</p>}
    </div>
  );
}
