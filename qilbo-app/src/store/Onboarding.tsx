// The onboarding questions for a new store, one step at a time. Each step saves when the owner taps Continue,
// so they can stop and come back. The last step shows everything for a final check.
import { useEffect, useMemo, useState } from "react";
import {
  Store, Monitor, BarChart3, Truck, Mail, Bell, Target, ClipboardCheck, Check, Wine, ShoppingBasket, Cigarette, Fuel, Apple, Shuffle,
  Download, Printer, Smartphone, HelpCircle, Send, Camera, Link2, Plus, X, ChevronLeft, ArrowRight, LogOut,
} from "lucide-react";
import { QilboLogo } from "../components/ui/QilboLogo";
import { storeApi, go, type Me, type Answers, type Distributor } from "./api";
import { Card, Button, Field, Input, Choice, Chip, Segmented, Note, Copy, cx } from "./ui";
import { TelegramConnect, GmailConnect } from "./Connect";
import GmailImport from "./GmailImport";
import { SALES_SOURCES, INVOICE_METHODS, TOPICS, POS_TIPS, salesLabel, methodLabel } from "./labels";

const STEP_INFO = [
  { key: "store", title: "Your store", icon: Store },
  { key: "pos", title: "Point of sale", icon: Monitor },
  { key: "sales", title: "Daily sales report", icon: BarChart3 },
  { key: "invoices", title: "Distributors & invoices", icon: Truck },
  { key: "inbox", title: "Invoice inbox", icon: Mail },
  { key: "notify", title: "Notifications", icon: Bell },
  { key: "goals", title: "Goals", icon: Target },
  { key: "review", title: "Review", icon: ClipboardCheck },
] as const;

const TYPE_ICONS: Record<string, typeof Store> = {
  "Liquor store": Wine, "Convenience store": ShoppingBasket, "Smoke & vape shop": Cigarette, "Gas station": Fuel, "Grocery / market": Apple, Mixed: Shuffle,
};
const SOURCE_ICONS: Record<string, typeof Store> = { email: Mail, download: Download, paper: Printer, app: Smartphone, not_sure: HelpCircle };

const isGmail = (e?: string) => /@(gmail|googlemail)\.com$/i.test(e || "");
const usesEmail = (a: Answers) => a.sales?.source === "email" || (a.invoices?.distributors || []).some((d) => d.method === "email");
const usesPaper = (a: Answers) => a.sales?.source === "paper" || (a.invoices?.distributors || []).some((d) => d.method === "paper");

export default function Onboarding({ me, reload }: { me: Me; reload: () => Promise<void> }) {
  const [a, setA] = useState<Answers>(() => withDefaults(me));
  const [step, setStep] = useState(() => Math.min(me.onboarding.step || 0, STEP_INFO.length - 1));
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [customDist, setCustomDist] = useState("");
  const gmailFlag = useMemo(() => new URLSearchParams(window.location.search).get("gmail"), []);
  const [importing, setImporting] = useState(gmailFlag === "connected");
  const [imported, setImported] = useState<{ from: string; to: string } | null>(null);

  // back from Google: jump to the inbox step and refresh the connection
  useEffect(() => {
    if (gmailFlag) {
      setStep(4);
      window.history.replaceState({}, "", "/start/onboarding");
    }
  }, [gmailFlag]);

  // first time on the inbox step: start from the email they already gave us
  useEffect(() => {
    if (STEP_INFO[step].key !== "inbox" || a.inbox?.email) return;
    const email = a.sales?.email || me.user.email || "";
    setA((p) => ({ ...p, inbox: { email, provider: isGmail(email) ? "gmail" : "other", choice: isGmail(email) ? "connect" : "forward", ...p.inbox } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const up = <K extends keyof Answers>(k: K, v: Partial<NonNullable<Answers[K]>>) => setA((p) => ({ ...p, [k]: { ...(p[k] || {}), ...v } }));
  const info = STEP_INFO[step];
  const valid = validate(step, a);

  const next = async () => {
    if (valid !== true) { setErrors([valid]); return; }
    setErrors([]);
    setBusy(true);
    if (info.key === "review") {
      const r = await storeApi.finish();
      setBusy(false);
      if (r.status === 200) { await reload(); go("/start/app"); }
      else setErrors(r.errors || ["Couldn’t finish. Try again."]);
      return;
    }
    const r = await storeApi.save({ [info.key]: a[info.key as keyof Answers] } as Answers, step + 1);
    setBusy(false);
    if (r.status !== 200) { setErrors(r.errors || [r.error || "Couldn’t save. Check your connection."]); return; }
    setStep(step + 1);
    window.scrollTo({ top: 0 });
  };

  const dists = a.invoices?.distributors || [];
  const setDists = (list: Distributor[]) => up("invoices", { distributors: list });
  const toggleDist = (name: string) =>
    setDists(dists.some((d) => d.name === name) ? dists.filter((d) => d.name !== name) : [...dists, { name, method: "paper" }]);

  return (
    <div className="qd min-h-screen bg-[#F5F5F7] dark:bg-[#0E0F12] text-ink dark:text-white">
      {/* top bar */}
      <header className="h-16 px-5 lg:px-8 flex items-center justify-between border-b border-[#EAEAEC] dark:border-white/[0.06] bg-white/80 dark:bg-[#141519]/80 backdrop-blur sticky top-0 z-20">
        <div className="flex items-center gap-2.5">
          <QilboLogo layout="icon" showTagline={false} size="sm" />
          <div className="leading-tight">
            <div className="text-[14px] font-semibold">{a.store?.name || me.store.name}</div>
            <div className="text-[12px] text-[#8A8B91]">Setting up Qilbo · {me.store.code}</div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline text-[12px] text-[#8A8B91]">Saved as you go</span>
          <button onClick={async () => { await storeApi.logout(); go("/start/login"); }} title="Sign out" className="w-9 h-9 rounded-xl border border-[#EAEAEC] dark:border-white/10 flex items-center justify-center text-[#8A8B91] hover:text-ink">
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>
      {/* progress (mobile) */}
      <div className="lg:hidden h-1 bg-[#EAEAEC] dark:bg-white/[0.06]"><div className="h-full bg-accent transition-all" style={{ width: `${((step + 1) / STEP_INFO.length) * 100}%` }} /></div>

      <div className="max-w-[1080px] mx-auto px-4 sm:px-6 py-6 lg:py-10 grid lg:grid-cols-[240px_1fr] gap-8">
        {/* steps rail */}
        <nav className="hidden lg:block">
          <ol className="space-y-1 sticky top-24">
            {STEP_INFO.map((s, i) => {
              const Icon = s.icon;
              const done = i < step, current = i === step;
              return (
                <li key={s.key}>
                  <button
                    onClick={() => i <= Math.max(step, me.onboarding.step) && setStep(i)}
                    className={cx("w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] transition text-left",
                      current ? "bg-white dark:bg-[#141519] border border-[#EAEAEC] dark:border-white/[0.07] font-semibold" : "border border-transparent",
                      done ? "text-[#3F4046] dark:text-[#D4D4D8]" : current ? "text-ink dark:text-white" : "text-[#9A9BA1]")}
                  >
                    <span className={cx("w-7 h-7 rounded-full flex items-center justify-center shrink-0",
                      done ? "bg-emerald-500 text-white" : current ? "bg-accent text-white" : "bg-[#EDEDF0] dark:bg-white/[0.06] text-[#9A9BA1]")}>
                      {done ? <Check className="w-3.5 h-3.5" strokeWidth={3} /> : <Icon className="w-3.5 h-3.5" />}
                    </span>
                    {s.title}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <main className="min-w-0">
          <div className="text-[12px] font-medium text-accent mb-2">Step {step + 1} of {STEP_INFO.length}</div>
          <Card className="p-5 sm:p-8">
            {/* ---------- 1. Store ---------- */}
            {info.key === "store" && (
              <Q title="Tell us about your store" sub="So your brief and your prices fit your kind of store.">
                <Field label="Store name"><Input value={a.store?.name || ""} onChange={(e) => up("store", { name: e.target.value })} /></Field>
                <div>
                  <Label>What kind of store is it?</Label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {me.options.store_types.map((t) => {
                      const Icon = TYPE_ICONS[t] || Store;
                      return <Choice key={t} compact selected={a.store?.type === t} onClick={() => up("store", { type: t })} icon={<Icon className="w-4 h-4" />} title={t} />;
                    })}
                  </div>
                </div>
                <Field label="Street address"><Input value={a.store?.address || ""} onChange={(e) => up("store", { address: e.target.value })} autoComplete="street-address" /></Field>
                <div className="grid grid-cols-[1fr_80px_110px] gap-3">
                  <Field label="City"><Input value={a.store?.city || ""} onChange={(e) => up("store", { city: e.target.value })} /></Field>
                  <Field label="State"><Input maxLength={2} value={a.store?.state || ""} onChange={(e) => up("store", { state: e.target.value.toUpperCase() })} placeholder="FL" /></Field>
                  <Field label="ZIP"><Input inputMode="numeric" value={a.store?.zip || ""} onChange={(e) => up("store", { zip: e.target.value })} /></Field>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <Field label="Registers"><Input type="number" min={1} max={20} value={a.store?.registers || 1} onChange={(e) => up("store", { registers: Number(e.target.value) })} /></Field>
                  <Field label="Opens"><Input type="time" value={a.store?.open || "09:00"} onChange={(e) => up("store", { open: e.target.value })} /></Field>
                  <Field label="Closes"><Input type="time" value={a.store?.close || "22:00"} onChange={(e) => up("store", { close: e.target.value })} /></Field>
                </div>
              </Q>
            )}

            {/* ---------- 2. POS ---------- */}
            {info.key === "pos" && (
              <Q title="Which POS (register system) do you use?" sub="Qilbo reads the reports your POS already makes. Nothing to install on the register.">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {me.options.pos.map((p) => (
                    <Choice key={p} compact selected={a.pos?.name === p} onClick={() => up("pos", { name: p })} icon={<Monitor className="w-4 h-4" />} title={p} />
                  ))}
                </div>
                {a.pos?.name === "Other" && <Field label="Which one?"><Input value={a.pos?.other || ""} onChange={(e) => up("pos", { other: e.target.value })} placeholder="POS name" /></Field>}
                {a.pos?.name && POS_TIPS[a.pos.name] && <Note icon={<Monitor className="w-4 h-4 text-accent" />}>{POS_TIPS[a.pos.name]}</Note>}
                {a.pos?.name && a.pos.name !== "No POS (cash register)" && (
                  <div className="grid sm:grid-cols-2 gap-5">
                    <div>
                      <Label>Can you log into your POS back office on a computer?</Label>
                      <Segmented value={a.pos?.back_office} onChange={(v) => up("pos", { back_office: v })} options={YNS} />
                    </div>
                    <div>
                      <Label>Can it export your item list (CSV or Excel)?</Label>
                      <Segmented value={a.pos?.export_items} onChange={(v) => up("pos", { export_items: v })} options={YNS} />
                    </div>
                  </div>
                )}
              </Q>
            )}

            {/* ---------- 3. Daily sales ---------- */}
            {info.key === "sales" && (
              <Q title="Where do you get your daily sales report?" sub="This is how Qilbo learns what sold each day.">
                <div className="grid sm:grid-cols-2 gap-2.5">
                  {SALES_SOURCES.map((s) => {
                    const Icon = SOURCE_ICONS[s.value];
                    return <Choice key={s.value} selected={a.sales?.source === s.value} onClick={() => up("sales", { source: s.value })} icon={<Icon className="w-4 h-4" />} title={s.title} sub={s.sub} />;
                  })}
                </div>
                {a.sales?.source === "email" && (
                  <>
                    <Field label="Which email address gets the report?" hint="We’ll pick it up from there in the next steps.">
                      <Input type="email" value={a.sales?.email || ""} onChange={(e) => up("sales", { email: e.target.value })} placeholder="you@gmail.com" />
                    </Field>
                  </>
                )}
                {a.sales?.source === "download" && <Note icon={<Download className="w-4 h-4 text-accent" />}>Each morning, download yesterday’s <b>item sales</b> report and drop it in your Qilbo dashboard (or send it to the Qilbo bot on Telegram). Even better: most POS can email it automatically, and then you don’t have to do anything.</Note>}
                {a.sales?.source === "paper" && <Note icon={<Camera className="w-4 h-4 text-accent" />}>Snap a photo of the end-of-day slip each night and send it to the Qilbo bot on Telegram. To get item-level advice (which bottles sell), an item sales export from your POS is best when you can.</Note>}
                {a.sales?.source === "app" && <Note icon={<Smartphone className="w-4 h-4 text-accent" />}>Most POS apps can share or email the daily report. Share it to the Qilbo bot on Telegram, or set it to email you and connect that email next.</Note>}
                {a.sales?.source === "not_sure" && <Note icon={<HelpCircle className="w-4 h-4 text-accent" />}>No problem. The Qilbo team will help you find it on a quick call.</Note>}
              </Q>
            )}

            {/* ---------- 4. Distributors & invoices ---------- */}
            {info.key === "invoices" && (
              <Q title="Who delivers to you, and how do their invoices come?" sub="Pick your distributors, then tell us paper, email or online portal for each.">
                <div className="flex flex-wrap gap-2">
                  {me.options.distributors.filter((d) => d !== "Other").map((d) => (
                    <Chip key={d} selected={dists.some((x) => x.name === d)} onClick={() => toggleDist(d)}>{d}</Chip>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Input value={customDist} onChange={(e) => setCustomDist(e.target.value)} placeholder="Another distributor or vendor" onKeyDown={(e) => { if (e.key === "Enter" && customDist.trim()) { e.preventDefault(); toggleDist(customDist.trim()); setCustomDist(""); } }} />
                  <Button kind="ghost" onClick={() => { if (customDist.trim()) { toggleDist(customDist.trim()); setCustomDist(""); } }}><Plus className="w-4 h-4" /> Add</Button>
                </div>
                {dists.length > 0 && (
                  <div className="rounded-2xl border border-[#EAEAEC] dark:border-white/[0.07] divide-y divide-[#F1F1F3] dark:divide-white/[0.06]">
                    {dists.map((d, i) => (
                      <div key={d.name} className="p-3.5 sm:px-4 space-y-2.5">
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-2">
                          <span className="w-8 h-8 rounded-lg bg-[#F4F4F5] dark:bg-white/[0.05] flex items-center justify-center text-[#74757B] shrink-0"><Truck className="w-4 h-4" /></span>
                          <span className="text-[14px] font-medium flex-1 min-w-0 truncate">{d.name}</span>
                          <button onClick={() => setDists(dists.filter((_, j) => j !== i))} className="sm:order-last w-7 h-7 rounded-lg text-[#9A9BA1] hover:text-rose-600 flex items-center justify-center shrink-0"><X className="w-4 h-4" /></button>
                          <div className="w-full sm:w-auto"><Segmented full value={d.method} onChange={(v) => setDists(dists.map((x, j) => (j === i ? { ...x, method: v } : x)))} options={INVOICE_METHODS.map((m) => ({ value: m.value, label: m.label }))} /></div>
                        </div>
                        {d.method === "email" && (
                          <Input type="email" value={d.email || ""} onChange={(e) => setDists(dists.map((x, j) => (j === i ? { ...x, email: e.target.value } : x)))} placeholder="Sender’s email, if you know it (helps Qilbo find them)" className="sm:ml-11 sm:w-[calc(100%-2.75rem)]" />
                        )}
                        {d.method === "portal" && (
                          <Input value={d.portal || ""} onChange={(e) => setDists(dists.map((x, j) => (j === i ? { ...x, portal: e.target.value } : x)))} placeholder="Portal name (e.g. Proof, Breakthru Now, BEES, SipMarket)" className="sm:ml-11 sm:w-[calc(100%-2.75rem)]" />
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {usesPaper(a) && <Note icon={<Camera className="w-4 h-4 text-accent" />}><b>Paper invoices:</b> take a photo when the truck comes and send it to the Qilbo bot, or upload it in your dashboard. Qilbo reads every line for you.</Note>}
                {dists.some((d) => d.method === "portal") && <Note icon={<Link2 className="w-4 h-4 text-accent" />}><b>Online portals:</b> most can email the invoice to you. Turn that on and Qilbo picks it up from your inbox; or download the PDF and upload it.</Note>}
              </Q>
            )}

            {/* ---------- 5. Inbox ---------- */}
            {info.key === "inbox" && (
              <Q
                title={usesEmail(a) ? "Let Qilbo read your invoice emails" : "Your Qilbo inbox"}
                sub={usesEmail(a) ? "Invoices and sales reports that land in your email get picked up automatically." : "You told us nothing comes by email, so this step is optional. Here’s your address in case that changes."}
              >
                {gmailFlag === "connected" && <Note tone="good" icon={<Check className="w-4 h-4" />}>Gmail connected{me.channels.gmail?.account ? ` (${me.channels.gmail.account})` : ""}. Qilbo checks it every hour.{imported ? " Your past sales reports are in, and you’ll see them on your dashboard when you finish." : <> <button type="button" className="underline font-medium" onClick={() => setImporting(true)}>Bring in past sales reports</button></>}</Note>}
                {importing && me.channels.gmail?.status === "connected" && (
                  <GmailImport me={me} onClose={() => setImporting(false)} onDone={(r) => { setImported(r); setImporting(false); }} />
                )}
                {gmailFlag === "error" && <Note tone="warn">Gmail didn’t connect. Try again, or use your forwarding address below.</Note>}
                {usesEmail(a) && (
                  <>
                    <Field label="Which email do invoices and reports go to?">
                      <Input type="email" value={a.inbox?.email || ""} onChange={(e) => up("inbox", { email: e.target.value, provider: isGmail(e.target.value) ? "gmail" : "other" })} placeholder="you@gmail.com" />
                    </Field>
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      <Choice
                        selected={a.inbox?.choice === "connect"}
                        onClick={() => up("inbox", { choice: "connect" })}
                        icon={<GmailIcon />}
                        title="Connect Gmail"
                        sub="Sign in with Google. Qilbo only reads invoice and report emails."
                      />
                      <Choice selected={a.inbox?.choice === "forward"} onClick={() => up("inbox", { choice: "forward" })} icon={<Send className="w-4 h-4" />} title="Forward to Qilbo" sub="Works with any email (Outlook, Yahoo, Gmail)." />
                    </div>
                    {a.inbox?.choice === "connect" && (
                      <GmailConnect
                        email={a.inbox?.email}
                        distributors={(a.invoices?.distributors || []).filter((d) => d.method === "email").map((d) => d.name)}
                        account={me.channels.gmail?.status === "connected" ? me.channels.gmail.account : null}
                        available={!!me.channels.gmail_available}
                        onConnect={async () => { await storeApi.save({ inbox: a.inbox }, step); window.location.href = `/api/store/gmail/start?back=onboarding&hint=${encodeURIComponent(a.inbox?.email || "")}`; }}
                      />
                    )}
                  </>
                )}
                <ForwardBox address={me.channels.forward_email} showSteps={!usesEmail(a) || a.inbox?.choice !== "connect"} gmail={isGmail(a.inbox?.email)} />
              </Q>
            )}

            {/* ---------- 6. Notifications ---------- */}
            {info.key === "notify" && (
              <Q title="How do you want to hear from Qilbo?" sub="Pick one or both. Short messages only, no spam.">
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <Choice selected={!!a.notify?.channels?.includes("telegram")} onClick={() => toggleChannel(a, up, "telegram")} icon={<Send className="w-4 h-4" />} title="Telegram" sub="Messages with Done / Skip buttons. Send invoice photos back." />
                  <Choice selected={!!a.notify?.channels?.includes("email")} onClick={() => toggleChannel(a, up, "email")} icon={<Mail className="w-4 h-4" />} title="Email" sub="The morning brief in your inbox." />
                </div>
                {a.notify?.channels?.includes("telegram") && <TelegramConnect connected={!!me.channels.telegram} refresh={reload} />}
                {a.notify?.channels?.includes("email") && (
                  <Field label="Send email to"><Input type="email" value={a.notify?.email || ""} onChange={(e) => up("notify", { email: e.target.value })} /></Field>
                )}
                <div>
                  <Label>What should Qilbo tell you about?</Label>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {me.options.topics.map((t) => (
                      <Choice key={t} compact selected={!!a.notify?.topics?.includes(t)} onClick={() => up("notify", { topics: toggle(a.notify?.topics, t) })} title={TOPICS[t]?.title || t} sub={TOPICS[t]?.sub} />
                    ))}
                  </div>
                </div>
                <Field label="Morning brief time" className="max-w-[220px]">
                  <select value={a.notify?.brief_time || "08:00"} onChange={(e) => up("notify", { brief_time: e.target.value })} className="w-full h-10 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-white dark:bg-white/[0.03] text-[14px]">
                    {["06:00", "07:00", "08:00", "09:00", "10:00", "11:00"].map((t) => <option key={t} value={t}>{fmtTime(t)}</option>)}
                  </select>
                </Field>
              </Q>
            )}

            {/* ---------- 7. Goals ---------- */}
            {info.key === "goals" && (
              <Q title="What margin do you aim for?" sub="Qilbo warns you when an item sells under these. You can change them any time.">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {(["spirits", "beer", "wine", "other"] as const).map((k) => (
                    <Field key={k} label={k === "other" ? "Everything else" : k[0].toUpperCase() + k.slice(1)}>
                      <div className="relative">
                        <Input type="number" min={5} max={80} value={a.goals?.[k] ?? ""} onChange={(e) => up("goals", { [k]: Number(e.target.value) })} className="pr-8" />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-[#9A9BA1]">%</span>
                      </div>
                    </Field>
                  ))}
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Lottery commission" hint="What the lottery pays you on ticket and scratch-off sales. Counted as your lottery profit.">
                    <div className="relative w-40">
                      <Input type="number" min={0} max={20} step={0.1} value={a.goals?.lottery ?? 4} onChange={(e) => up("goals", { lottery: Number(e.target.value) })} className="pr-8" />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-[#9A9BA1]">%</span>
                    </div>
                  </Field>
                  <Field label="Usual margin on tobacco rung on a key (optional)" hint="For tobacco sold with an open key (no barcode, no cost). Leave empty if you don’t know it.">
                    <div className="relative w-40">
                      <Input type="number" min={0} max={80} step={0.5} value={a.goals?.tobacco ?? ""} onChange={(e) => up("goals", { tobacco: e.target.value === "" ? undefined : Number(e.target.value) })} className="pr-8" />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-[#9A9BA1]">%</span>
                    </div>
                  </Field>
                </div>
                <div>
                  <Label>What gives you the most headaches? <span className="text-[#9A9BA1] font-normal">(pick any)</span></Label>
                  <div className="flex flex-wrap gap-2">
                    {me.options.problems.map((p) => <Chip key={p} selected={!!a.goals?.problems?.includes(p)} onClick={() => up("goals", { problems: toggle(a.goals?.problems, p) })}>{p}</Chip>)}
                  </div>
                </div>
                <Field label="Anything else we should know? (optional)">
                  <textarea value={a.goals?.notes || ""} onChange={(e) => up("goals", { notes: e.target.value })} rows={3} className="w-full px-3 py-2.5 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-white dark:bg-white/[0.03] text-[14px] focus:outline-none focus:border-[#F7A46E]" />
                </Field>
              </Q>
            )}

            {/* ---------- 8. Review ---------- */}
            {info.key === "review" && (
              <Q title="All set? Check your answers" sub="Tap Edit to change anything. You can also change these later in Settings.">
                <Review a={a} me={me} onEdit={setStep} />
              </Q>
            )}

            {errors.length > 0 && <div className="mt-5 p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[13px]">{errors.join(" ")}</div>}

            <div className="mt-8 pt-5 border-t border-[#F1F1F3] dark:border-white/[0.06] flex items-center justify-between gap-3">
              <Button kind="ghost" onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0}><ChevronLeft className="w-4 h-4" /> Back</Button>
              <div className="flex items-center gap-3">
                {info.key === "inbox" && !usesEmail(a) && <span className="hidden sm:inline text-[12px] text-[#9A9BA1]">Optional</span>}
                <Button onClick={next} disabled={busy}>
                  {busy ? "Saving…" : info.key === "review" ? "Finish setup" : "Continue"} {!busy && <ArrowRight className="w-4 h-4" />}
                </Button>
              </div>
            </div>
          </Card>
        </main>
      </div>
    </div>
  );
}

// ---------- pieces ----------
const YNS = [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }, { value: "not_sure", label: "Not sure" }];
const toggle = (list: string[] | undefined, v: string) => ((list || []).includes(v) ? (list || []).filter((x) => x !== v) : [...(list || []), v]);
const fmtTime = (t: string) => { const h = Number(t.slice(0, 2)); return `${h > 12 ? h - 12 : h}:00 ${h >= 12 ? "PM" : "AM"}`; };
function toggleChannel(a: Answers, up: (k: "notify", v: Partial<NonNullable<Answers["notify"]>>) => void, c: string) {
  up("notify", { channels: toggle(a.notify?.channels, c) });
}

function Q({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div>
      <h1 className="text-[22px] sm:text-[24px] font-semibold tracking-tight">{title}</h1>
      {sub && <p className="text-[14px] text-[#74757B] mt-1.5">{sub}</p>}
      <div className="mt-6 space-y-5">{children}</div>
    </div>
  );
}
function Label({ children }: { children: React.ReactNode }) {
  return <div className="text-[13px] font-medium text-[#3F4046] dark:text-[#D4D4D8] mb-2">{children}</div>;
}

function GmailIcon({ white = false }: { white?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden>
      <path fill={white ? "#fff" : "#EA4335"} d="M2 6.5 12 13l10-6.5V18a2 2 0 0 1-2 2h-2V10.2L12 14.5 6 10.2V20H4a2 2 0 0 1-2-2V6.5Z" />
      <path fill={white ? "#fff" : "#C5221F"} d="M22 6a2 2 0 0 0-3.2-1.6L12 9 5.2 4.4A2 2 0 0 0 2 6v.5L12 13l10-6.5V6Z" opacity=".85" />
    </svg>
  );
}

function ForwardBox({ address, showSteps, gmail }: { address: string; showSteps: boolean; gmail: boolean }) {
  if (!address) return null;
  return (
    <div className="rounded-2xl border border-[#EAEAEC] dark:border-white/[0.07] p-4 space-y-3">
      <div className="text-[13px] text-[#74757B]">Your store’s Qilbo address</div>
      <div className="flex items-center gap-3">
        <code className="flex-1 min-w-0 truncate text-[14px] font-medium text-ink dark:text-white bg-[#F7F7F8] dark:bg-white/[0.04] px-3 py-2 rounded-xl">{address}</code>
        <Copy text={address} />
      </div>
      {showSteps && (
        <ol className="text-[13px] text-[#55565C] dark:text-[#A1A1AA] space-y-1.5 list-decimal pl-5">
          <li>Ask each distributor to add this address to their invoice emails, <b>or</b></li>
          {gmail ? (
            <li>In Gmail: Settings → <b>Forwarding and POP/IMAP</b> → Add a forwarding address, then make a filter for invoices that forwards to it.</li>
          ) : (
            <li>In your email: make a rule that forwards emails with “invoice” or your POS report to this address.</li>
          )}
          <li>Or just forward any invoice email to it by hand.</li>
        </ol>
      )}
    </div>
  );
}

function Review({ a, me, onEdit }: { a: Answers; me: Me; onEdit: (i: number) => void }) {
  const rows: { step: number; title: string; lines: React.ReactNode[] }[] = [
    { step: 0, title: "Store", lines: [a.store?.name, [a.store?.type, `${a.store?.registers || 1} register(s)`].filter(Boolean).join(" · "), [a.store?.address, a.store?.city, a.store?.state, a.store?.zip].filter(Boolean).join(", ")] },
    { step: 1, title: "POS", lines: [a.pos?.name === "Other" ? a.pos?.other || "Other" : a.pos?.name || "Not answered"] },
    { step: 2, title: "Daily sales report", lines: [salesLabel(a.sales?.source), a.sales?.email] },
    { step: 3, title: "Invoices", lines: (a.invoices?.distributors || []).length ? (a.invoices?.distributors || []).map((d) => `${d.name}: ${methodLabel(d.method)}${d.portal ? ` (${d.portal})` : ""}`) : ["No distributors picked"] },
    { step: 4, title: "Invoice inbox", lines: usesEmail(a) ? [a.inbox?.email || "No email given", a.inbox?.choice === "connect" ? (me.channels.gmail?.status === "connected" ? `Gmail connected (${me.channels.gmail.account})` : "Connect Gmail (not finished)") : a.inbox?.choice === "forward" ? `Forward to ${me.channels.forward_email}` : "Decide later"] : ["Nothing by email"] },
    { step: 5, title: "Notifications", lines: [(a.notify?.channels || []).map((c) => (c === "telegram" ? `Telegram${me.channels.telegram ? " ✓" : " (not linked yet)"}` : `Email to ${a.notify?.email || me.user.email}`)).join(" + ") || "None picked", `Morning brief at ${fmtTime(a.notify?.brief_time || "08:00")}`, (a.notify?.topics || []).map((t) => TOPICS[t]?.title).join(", ")] },
    { step: 6, title: "Margin goals", lines: [`Spirits ${a.goals?.spirits ?? 35}% · Beer ${a.goals?.beer ?? 20}% · Wine ${a.goals?.wine ?? 30}% · Other ${a.goals?.other ?? 30}% · Lottery commission ${a.goals?.lottery ?? 4}%`, (a.goals?.problems || []).join(" · ")] },
  ];
  return (
    <div className="rounded-2xl border border-[#EAEAEC] dark:border-white/[0.07] divide-y divide-[#F1F1F3] dark:divide-white/[0.06]">
      {rows.map((r) => (
        <div key={r.title} className="p-4 flex gap-4">
          <div className="w-36 shrink-0 text-[13px] text-[#74757B]">{r.title}</div>
          <div className="flex-1 min-w-0 text-[14px] space-y-0.5">{r.lines.filter(Boolean).map((l, i) => <div key={i} className={i ? "text-[13px] text-[#74757B]" : "text-ink dark:text-white"}>{l}</div>)}</div>
          <button onClick={() => onEdit(r.step)} className="text-[13px] font-medium text-accent hover:underline self-start">Edit</button>
        </div>
      ))}
    </div>
  );
}

function withDefaults(me: Me): Answers {
  const a = me.onboarding.answers || {};
  return {
    ...a,
    store: { registers: 1, open: "09:00", close: "22:00", ...a.store, name: a.store?.name || me.store.name },
    notify: { channels: ["telegram"], topics: ["morning_brief", "low_stock", "price_changes", "invoices_read"], brief_time: "08:00", email: me.user.email, ...a.notify },
    goals: { spirits: 35, beer: 20, wine: 30, other: 30, lottery: 4, problems: [], ...a.goals },
    invoices: { distributors: [], ...a.invoices },
  };
}

function validate(step: number, a: Answers): true | string {
  switch (STEP_INFO[step].key) {
    case "store":
      if (!a.store?.name) return "Add your store’s name.";
      if (!a.store?.type) return "Pick what kind of store it is.";
      if (!a.store?.city || !/^[A-Za-z]{2}$/.test(a.store?.state || "")) return "Add your city and 2-letter state.";
      return true;
    case "pos":
      if (!a.pos?.name) return "Pick your POS.";
      if (a.pos.name === "Other" && !a.pos.other) return "Tell us which POS.";
      return true;
    case "sales":
      if (!a.sales?.source) return "Pick where you get your daily sales.";
      if (a.sales.source === "email" && !/@/.test(a.sales.email || "")) return "Add the email that gets the report.";
      return true;
    case "invoices":
      return (a.invoices?.distributors || []).length ? true : "Pick at least one distributor.";
    case "inbox":
      if (!usesEmail(a)) return true;
      if (!/@/.test(a.inbox?.email || "")) return "Add the email your invoices go to.";
      if (!a.inbox?.choice) return "Pick Connect Gmail or Forward.";
      return true;
    case "notify":
      if (!(a.notify?.channels || []).length) return "Pick Telegram, email or both.";
      if (a.notify?.channels?.includes("email") && !/@/.test(a.notify?.email || "")) return "Add the email for your brief.";
      return true;
    default:
      return true;
  }
}
