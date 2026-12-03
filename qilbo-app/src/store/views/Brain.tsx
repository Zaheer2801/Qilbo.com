import { useState } from "react";
import { Sparkles, Tag, Package, Receipt, Check, X, RotateCcw, RefreshCw, Loader2 } from "lucide-react";
import { storeApi, type BrainView, type Finding } from "../api";
import { Button, Segmented, cx } from "../ui";
import { useLoad, Panel, Stat, Loading, ErrorBox, Empty, usd0, day } from "./common";

const ENGINES: Record<string, { label: string; icon: typeof Tag }> = {
  price: { label: "Prices & margin", icon: Tag },
  stock: { label: "Stock", icon: Package },
  invoice: { label: "Invoices", icon: Receipt },
};
const SEV = ["", "Urgent", "Worth doing", "FYI"];

export default function Brain({ ready }: { ready: boolean }) {
  const { data, error, loading, reload } = useLoad<BrainView>(() => storeApi.brain());
  const [engine, setEngine] = useState<string>("all");
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState<number | "run" | null>(null);
  const act = async (id: number, d: "approve" | "skip" | "reopen") => { setBusy(id); await storeApi.decide(id, d); await reload(); setBusy(null); };
  const run = async () => { setBusy("run"); await storeApi.runBrain(); await reload(); setBusy(null); };

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox msg={error} retry={reload} />;
  const all = data?.findings || [];
  if (!all.length && !(data?.done || []).length)
    return (
      <Empty icon={<Sparkles className="w-5 h-5" />} title={ready ? "Nothing to fix right now" : "Brain starts after your first week"}
        body={ready
          ? "Qilbo checked your prices, costs and sales and found nothing worth your time. It checks again every morning."
          : "Once Qilbo has your item list, a week of sales and a few invoices, it checks every morning for prices under your goal, items selling below cost, cost increases and best sellers running low."}>
        <Button kind="ghost" onClick={run} disabled={busy === "run"}>{busy === "run" ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Check now</Button>
      </Empty>
    );

  const s = data!.summary;
  const engines = [...new Set(all.map((f) => f.engine))];
  const shown = all.filter((f) => engine === "all" || f.engine === engine);
  const open = shown.filter((f) => f.status === "open"), approved = shown.filter((f) => f.status === "approved");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-tight">Brain</h2>
          <p className="text-[13px] text-[#8A8B91]">Things worth fixing, checked every morning{data!.last_run ? ` · last check ${day(data!.last_run.started_at, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}</p>
        </div>
        <Button kind="ghost" onClick={run} disabled={busy === "run"}>{busy === "run" ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Check now</Button>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <Stat label="To look at" icon={<Sparkles className="w-4 h-4" />} value={s.open} tone={s.open ? "warn" : "good"} sub={s.value_open ? `about ${usd0(s.value_open)} a month at stake` : ""} />
        <Stat label="Approved" icon={<Check className="w-4 h-4" />} value={s.approved} sub="waiting to be done" />
        <Stat label="Fixed" icon={<Check className="w-4 h-4" />} value={s.verified} tone={s.verified ? "good" : undefined} sub={s.value_verified ? `${usd0(s.value_verified)} a month saved` : "Qilbo checks they stay fixed"} />
        <Stat label="Urgent" icon={<Tag className="w-4 h-4" />} value={all.filter((f) => f.status === "open" && f.severity === 1).length} sub="selling below cost, out of best sellers" />
      </div>

      {engines.length > 1 && (
        <Segmented value={engine} onChange={setEngine} options={[{ value: "all", label: "All" }, ...engines.map((e) => ({ value: e, label: ENGINES[e]?.label || e }))]} />
      )}

      <Panel title={`To look at (${open.length})`} pad={false}>
        <ul className="divide-y divide-[#F1F1F3] dark:divide-white/[0.06] border-t border-[#F1F1F3] dark:border-white/[0.06]">
          {(more ? open : open.slice(0, 12)).map((f) => <Row key={f.id} f={f} busy={busy === f.id} act={act} />)}
          {!open.length && <li className="px-5 py-6 text-[13px] text-[#9A9BA1]">All caught up.</li>}
          {!more && open.length > 12 && (
            <li className="p-4 text-center"><Button kind="ghost" onClick={() => setMore(true)}>Show {open.length - 12} more</Button></li>
          )}
        </ul>
      </Panel>

      {approved.length > 0 && (
        <Panel title={`Approved (${approved.length})`} sub="Qilbo marks these fixed once the price or stock changes" pad={false}>
          <ul className="divide-y divide-[#F1F1F3] dark:divide-white/[0.06] border-t border-[#F1F1F3] dark:border-white/[0.06]">
            {approved.map((f) => <Row key={f.id} f={f} busy={busy === f.id} act={act} />)}
          </ul>
        </Panel>
      )}

      {(data!.done || []).length > 0 && (
        <Panel title="Recently closed" pad={false}>
          <ul className="divide-y divide-[#F1F1F3] dark:divide-white/[0.06] border-t border-[#F1F1F3] dark:border-white/[0.06]">
            {data!.done.slice(0, 10).map((f) => <Row key={f.id} f={f} busy={busy === f.id} act={act} />)}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function Row({ f, busy, act }: { f: Finding; busy: boolean; act: (id: number, d: "approve" | "skip" | "reopen") => void }) {
  const E = ENGINES[f.engine] || { label: f.engine, icon: Sparkles };
  const Icon = E.icon;
  return (
    <li className="px-4 sm:px-5 py-4 flex flex-wrap sm:flex-nowrap gap-3">
      <span className={cx("w-9 h-9 rounded-xl flex items-center justify-center shrink-0",
        f.severity === 1 ? "bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-400" : f.severity === 2 ? "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400" : "bg-[#F4F4F5] text-[#74757B] dark:bg-white/[0.05]")}>
        <Icon className="w-4 h-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#9A9BA1]">{E.label}</span>
          {f.status === "open" && <span className="text-[11px] text-[#9A9BA1]">· {SEV[f.severity] || ""}</span>}
          {f.value > 0 && <span className="text-[11px] text-[#9A9BA1]">· ~{usd0(f.value)}/mo</span>}
        </div>
        <div className="text-[14px] font-medium mt-0.5">{f.title}</div>
        {f.detail && <p className="text-[13px] text-[#74757B] mt-1 leading-relaxed">{f.detail}</p>}
        {f.action && <p className="text-[13px] mt-1.5"><span className="font-medium">Do: </span>{f.action}</p>}
      </div>
      <div className="w-full sm:w-auto pl-12 sm:pl-0 flex flex-row gap-2 shrink-0 self-start">
        {busy ? <Loader2 className="w-4 h-4 animate-spin text-[#9A9BA1] m-2" /> : f.status === "open" ? (
          <>
            <Button onClick={() => act(f.id, "approve")} className="h-8 px-3 text-[12px]"><Check className="w-3.5 h-3.5" /> Approve</Button>
            <Button kind="ghost" onClick={() => act(f.id, "skip")} className="h-8 px-3 text-[12px]"><X className="w-3.5 h-3.5" /> Skip</Button>
          </>
        ) : f.status === "approved" || f.status === "skipped" ? (
          <Button kind="ghost" onClick={() => act(f.id, "reopen")} className="h-8 px-3 text-[12px]"><RotateCcw className="w-3.5 h-3.5" /> Undo</Button>
        ) : <span className="text-[12px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1"><Check className="w-3.5 h-3.5" /> Fixed</span>}
      </div>
    </li>
  );
}
