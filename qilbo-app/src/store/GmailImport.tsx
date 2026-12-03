// Right after Gmail connects: "Which dates of sales reports should Qilbo bring in?" Then it finds them and reads them
// in small batches, showing each day as it lands, and ends with what came in and which days are missing.
import { useEffect, useRef, useState } from "react";
import { CalendarRange, Check, Loader2, Mail, X, AlertTriangle, BarChart3 } from "lucide-react";
import { storeApi, type Me, type ReportMatch, type GmailSample } from "./api";
import { Button, Chip, cx } from "./ui";

const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const t = new Date(s + "T12:00:00"); t.setDate(t.getDate() + n); return iso(t); };
const nice = (s: string, year = true) => new Date(s + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) });
const daysIn = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;

type Preset = "30" | "90" | "ytd" | "365" | "custom";
// "your POS (Clover)": the POS the owner picked at the start of setup
export const posLabel = (pos?: string | null) => (pos && pos !== "Other" && pos !== "Not sure" ? `your POS (${pos})` : "your POS");

export default function GmailImport({ me, onClose, onDone, onSaved, startAt = "find" }: { me: Me; onClose: () => void; onDone: (range: { from: string; to: string }) => void; onSaved?: () => void; startAt?: "find" | "dates" }) {
  const today = iso(new Date());
  const yesterday = addDays(today, -1);
  const [preset, setPreset] = useState<Preset>("90");
  const [from, setFrom] = useState(addDays(yesterday, -89));
  const [to, setTo] = useState(yesterday);
  const [phase, setPhase] = useState<"find" | "pick" | "scan" | "read" | "done" | "error">(startAt === "dates" && me.onboarding.answers.sales?.match ? "pick" : "find");
  const saved = me.onboarding.answers.sales?.match;
  const [match, setMatch] = useState<ReportMatch>({ from: saved?.from || "", subject: saved?.subject || "" });
  const [samples, setSamples] = useState<GmailSample[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [total, setTotal] = useState(0);
  const [doneN, setDoneN] = useState(0);
  const [days, setDays] = useState<string[]>([]);
  const [already, setAlready] = useState<string[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [missing, setMissing] = useState<string[] | null>(null);
  const [firstDay, setFirstDay] = useState<string | null>(null);
  const stop = useRef(false);
  const account = me.channels.gmail?.account || "your Gmail";
  const pos = posLabel(me.onboarding.answers.pos?.name || me.store.pos);
  const okMatch = !!(match.from.trim() || match.subject.trim());
  const rule = (
    <>
      {match.from ? <>from <b>{match.from}</b></> : null}
      {match.from && match.subject ? " with " : null}
      {match.subject ? <>“<b>{match.subject}</b>” in the subject</> : null}
    </>
  );

  // recent emails that look like reports, so the owner can point at the right one
  useEffect(() => {
    if (phase !== "find" || samples) return;
    storeApi.gmailSamples().then((r) => {
      const list = r.samples || [];
      setSamples(list);
      const same = list.find((x) => saved && x.email === saved.from && x.pattern.toLowerCase() === (saved.subject || "").toLowerCase());
      if (same) setPicked(same.id);
      else if (!saved && list.length) { setPicked(list[0].id); setMatch({ from: list[0].email, subject: list[0].pattern }); }
    }).catch(() => setSamples([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const choose = (p: Preset) => {
    setPreset(p);
    if (p === "30") { setFrom(addDays(yesterday, -29)); setTo(yesterday); }
    if (p === "90") { setFrom(addDays(yesterday, -89)); setTo(yesterday); }
    if (p === "365") { setFrom(addDays(yesterday, -364)); setTo(yesterday); }
    if (p === "ytd") { setFrom(`${today.slice(0, 4)}-01-01`); setTo(yesterday); }
  };
  useEffect(() => () => { stop.current = true; }, []);

  const run = async () => {
    stop.current = false;
    setPhase("scan"); setErr(""); setDays([]); setAlready([]); setSkipped(0); setDoneN(0); setMissing(null);
    const s = await storeApi.importScan(from, to, match);
    onSaved?.();
    if (s.status && s.status >= 400) { setErr(s.error || "Couldn’t search your Gmail."); setPhase("error"); return; }
    const ids = s.ids || [];
    setTotal(ids.length);
    setPhase("read");
    const got = new Set<string>(), had = new Set<string>();
    for (let i = 0; i < ids.length && !stop.current; i += 5) {
      const b = await storeApi.importBatch(from, to, ids.slice(i, i + 5), match);
      if (b.status && b.status >= 400) { setErr(b.error || "Reading stopped. Try again."); setPhase("error"); return; }
      for (const r of b.results || []) {
        if (r.skipped || r.error || !r.date) { setSkipped((n) => n + 1); continue; }
        if (r.files.some((f) => f.saved)) got.add(r.date);
        else if (r.files.some((f) => f.status === "already")) had.add(r.date);
      }
      setDays([...got].sort());
      setAlready([...had].filter((d) => !got.has(d)).sort());
      setDoneN(Math.min(ids.length, i + 5));
    }
    // which days in the range still have no sales
    const v = await storeApi.sales(from, to);
    if (v && !v.empty && v.daily) {
      const have = v.daily.filter((d) => d.has).map((d) => d.d);
      setFirstDay(have[0] || null);
      // gaps only between the first and last day that has a report; before that, the reports just start later
      setMissing(v.daily.filter((d) => !d.has && have.length && d.d > have[0] && d.d < have[have.length - 1]).map((d) => d.d));
    }
    else setMissing(null);
    setPhase("done");
  };

  const pctDone = total ? Math.round((doneN / total) * 100) : 0;
  const haveDays = days.length + already.length;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/40" onClick={phase === "read" || phase === "scan" ? undefined : onClose} />
      <div className="relative w-full sm:max-w-[560px] max-h-[92vh] overflow-y-auto bg-white dark:bg-[#141519] rounded-t-3xl sm:rounded-3xl shadow-2xl">
        <div className="px-6 pt-6 pb-4 flex items-start gap-3">
          <span className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0"><Check className="w-5 h-5" strokeWidth={2.5} /></span>
          <div className="flex-1 min-w-0">
            <div className="text-[12px] text-emerald-700 dark:text-emerald-400 font-medium">Gmail connected · {account}</div>
            <h2 className="text-[19px] font-semibold tracking-tight mt-0.5">
              {phase === "done" ? (haveDays ? "Your sales are in" : "No reports found for those dates") : phase === "find" ? "Which emails are your sales reports?" : "Which dates do you want?"}
            </h2>
          </div>
          {phase !== "read" && phase !== "scan" && <button onClick={onClose} className="p-2 -m-1 rounded-lg hover:bg-[#F4F4F5] dark:hover:bg-white/[0.05]" aria-label="Close"><X className="w-4 h-4" /></button>}
        </div>

        {phase === "find" && (
          <div className="px-6 pb-6 space-y-4">
            <p className="text-[14px] text-[#55565C] dark:text-[#A1A1AA] leading-relaxed">
              Each day, {pos} emails you a sales report. Show Qilbo which email that is, so it reads <b>only those</b> and nothing else in your inbox.
            </p>
            <div>
              <div className="text-[12px] font-medium text-[#55565C] dark:text-[#A1A1AA] mb-2">Recent emails with a file attached that look like reports</div>
              {!samples ? (
                <div className="h-24 flex items-center justify-center text-[13px] text-[#9A9BA1] gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Looking at your recent emails…</div>
              ) : samples.length ? (
                <div className="space-y-2">
                  {samples.map((x) => (
                    <button key={x.id} type="button" onClick={() => { setPicked(x.id); setMatch({ from: x.email, subject: x.pattern }); }}
                      className={cx("w-full text-left p-3 rounded-2xl border transition flex gap-3", picked === x.id ? "border-accent bg-accent-50/60 dark:bg-accent/10 ring-4 ring-accent/10" : "border-[#E4E4E7] dark:border-white/10 hover:border-[#CFCFD4]")}>
                      <span className={cx("mt-0.5 w-4 h-4 rounded-full border-2 shrink-0", picked === x.id ? "border-accent bg-accent shadow-[inset_0_0_0_2px_white]" : "border-[#CFCFD4]")} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-semibold truncate">{x.subject || "(no subject)"}</span>
                        <span className="block text-[12px] text-[#74757B] truncate">{x.from}</span>
                        <span className="block text-[11px] text-[#9A9BA1] truncate mt-0.5">{x.count > 1 ? `${x.count} like this · ` : ""}latest {nice(x.date)}{x.files.length ? ` · ${x.files.join(", ")}` : ""}</span>
                      </span>
                    </button>
                  ))}
                  <button type="button" onClick={() => { setPicked("own"); setMatch({ from: "", subject: "" }); }}
                    className={cx("w-full text-left px-3 py-2.5 rounded-2xl border text-[13px]", picked === "own" ? "border-accent bg-accent-50/60 dark:bg-accent/10" : "border-dashed border-[#E4E4E7] dark:border-white/10 text-[#55565C]")}>
                    None of these. I’ll type it in.
                  </button>
                </div>
              ) : (
                <div className="p-3 rounded-2xl bg-[#F7F7F8] dark:bg-white/[0.03] text-[13px] text-[#55565C] dark:text-[#A1A1AA]">
                  Qilbo didn’t spot a report email in the last 60 days. Type it in below: open one of your sales report emails and copy who it’s from and its subject.
                </div>
              )}
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-[12px] font-medium text-[#55565C] dark:text-[#A1A1AA] mb-1">Sent from</span>
                <input type="email" value={match.from} onChange={(e) => { setMatch({ ...match, from: e.target.value }); setPicked("own"); }} placeholder="reports@yourpos.com" className="w-full h-10 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-white dark:bg-white/[0.03] text-[14px]" />
              </label>
              <label className="block">
                <span className="block text-[12px] font-medium text-[#55565C] dark:text-[#A1A1AA] mb-1">Subject contains</span>
                <input value={match.subject} onChange={(e) => { setMatch({ ...match, subject: e.target.value }); setPicked("own"); }} placeholder="Daily Sales Report" className="w-full h-10 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-white dark:bg-white/[0.03] text-[14px]" />
              </label>
            </div>
            <p className="text-[12px] text-[#9A9BA1] -mt-1">Use the words that are the same every day, without the date. Qilbo saves this, and the hourly check uses it too.</p>
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
              <button onClick={onClose} className="text-[13px] text-[#74757B] hover:text-ink dark:hover:text-white">Not now</button>
              <Button onClick={() => setPhase("pick")} disabled={!okMatch} className="h-11 px-5">Continue</Button>
            </div>
          </div>
        )}

        {phase === "pick" && (
          <div className="px-6 pb-6 space-y-5">
            <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-500/5 text-[13px] text-[#3F4046] dark:text-[#D4D4D8] flex items-start justify-between gap-3">
              <span>Reading only emails {rule}.</span>
              <button onClick={() => setPhase("find")} className="text-accent font-medium shrink-0">Change</button>
            </div>
            <p className="text-[14px] text-[#55565C] dark:text-[#A1A1AA] leading-relaxed">
              Bring in the reports already in your Gmail, so your charts start with real history instead of an empty page.
            </p>
            <div className="flex flex-wrap gap-2">
              {([["30", "Last 30 days"], ["90", "Last 90 days"], ["ytd", `This year (${today.slice(0, 4)})`], ["365", "Last 12 months"], ["custom", "Pick dates"]] as [Preset, string][]).map(([p, l]) => (
                <Chip key={p} selected={preset === p} onClick={() => choose(p)}>{l}</Chip>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-[12px] font-medium text-[#55565C] dark:text-[#A1A1AA] mb-1">From</span>
                <input type="date" value={from} max={to} onChange={(e) => { setFrom(e.target.value); setPreset("custom"); }} className="w-full h-10 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-white dark:bg-white/[0.03] text-[14px]" />
              </label>
              <label className="block">
                <span className="block text-[12px] font-medium text-[#55565C] dark:text-[#A1A1AA] mb-1">To</span>
                <input type="date" value={to} min={from} max={today} onChange={(e) => { setTo(e.target.value); setPreset("custom"); }} className="w-full h-10 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-white dark:bg-white/[0.03] text-[14px]" />
              </label>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#F7F7F8] dark:bg-white/[0.03] text-[13px] text-[#3F4046] dark:text-[#D4D4D8] flex gap-2.5">
              <CalendarRange className="w-4 h-4 shrink-0 mt-0.5 text-accent" />
              <span>
                <b>{nice(from)} – {nice(to)}</b> · {daysIn(from, to)} days. Qilbo looks in {account} only for emails {rule}, dated in this range. It reads them, never changes or deletes them.
                {daysIn(from, to) > 120 && <span className="block mt-1 text-[#74757B]">A long range takes a few minutes. You can keep this window open and watch the days come in.</span>}
              </span>
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
              <button onClick={onClose} className="text-[13px] text-[#74757B] hover:text-ink dark:hover:text-white">Skip for now, only new reports</button>
              <Button onClick={run} disabled={!from || !to || from > to} className="h-11 px-5"><Mail className="w-4 h-4" /> Find my reports</Button>
            </div>
          </div>
        )}

        {(phase === "scan" || phase === "read") && (
          <div className="px-6 pb-6 space-y-4">
            <div className="flex items-center gap-2 text-[14px]">
              <Loader2 className="w-4 h-4 animate-spin text-accent" />
              {phase === "scan" ? <>Searching {account} for emails {rule}, {nice(from, false)} to {nice(to)}…</> : <>Reading {doneN} of {total} emails…</>}
            </div>
            <div className="h-2.5 rounded-full bg-[#F4F4F5] dark:bg-white/[0.06] overflow-hidden">
              <div className="h-full bg-accent rounded-full transition-all duration-500" style={{ width: `${phase === "scan" ? 4 : Math.max(4, pctDone)}%` }} />
            </div>
            <div className="grid grid-cols-3 gap-3 text-center">
              <Count n={days.length} label="days brought in" tone="good" />
              <Count n={already.length} label="already had" />
              <Count n={skipped} label="other emails skipped" />
            </div>
            {days.length > 0 && <DayStrip days={days} />}
            <button onClick={() => { stop.current = true; }} className="text-[12px] text-[#9A9BA1] hover:text-ink dark:hover:text-white">Stop here (keeps what’s in)</button>
          </div>
        )}

        {phase === "done" && (
          <div className="px-6 pb-6 space-y-4">
            {haveDays ? (
              <>
                <p className="text-[14px] text-[#55565C] dark:text-[#A1A1AA]">
                  <b className="text-ink dark:text-white">{haveDays} day{haveDays === 1 ? "" : "s"} of sales</b> from {nice(from)} to {nice(to)} are in Qilbo
                  {already.length ? ` (${already.length} were already there)` : ""}. Your charts are ready.
                </p>
                <DayStrip days={[...days, ...already].sort()} />
                {firstDay && firstDay > from && (
                  <p className="text-[13px] text-[#74757B]">The reports in your Gmail start on <b>{nice(firstDay)}</b>, so there’s nothing to bring in before that.</p>
                )}
                {missing && missing.length > 0 && (
                  <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 text-[13px] flex gap-2.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      <b>{missing.length} day{missing.length === 1 ? "" : "s"} have no report</b>
                      {missing.length <= 6 ? `: ${missing.map((d) => nice(d, false)).join(", ")}` : ` (first: ${missing.slice(0, 4).map((d) => nice(d, false)).join(", ")}…)`}.
                      {" "}The store may have been closed, or the email went to another inbox. You can upload those days from Uploads any time.
                    </span>
                  </div>
                )}
              </>
            ) : (
              <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 text-[13px] leading-relaxed">
                Qilbo didn’t find any emails {rule} in {account} between {nice(from)} and {nice(to)}.
                <ul className="list-disc ml-5 mt-1.5 space-y-0.5">
                  <li>Check the sender and subject: <button className="underline font-medium" onClick={() => setPhase("find")}>change them</button>.</li>
                  <li>Check that {pos} emails its daily report to <b>{account}</b>.</li>
                  <li>Try a longer range, or upload a report from Uploads.</li>
                </ul>
              </div>
            )}
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
              <button onClick={() => setPhase("pick")} className="text-[13px] text-[#74757B] hover:text-ink dark:hover:text-white">Pick other dates</button>
              {haveDays ? <Button onClick={() => onDone({ from, to })} className="h-11 px-5"><BarChart3 className="w-4 h-4" /> See my sales</Button> : <Button kind="ghost" onClick={onClose}>Close</Button>}
            </div>
            <p className="text-[12px] text-[#9A9BA1]">From now on, each new daily report is picked up by itself every hour.</p>
          </div>
        )}

        {phase === "error" && (
          <div className="px-6 pb-6 space-y-4">
            <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[13px]">{err}</div>
            <div className="flex justify-between">
              <button onClick={onClose} className="text-[13px] text-[#74757B]">Close</button>
              <Button onClick={run}>Try again</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Count({ n, label, tone }: { n: number; label: string; tone?: "good" }) {
  return (
    <div className="p-3 rounded-2xl bg-[#F7F7F8] dark:bg-white/[0.03]">
      <div className={cx("text-[22px] font-semibold tabular-nums", tone === "good" && n > 0 && "text-emerald-600 dark:text-emerald-400")}>{n}</div>
      <div className="text-[11px] text-[#74757B]">{label}</div>
    </div>
  );
}

function DayStrip({ days }: { days: string[] }) {
  const shown = days.slice(-40);
  return (
    <div className="flex flex-wrap gap-1">
      {days.length > shown.length && <span className="text-[11px] text-[#9A9BA1] mr-1 self-center">+{days.length - shown.length} more</span>}
      {shown.map((d) => (
        <span key={d} className="h-6 px-2 rounded-md bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium tabular-nums flex items-center">{nice(d, false)}</span>
      ))}
    </div>
  );
}
