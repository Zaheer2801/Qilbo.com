// A new store's own dashboard. It starts empty on purpose: no numbers until the store's own reports arrive.
// What it shows right away is the setup: what's done, what's left, and how each kind of data reaches Qilbo.
import { useEffect, useRef, useState } from "react";
import GmailImport from "./GmailImport";
import {
  Home, Upload, Plug, Settings, LogOut, Check, Circle, Mail, Send, Monitor, Truck, Bell, ArrowRight, BarChart3, Package, Receipt, Sparkles,
  FileSpreadsheet, Camera, RefreshCw, ChevronRight, Link2, Download, Printer, Smartphone, HelpCircle,
} from "lucide-react";
import { QilboLogo } from "../components/ui/QilboLogo";
import { storeApi, go, type Me, type Answers } from "./api";
import { Card, Button, Segmented, Copy, cx } from "./ui";
import { salesLabel, methodLabel } from "./labels";
import { TelegramConnect, GmailConnect } from "./Connect";
import Sales from "./views/Sales";
import Invoices from "./views/Invoices";
import Inventory from "./views/Inventory";
import Brain from "./views/Brain";

type Tab = "home" | "sales" | "invoices" | "inventory" | "brain" | "uploads" | "connections";
const TABS: Tab[] = ["home", "sales", "invoices", "inventory", "brain", "uploads", "connections"];
const usesEmail = (a: Answers) => a.sales?.source === "email" || (a.invoices?.distributors || []).some((d) => d.method === "email");
const fmtTime = (t?: string) => { const h = Number((t || "08:00").slice(0, 2)); return `${h > 12 ? h - 12 : h}:00 ${h >= 12 ? "PM" : "AM"}`; };

export default function StoreDashboard({ me, reload }: { me: Me; reload: () => Promise<void> }) {
  const a = me.onboarding.answers;
  const [tab, setTab] = useState<Tab>(() => (TABS.includes(location.hash.slice(1) as Tab) ? (location.hash.slice(1) as Tab) : "home"));
  // Right after Gmail connects, ask which dates of past sales reports to bring in.
  const [importing, setImporting] = useState(false);
  const [salesRange, setSalesRange] = useState<{ from: string; to: string } | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.get("gmail") === "connected") { setImporting(true); history.replaceState(null, "", location.pathname + location.hash); }
  }, []);
  const open = (t: Tab) => { setTab(t); history.replaceState(null, "", t === "home" ? location.pathname : `#${t}`); window.scrollTo({ top: 0 }); };
  const target = (a.goals?.spirits ?? 35) / 100;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const first = (me.user.name || "").split(" ")[0] || "there";
  const initials = (me.user.name || "Q").split(" ").map((x) => x[0]).slice(0, 2).join("").toUpperCase();
  const salesDays = Math.max(me.stats?.sales?.days || 0, me.files.counts.sales_days || 0);
  const gmail = me.channels.gmail?.status === "connected" ? me.channels.gmail : null;
  const wantsTelegram = (a.notify?.channels || []).includes("telegram");
  const wantsEmail = (a.notify?.channels || []).includes("email");

  const checklist = [
    { done: true, title: "Account created", sub: me.user.email },
    { done: me.onboarding.done, title: "Setup questions answered", sub: "POS, reports, invoices, alerts" },
    {
      done: (!wantsTelegram || me.channels.telegram) && (wantsTelegram || wantsEmail),
      title: wantsTelegram ? "Telegram connected" : "Email alerts on",
      sub: wantsTelegram ? (me.channels.telegram ? "Your brief comes here" : "Tap Start in Telegram to link your store") : a.notify?.email || me.user.email,
      action: wantsTelegram && !me.channels.telegram && me.channels.telegram_link ? { label: "Connect", href: me.channels.telegram_link } : null,
    },
    usesEmail(a) && {
      done: !!gmail || me.recent_files.some((f) => f.source === "email" || f.source === "gmail"),
      title: a.inbox?.choice === "connect" ? "Gmail connected" : "Invoice emails forwarding",
      sub: gmail ? `${gmail.account} · checked every hour` : a.inbox?.choice === "connect" ? "Sign in with Google to finish" : `Forward to ${me.channels.forward_email}`,
      action: !gmail && a.inbox?.choice === "connect" && me.channels.gmail_available ? { label: "Connect", href: `/api/store/gmail/start?back=app&hint=${encodeURIComponent(a.inbox?.email || "")}` } : null,
    },
    { done: (me.files.counts.items || 0) > 0, title: "Item list sent", sub: "Export from your POS (CSV or Excel)", action: { label: "Upload", onClick: () => open("uploads") } },
    { done: salesDays >= 7, title: `Daily sales: ${Math.min(salesDays, 7)} of 7 days`, sub: "Your first brief comes after 7 days", progress: Math.min(1, salesDays / 7) },
    { done: (me.files.counts.invoice || 0) > 0 || (me.stats?.invoices?.n || 0) > 0, title: "First invoice in", sub: "Photo, PDF or email" },
  ].filter(Boolean) as { done: boolean; title: string; sub: string; progress?: number; action?: { label: string; href?: string; onClick?: () => void } | null }[];
  const doneCount = checklist.filter((c) => c.done).length;
  const pct = Math.round((doneCount / checklist.length) * 100);

  const hasSales = salesDays > 0, hasItems = (me.stats?.products?.n || 0) > 0, hasInv = (me.stats?.invoices?.n || me.files.counts.invoice || 0) > 0;
  const NAV: { id: Tab; label: string; icon: typeof Home; dot?: boolean; group: "main" | "setup" }[] = [
    { id: "home", label: "Home", icon: Home, group: "main" },
    { id: "sales", label: "Sales", icon: BarChart3, dot: !hasSales, group: "main" },
    { id: "invoices", label: "Invoices", icon: Receipt, dot: !hasInv, group: "main" },
    { id: "inventory", label: "Inventory", icon: Package, dot: !hasItems, group: "main" },
    { id: "brain", label: "Brain", icon: Sparkles, group: "main" },
    { id: "uploads", label: "Uploads", icon: Upload, group: "setup" },
    { id: "connections", label: "Connections", icon: Plug, group: "setup" },
  ];

  return (
    <div className="qd min-h-screen bg-[#F5F5F7] dark:bg-[#0E0F12] text-ink dark:text-[#F4F4F5] flex">
      {/* sidebar */}
      <aside className="hidden lg:flex flex-col w-[248px] bg-white dark:bg-[#141519] border-r border-[#EAEAEC] dark:border-white/[0.06] sticky top-0 h-screen shrink-0">
        <div className="px-4 pt-5 pb-4 flex items-center gap-3">
          <QilboLogo layout="icon" showTagline={false} size="sm" />
          <div className="min-w-0">
            <div className="text-[14px] font-semibold truncate">{me.store.name}</div>
            <div className="text-[12px] text-[#8A8B91]">{[me.store.city, me.store.state].filter(Boolean).join(", ") || "Qilbo"} · {me.store.code}</div>
          </div>
        </div>
        <div className="mx-4 border-t border-[#EFEFF1] dark:border-white/[0.06]" />
        <nav className="flex-1 px-3 py-4 space-y-0.5">
          {(["main", "setup"] as const).map((g) => (
            <div key={g} className={g === "setup" ? "pt-5" : ""}>
              <div className="px-3 pb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[#A0A1A7]">{g === "main" ? "Main" : "Setup"}</div>
              {NAV.filter((n) => n.group === g).map((n) => {
                const Icon = n.icon, on = tab === n.id;
                return (
                  <button key={n.id} onClick={() => open(n.id)} className={cx("relative w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] transition", on ? "bg-[#F1F1F3] dark:bg-white/[0.06] font-semibold" : "text-[#55565C] dark:text-[#A1A1AA] hover:bg-[#F6F6F7] dark:hover:bg-white/[0.04]")}>
                    {on && <span className="absolute -left-3 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-accent" />}
                    <Icon className="w-[18px] h-[18px] text-[#8A8B91]" strokeWidth={1.75} />
                    <span className="flex-1 text-left">{n.label}</span>
                    {n.dot && <span title="Waiting for data" className="w-1.5 h-1.5 rounded-full bg-[#D4D4D8] dark:bg-white/20" />}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="px-3 pb-2">
          <button onClick={() => go("/start/onboarding")} className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] text-[#55565C] dark:text-[#A1A1AA] hover:bg-[#F6F6F7] dark:hover:bg-white/[0.04]">
            <Settings className="w-[18px] h-[18px] text-[#8A8B91]" strokeWidth={1.75} /> Setup answers
          </button>
        </div>
        <div className="mx-4 border-t border-[#EFEFF1] dark:border-white/[0.06]" />
        <div className="p-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#FFB36B] to-accent text-white text-[13px] font-semibold flex items-center justify-center">{initials}</div>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold truncate">{me.user.name}</div>
            <div className="text-[12px] text-[#8A8B91] truncate">{me.user.email}</div>
          </div>
          <button title="Sign out" onClick={async () => { await storeApi.logout(); go("/start/login"); }} className="p-1.5 rounded-lg text-[#8A8B91] hover:text-rose-600"><LogOut className="w-4 h-4" /></button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 pb-20 lg:pb-10">
        <header className="px-4 sm:px-6 lg:px-8 pt-6 pb-2 max-w-[1300px] mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#FFB36B] to-accent text-white font-semibold flex items-center justify-center shrink-0">{initials}</div>
            <div className="min-w-0">
              <h1 className="text-[18px] font-semibold tracking-tight leading-tight">{greeting}, {first}</h1>
              <p className="text-[13px] text-[#8A8B91] truncate">Your dashboard fills in as your reports arrive.</p>
            </div>
          </div>
          <Button kind="ghost" onClick={reload}><RefreshCw className="w-4 h-4 text-[#8A8B91]" /> <span className="hidden sm:inline">Refresh</span></Button>
        </header>

        <main className="px-4 sm:px-6 lg:px-8 py-4 max-w-[1300px] mx-auto space-y-4">
          {tab === "home" && (
            <>
              <div className="grid xl:grid-cols-[1.1fr_1.6fr] gap-4">
                {/* setup checklist */}
                <Card className="p-5">
                  <div className="flex items-center gap-4">
                    <Ring pct={pct} />
                    <div>
                      <div className="text-[13px] text-[#74757B]">Getting started</div>
                      <div className="text-[20px] font-semibold tracking-tight">{doneCount} of {checklist.length} done</div>
                    </div>
                  </div>
                  <ul className="mt-4 divide-y divide-[#F1F1F3] dark:divide-white/[0.06]">
                    {checklist.map((c) => (
                      <li key={c.title} className="py-3 flex items-center gap-3">
                        {c.done ? (
                          <span className="w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0"><Check className="w-3.5 h-3.5" strokeWidth={3} /></span>
                        ) : (
                          <Circle className="w-6 h-6 text-[#D4D4D8] dark:text-white/20 shrink-0" strokeWidth={1.5} />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className={cx("text-[13px] font-medium", c.done && "text-[#74757B]")}>{c.title}</div>
                          <div className="text-[12px] text-[#9A9BA1] truncate">{c.sub}</div>
                          {c.progress != null && !c.done && <div className="mt-1.5 h-1.5 rounded-full bg-[#F1F1F3] dark:bg-white/[0.06] overflow-hidden w-40"><div className="h-full bg-accent rounded-full" style={{ width: `${Math.max(4, c.progress * 100)}%` }} /></div>}
                        </div>
                        {!c.done && c.action && (c.action.href ? <Button kind="ghost" href={c.action.href} className="h-8 px-3 text-[12px]">{c.action.label}</Button> : <Button kind="ghost" onClick={c.action.onClick} className="h-8 px-3 text-[12px]">{c.action.label}</Button>)}
                      </li>
                    ))}
                  </ul>
                </Card>

                {/* how data flows */}
                <Card className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-[13px] text-[#74757B]">How your data reaches Qilbo</div>
                      <div className="text-[20px] font-semibold tracking-tight">Your setup</div>
                    </div>
                    <Button kind="ghost" onClick={() => go("/start/onboarding")} className="h-8 px-3 text-[12px]">Edit</Button>
                  </div>
                  <div className="mt-5 space-y-5">
                    <Lane label="Daily sales">
                      <Node icon={<Monitor className="w-4 h-4" />} title={me.store.pos || a.pos?.name || "POS"} sub="your register" />
                      <Arrow />
                      <Node icon={salesIcon(a.sales?.source)} title={salesLabel(a.sales?.source)} sub={a.sales?.email || ""} />
                      <Arrow />
                      <Node icon={routeIcon(a.sales?.source, !!gmail)} title={salesRoute(a, me, !!gmail)} sub="" tone={salesDays > 0 ? "good" : "wait"} />
                    </Lane>
                    <Lane label="Invoices">
                      <div className="flex-1 min-w-0 space-y-2">
                        {(a.invoices?.distributors || []).length === 0 && <div className="text-[13px] text-[#9A9BA1]">No distributors yet.</div>}
                        {(a.invoices?.distributors || []).map((d) => (
                          <div key={d.name} className="flex items-center gap-2 flex-wrap">
                            <Node small icon={<Truck className="w-3.5 h-3.5" />} title={d.name} />
                            <Arrow small />
                            <Node small icon={d.method === "paper" ? <Camera className="w-3.5 h-3.5" /> : d.method === "email" ? <Mail className="w-3.5 h-3.5" /> : d.method === "portal" ? <Link2 className="w-3.5 h-3.5" /> : <HelpCircle className="w-3.5 h-3.5" />} title={methodLabel(d.method)} sub={d.portal || ""} />
                            <Arrow small />
                            <Node small tone="wait" title={d.method === "paper" ? "Photo → Qilbo" : d.method === "email" ? (gmail ? "Gmail → Qilbo" : "Forward → Qilbo") : d.method === "portal" ? "Email or upload PDF" : "We’ll help"} />
                          </div>
                        ))}
                      </div>
                    </Lane>
                    <Lane label="Alerts">
                      <Node icon={<QilboMini />} title="Qilbo" sub={`brief at ${fmtTime(a.notify?.brief_time)}`} />
                      <Arrow />
                      <div className="flex flex-wrap gap-2">
                        {wantsTelegram && <Node icon={<Send className="w-4 h-4" />} title="Telegram" sub={me.channels.telegram ? "connected" : "not linked yet"} tone={me.channels.telegram ? "good" : "wait"} />}
                        {wantsEmail && <Node icon={<Mail className="w-4 h-4" />} title="Email" sub={a.notify?.email || me.user.email} tone={me.channels.email_sending ? "good" : "wait"} />}
                      </div>
                    </Lane>
                  </div>
                </Card>
              </div>

              {/* numbers so far */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {([
                  ["Sales so far", BarChart3, hasSales ? `$${Math.round(me.stats?.sales?.amount || 0).toLocaleString("en-US")}` : null, hasSales ? `${salesDays} day${salesDays === 1 ? "" : "s"} of reports` : "After your first sales report", "sales"],
                  ["Items", Package, hasItems ? (me.stats?.products?.n || 0).toLocaleString("en-US") : null, hasItems ? `${me.stats?.products?.costed || 0} with a cost` : "After your item list", "inventory"],
                  ["Invoices read", Receipt, hasInv ? String(me.stats?.invoices?.n || me.files.counts.invoice || 0) : null, hasInv ? "costs kept up to date" : "After your first invoice", "invoices"],
                  ["Brain", Sparkles, null, salesDays >= 7 && hasItems ? "Checks every morning" : "After a week of sales", "brain"],
                ] as [string, typeof Home, string | null, string, Tab][]).map(([t, Icon, v, sub, to]) => (
                  <button key={t} onClick={() => open(to)} className="text-left">
                    <Card className="p-5 h-full hover:border-[#DCDCE0] dark:hover:border-white/15 transition">
                      <div className="flex items-center justify-between">
                        <span className="text-[13px] font-medium text-[#55565C] dark:text-[#A1A1AA]">{t}</span>
                        <span className="w-8 h-8 rounded-lg bg-[#F4F4F5] dark:bg-white/[0.05] text-[#9A9BA1] flex items-center justify-center"><Icon className="w-4 h-4" /></span>
                      </div>
                      <div className={cx("mt-3 text-[28px] font-semibold tracking-tight tabular-nums", !v && "text-[#D4D4D8] dark:text-white/20")}>{v ?? "—"}</div>
                      <div className="text-[12px] text-[#9A9BA1] mt-0.5 flex items-center gap-1">{sub} {v && <ChevronRight className="w-3.5 h-3.5" />}</div>
                    </Card>
                  </button>
                ))}
              </div>

              <UploadCard me={me} reload={reload} />
            </>
          )}

          {tab === "sales" && <Sales key={salesRange ? salesRange.from + salesRange.to : "sales"} range={salesRange} onImport={() => setImporting(true)} onUpload={() => open("uploads")} target={target} me={me} onConnections={() => open("connections")} reloadMe={reload} />}
          {tab === "invoices" && <Invoices onImport={() => setImporting(true)} onUpload={() => open("uploads")} target={target} me={me} onConnections={() => open("connections")} reloadMe={reload} />}
          {tab === "inventory" && <Inventory onImport={() => setImporting(true)} onUpload={() => open("uploads")} me={me} onConnections={() => open("connections")} reloadMe={reload} />}
          {tab === "brain" && <Brain ready={salesDays >= 7 && hasItems} />}
          {tab === "uploads" && <UploadCard me={me} reload={reload} big />}

          {tab === "connections" && (
            <div className="grid md:grid-cols-2 gap-4">
              <Card className="p-5 space-y-3">
                <div className="flex items-center gap-3"><span className="w-9 h-9 rounded-xl bg-[#F4F4F5] dark:bg-white/[0.05] flex items-center justify-center"><Mail className="w-4 h-4" /></span><div><div className="text-[14px] font-semibold">Gmail</div><div className="text-[12px] text-[#9A9BA1]">Reads invoice and report emails, read-only</div></div></div>
                {gmail ? (
                  <>
                    <div className="text-[13px]">Connected as <b>{gmail.account}</b>{gmail.last_sync ? ` · last checked ${gmail.last_sync}` : ""}</div>
                    {gmail.note && <div className="text-[12px] text-[#9A9BA1]">{gmail.note}</div>}
                    <div className="p-3 rounded-xl bg-[#F7F7F8] dark:bg-white/[0.03] text-[13px]">
                      <div className="text-[12px] font-medium text-[#74757B] mb-0.5">How Qilbo finds your sales reports</div>
                      {a.sales?.match && (a.sales.match.from || a.sales.match.subject) ? (
                        <span>Emails{a.sales.match.from ? <> from <b>{a.sales.match.from}</b></> : null}{a.sales.match.subject ? <> with “<b>{a.sales.match.subject}</b>” in the subject</> : null}.</span>
                      ) : <span className="text-[#74757B]">Not set yet. Show Qilbo which email is your sales report.</span>}
                      <button onClick={() => setImporting(true)} className="ml-2 text-accent font-medium">{a.sales?.match ? "Change" : "Set it"}</button>
                    </div>
                    <div className="flex gap-2">
                      <Button kind="ghost" onClick={async () => { await storeApi.gmailSync(); await reload(); }}><RefreshCw className="w-4 h-4" /> Check now</Button>
                      <Button kind="ghost" onClick={async () => { await storeApi.gmailDisconnect(); await reload(); }}>Disconnect</Button>
                    </div>
                  </>
                ) : (
                  <GmailConnect email={a.inbox?.email} distributors={(a.invoices?.distributors || []).filter((d) => d.method === "email").map((d) => d.name)}
                    available={!!me.channels.gmail_available} onConnect={() => { window.location.href = `/api/store/gmail/start?back=app&hint=${encodeURIComponent(a.inbox?.email || "")}`; }} />
                )}
              </Card>
              <Card className="p-5 space-y-3">
                <div className="flex items-center gap-3"><span className="w-9 h-9 rounded-xl bg-[#F4F4F5] dark:bg-white/[0.05] flex items-center justify-center"><Send className="w-4 h-4" /></span><div><div className="text-[14px] font-semibold">Forwarding address</div><div className="text-[12px] text-[#9A9BA1]">Works with any email provider</div></div></div>
                <div className="flex items-center gap-2"><code className="flex-1 min-w-0 truncate text-[13px] bg-[#F7F7F8] dark:bg-white/[0.04] px-3 py-2 rounded-xl">{me.channels.forward_email || "—"}</code>{me.channels.forward_email && <Copy text={me.channels.forward_email} />}</div>
              </Card>
              <Card className="p-5 space-y-3">
                <div className="flex items-center gap-3"><span className="w-9 h-9 rounded-xl bg-[#F4F4F5] dark:bg-white/[0.05] flex items-center justify-center"><Send className="w-4 h-4" /></span><div><div className="text-[14px] font-semibold">Telegram</div><div className="text-[12px] text-[#9A9BA1]">Brief, alerts, and send invoice photos</div></div></div>
                <TelegramConnect connected={!!me.channels.telegram} refresh={reload} />
              </Card>
              <Card className="p-5 space-y-3">
                <div className="flex items-center gap-3"><span className="w-9 h-9 rounded-xl bg-[#F4F4F5] dark:bg-white/[0.05] flex items-center justify-center"><Bell className="w-4 h-4" /></span><div><div className="text-[14px] font-semibold">Email alerts</div><div className="text-[12px] text-[#9A9BA1]">Morning brief by email</div></div></div>
                <div className="text-[13px]">{wantsEmail ? `To ${a.notify?.email || me.user.email} at ${fmtTime(a.notify?.brief_time)}` : "Off"}</div>
                {wantsEmail && !me.channels.email_sending && <div className="text-[12px] text-[#9A9BA1]">Email sending is being switched on. Telegram works now.</div>}
              </Card>
            </div>
          )}
        </main>
      </div>

      {importing && me.channels.gmail?.status === "connected" && (
        <GmailImport me={me} onSaved={reload} onClose={() => { setImporting(false); reload(); }} onDone={(r) => { setImporting(false); setSalesRange(r); open("sales"); reload(); }} />
      )}
      {/* mobile tabs */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#141519]/95 backdrop-blur border-t border-[#EAEAEC] dark:border-white/[0.06] flex overflow-x-auto no-scrollbar py-1.5 px-1">
        {NAV.map((n) => {
          const Icon = n.icon;
          return (
            <button key={n.id} onClick={() => open(n.id)} className={cx("flex-1 min-w-[64px] flex flex-col items-center px-2 py-1 text-[10px] font-medium", tab === n.id ? "text-accent" : "text-[#8A8B91]")}>
              <Icon className="w-[18px] h-[18px] mb-0.5" /> {n.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------- pieces ----------
function Ring({ pct }: { pct: number }) {
  const r = 22, c = 2 * Math.PI * r;
  return (
    <div className="relative w-14 h-14">
      <svg viewBox="0 0 56 56" className="w-14 h-14 -rotate-90">
        <circle cx="28" cy="28" r={r} fill="none" stroke="currentColor" className="text-[#F1F1F3] dark:text-white/[0.06]" strokeWidth="6" />
        <circle cx="28" cy="28" r={r} fill="none" stroke="#F2620F" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(pct / 100) * c} ${c}`} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[12px] font-semibold">{pct}%</span>
    </div>
  );
}
function Lane({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-4">
      <div className="w-24 shrink-0 text-[12px] font-medium text-[#9A9BA1] uppercase tracking-[0.06em] pt-2.5">{label}</div>
      <div className="flex-1 min-w-0 flex items-center flex-wrap gap-2">{children}</div>
    </div>
  );
}
function Node({ icon, title, sub, tone, small = false }: { icon?: React.ReactNode; title: string; sub?: string; tone?: "good" | "wait"; small?: boolean }) {
  return (
    <div className={cx("inline-flex items-center gap-2 rounded-xl border bg-white dark:bg-white/[0.02] max-w-full",
      small ? "px-2.5 py-1.5" : "px-3 py-2",
      tone === "good" ? "border-emerald-200 dark:border-emerald-500/30" : tone === "wait" ? "border-dashed border-[#D4D4D8] dark:border-white/15" : "border-[#EAEAEC] dark:border-white/[0.08]")}>
      {icon && <span className={cx("shrink-0", tone === "good" ? "text-emerald-600" : "text-[#74757B]")}>{icon}</span>}
      <span className="min-w-0">
        <span className={cx("block font-medium truncate", small ? "text-[12px]" : "text-[13px]")}>{title}</span>
        {sub && <span className="block text-[11px] text-[#9A9BA1] truncate">{sub}</span>}
      </span>
    </div>
  );
}
const Arrow = ({ small = false }: { small?: boolean }) => <ArrowRight className={cx("text-[#C4C4CA] shrink-0", small ? "w-3.5 h-3.5" : "w-4 h-4")} />;
const QilboMini = () => <span className="w-4 h-4 rounded-full bg-accent inline-block" />;
function salesIcon(s?: string | null) {
  const I = s === "email" ? Mail : s === "download" ? Download : s === "paper" ? Printer : s === "app" ? Smartphone : HelpCircle;
  return <I className="w-4 h-4" />;
}
function routeIcon(s: string | null | undefined, gmail: boolean) {
  const I = s === "email" ? (gmail ? Mail : Send) : s === "paper" || s === "app" ? Camera : Upload;
  return <I className="w-4 h-4" />;
}
function salesRoute(a: Answers, me: Me, gmail: boolean) {
  const s = a.sales?.source;
  if (s === "email") return gmail ? "Gmail → Qilbo (hourly)" : "Forward → Qilbo";
  if (s === "download") return "Upload here or Telegram";
  if (s === "paper") return "Photo in Telegram";
  if (s === "app") return "Share to Telegram";
  return me.channels.telegram ? "Telegram" : "We’ll set it up with you";
}

function UploadCard({ me, reload, big = false }: { me: Me; reload: () => Promise<void>; big?: boolean }) {
  const [kind, setKind] = useState<"items" | "sales" | "invoice">("items");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const send = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setMsg("");
    let ok = 0;
    for (const f of Array.from(files)) {
      const r = await storeApi.upload(f, kind);
      if (r.status === 200) ok++;
      else setMsg(r.error || "Upload failed");
    }
    setBusy(false);
    if (ok) setMsg(`${ok} file${ok > 1 ? "s" : ""} received. Qilbo is reading ${ok > 1 ? "them" : "it"} now.`);
    await reload();
  };
  const KIND_TIPS = {
    items: "Export your item list from your POS (CSV or Excel): name, barcode, price, cost, quantity.",
    sales: "Yesterday’s item sales report from your POS. Put the date in the file name if it isn’t in the report.",
    invoice: "A photo, PDF or spreadsheet of a distributor invoice.",
  };
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[13px] text-[#74757B]">Send Qilbo a file</div>
          <div className="text-[20px] font-semibold tracking-tight">Uploads</div>
        </div>
        <Segmented value={kind} onChange={setKind} options={[{ value: "items", label: "Item list" }, { value: "sales", label: "Sales report" }, { value: "invoice", label: "Invoice" }]} />
      </div>
      <div
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); send(e.dataTransfer.files); }}
        className={cx("mt-4 rounded-2xl border-2 border-dashed cursor-pointer transition flex flex-col items-center justify-center text-center px-6", big ? "py-14" : "py-9",
          over ? "border-accent bg-accent-50/50" : "border-[#E4E4E7] dark:border-white/10 hover:border-[#CFCFD4] bg-[#FAFAFB] dark:bg-white/[0.02]")}
      >
        <span className="w-11 h-11 rounded-2xl bg-white dark:bg-[#141519] border border-[#EAEAEC] dark:border-white/10 flex items-center justify-center text-accent mb-3">
          {kind === "invoice" ? <Camera className="w-5 h-5" /> : <FileSpreadsheet className="w-5 h-5" />}
        </span>
        <div className="text-[14px] font-medium">{busy ? "Uploading…" : "Drop files here or click to choose"}</div>
        <div className="text-[12px] text-[#9A9BA1] mt-1 max-w-md">{KIND_TIPS[kind]}</div>
        <input ref={input} type="file" multiple className="hidden" accept=".csv,.xlsx,.txt,.pdf,image/*" onChange={(e) => { send(e.target.files); e.target.value = ""; }} />
      </div>
      {msg && <div className="mt-3 text-[13px] text-[#3F4046] dark:text-[#D4D4D8]">{msg}</div>}
      {me.recent_files.length > 0 && (
        <div className="mt-4 divide-y divide-[#F1F1F3] dark:divide-white/[0.06]">
          {me.recent_files.map((f) => (
            <div key={f.id} className="py-2.5 flex items-center gap-3 text-[13px]">
              <span className="w-8 h-8 rounded-lg bg-[#F4F4F5] dark:bg-white/[0.05] flex items-center justify-center text-[#74757B]">{f.kind === "invoice" ? <Receipt className="w-4 h-4" /> : <FileSpreadsheet className="w-4 h-4" />}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{f.file_name}</div>
                <div className="text-[12px] text-[#9A9BA1]">{f.kind} · {f.source}{f.report_date ? ` · ${f.report_date}` : ""}</div>
              </div>
              <span className={cx("text-[11px] font-medium px-2 h-5 inline-flex items-center rounded-full",
                f.status === "processed" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400" : f.status === "failed" ? "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400" : "bg-[#F1F1F3] text-[#55565C] dark:bg-white/[0.06] dark:text-[#A1A1AA]")}>
                {f.status === "processed" ? "Read" : f.status === "failed" ? "Couldn’t read" : "Received"}
              </span>
              <a href={`/api/store/file?id=${f.id}`} target="_blank" rel="noreferrer" className="text-[12px] text-[#74757B] hover:text-accent">Open</a>
              {(f.kind === "items" || f.kind === "sales" || f.kind === "invoice") && (
                <button onClick={async () => { await fetch("/api/store/file/reprocess", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: f.id }) }); reload(); }}
                  className="text-[12px] text-[#74757B] hover:text-accent">Read again</button>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
