import { useRef, useState } from "react";
import { BarChart3, DollarSign, Percent, ShoppingBag, Info } from "lucide-react";
import { storeApi, type Me, type SalesView } from "../api";
import { Segmented, cx } from "../ui";
import GetData from "./GetData";
import DeptBadge from "./DeptBadge";
import { useLoad, Panel, Stat, LineChart, Bars, MarginPill, Loading, ErrorBox, Empty, usd, usd0, pct, num, day } from "./common";

const addDays = (d: string, n: number) => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
type Span = "7" | "30" | "90" | "365" | "custom";

export default function Sales({ onUpload, target = 0.35, me, onConnections, reloadMe, onImport, range: initial }: { onUpload: () => void; target?: number; me: Me; onConnections: () => void; reloadMe: () => void; onImport?: () => void; range?: { from: string; to: string } | null }) {
  const [span, setSpan] = useState<Span>(initial ? "custom" : "30");
  const [range, setRange] = useState<{ from: string; to: string } | null>(initial || null);
  const [draft, setDraft] = useState<{ from: string; to: string }>(initial || { from: "", to: "" });
  const latest = useRef<string | null>(null);
  const { data, error, loading, reload } = useLoad<SalesView>(async () => {
    if (span === "custom" && range) return storeApi.sales(range.from, range.to);
    if (!latest.current) {
      const first = await storeApi.sales();
      if (first.end) latest.current = first.end;
      if (span === "30" || span === "custom" || !first.end) return first;
    }
    const e = latest.current as string;
    if (span === "custom") return storeApi.sales();
    return storeApi.sales(addDays(e, -(Number(span) - 1)), e);
  }, [span, range?.from, range?.to]);
  const pick = (s: Span) => {
    if (s === "custom" && data && !data.empty) setDraft({ from: data.start, to: data.end });
    setSpan(s);
  };

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox msg={error} retry={reload} />;
  if (!data || data.empty)
    return (
      <Empty icon={<BarChart3 className="w-5 h-5" />} title="No sales yet"
        body="Send your daily sales report from your POS (item sales by day). Each day you send fills in this page: totals, best sellers, margin and how each weekday does.">
        <GetData me={me} kind="sales" onUpload={onUpload} onConnections={onConnections} reload={reloadMe} onImport={onImport} />
      </Empty>
    );

  const t = data.totals;
  const wk = data.weekdays.filter((w) => w.avg != null);
  const bestDay = wk.length ? wk.reduce((a, b) => ((b.avg || 0) > (a.avg || 0) ? b : a)) : null;
  const avgDay = t.days ? t.sales / t.days : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-tight">Sales</h2>
          <p className="text-[13px] text-[#8A8B91]">{day(data.start, { month: "short", day: "numeric" })} – {day(data.end, { month: "short", day: "numeric", year: "numeric" })} · {t.days} day{t.days === 1 ? "" : "s"} with reports · before tax</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onImport && me.channels.gmail?.status === "connected" && (
            <button onClick={onImport} className="h-8 px-3 rounded-lg border border-[#E4E4E7] dark:border-white/10 text-[12px] font-medium text-[#55565C] dark:text-[#A1A1AA] hover:bg-[#F6F6F7] dark:hover:bg-white/[0.05]">+ Past reports from Gmail</button>
          )}
          <Segmented value={span} onChange={pick} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }, { value: "365", label: "1 year" }, { value: "custom", label: "Custom" }]} />
          {span === "custom" && (
            <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); if (draft.from && draft.to && draft.from <= draft.to) setRange({ ...draft }); }}>
              <input type="date" value={draft.from} max={draft.to || undefined} onChange={(e) => setDraft({ ...draft, from: e.target.value })} className="h-8 px-2 rounded-lg border border-[#E4E4E7] dark:border-white/10 bg-white dark:bg-[#141519] text-[12px]" />
              <span className="text-[12px] text-[#9A9BA1]">to</span>
              <input type="date" value={draft.to} min={draft.from || undefined} onChange={(e) => setDraft({ ...draft, to: e.target.value })} className="h-8 px-2 rounded-lg border border-[#E4E4E7] dark:border-white/10 bg-white dark:bg-[#141519] text-[12px]" />
              <button type="submit" className="h-8 px-3 rounded-lg bg-ink text-white text-[12px] font-medium">Show</button>
            </form>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <Stat label="Sales" icon={<DollarSign className="w-4 h-4" />} value={usd0(t.sales)} delta={data.change.sales} sub={data.comparable ? `vs ${usd0(data.prev.sales)} the period before` : "first period"} />
        <Stat label="Per day" icon={<BarChart3 className="w-4 h-4" />} value={usd0(avgDay)} sub={bestDay ? `${bestDay.name} is your best day` : ""} />
        <Stat label="Gross margin" icon={<Percent className="w-4 h-4" />} value={pct(t.margin)} tone={t.margin != null && t.margin < target ? "warn" : undefined}
          sub={`${usd0(t.profit)} profit${t.lottery_profit ? ` (lottery ${usd0(t.lottery_profit)})` : ""}${t.coverage < 0.95 ? ` · on ${pct(t.coverage, 0)} of sales` : ""}`} />
        <Stat label="Items sold" icon={<ShoppingBag className="w-4 h-4" />} value={num(t.items)} delta={data.change.items} sub={data.comparable ? "units" : "units sold"} />
      </div>

      {t.coverage < 0.95 && (
        <div className="flex gap-3 p-3.5 rounded-2xl bg-[#F7F7F8] dark:bg-white/[0.03] text-[13px] text-[#55565C] dark:text-[#A1A1AA]">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Profit and margin cover the items Qilbo has a cost for{t.lottery_sales ? ", plus lottery at your commission" : ""} ({pct(t.coverage, 0)} of sales). Items marked “needs cost” get one from your price book or invoices.</span>
        </div>
      )}

      <div className="grid xl:grid-cols-[1.7fr_1fr] gap-4">
        <Panel title="Daily sales" sub={data.daily.some((d) => !d.has) ? "Days with no report are left out of the line" : undefined}>
          <LineChart data={data.daily} height={210} />
        </Panel>
        <Panel title="By weekday" sub="Average sales on days with a report">
          <Bars rows={data.weekdays.map((w) => ({ label: w.name, value: w.avg || 0 }))} />
        </Panel>
      </div>

      <div className="grid xl:grid-cols-[1.7fr_1fr] gap-4">
        <Panel title="Best sellers" sub="By sales dollars" pad={false}>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[12px] text-[#9A9BA1] border-y border-[#F1F1F3] dark:border-white/[0.06]">
                  <th className="font-medium px-3 sm:px-5 py-2.5">Item</th>
                  <th className="font-medium px-3 py-2.5 text-right hidden sm:table-cell">Sold</th>
                  <th className="font-medium px-3 py-2.5 text-right hidden lg:table-cell">Avg price</th>
                  <th className="font-medium px-3 py-2.5 text-right">Sales</th>
                  <th className="font-medium px-3 py-2.5 text-right hidden sm:table-cell">Profit</th>
                  <th className="font-medium px-3 sm:px-5 py-2.5 text-right">Margin</th>
                </tr>
              </thead>
              <tbody>
                {data.top.map((r, i) => (
                  <tr key={r.name + i} className="border-b border-[#F6F6F7] dark:border-white/[0.04] last:border-0">
                    <td className="px-3 sm:px-5 py-2.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="hidden sm:inline w-5 shrink-0 text-[12px] text-[#B4B5BA] tabular-nums">{i + 1}</span>
                        <DeptBadge department={r.department} category={r.category} />
                        <span className="min-w-0"><span className="block truncate max-w-[160px] sm:max-w-[280px]">{r.name}{r.size ? <span className="text-[#9A9BA1]"> · {r.size}</span> : null}</span><span className="sm:hidden block text-[12px] text-[#9A9BA1]">{num(r.qty)} sold · {r.profit != null ? `${usd0(r.profit)} profit` : "needs cost"}</span></span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums hidden sm:table-cell">{num(r.qty)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums hidden lg:table-cell">{usd(r.avg_price)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-medium">{usd0(r.amount)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums hidden sm:table-cell">{r.profit != null ? <>{usd0(r.profit)}{r.estimated && <span title={`Estimated at your usual tobacco margin (${pct(data.tobacco_rate, 0)})`} className="ml-1 text-[11px] text-[#9A9BA1]">est.</span>}</> : <span className="text-[12px] text-[#B4B5BA]">needs cost</span>}</td>
                    <td className="px-3 sm:px-5 py-2.5 text-right">
                      {r.commission ? <span title="Lottery commission" className="inline-flex whitespace-nowrap h-6 px-2 items-center rounded-full text-[12px] font-medium bg-[#F4F4F5] dark:bg-white/[0.06] text-[#55565C] dark:text-[#A1A1AA] tabular-nums">{pct(r.margin, 0)} comm.</span>
                        : r.margin != null ? <MarginPill m={r.margin} target={r.target ?? target} /> : <span className="text-[12px] text-[#B4B5BA]">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <div className="space-y-4">
          <Panel title="By category" sub={`Sales · profit · margin${data.totals.lottery_sales ? ` · lottery at ${pct(data.lottery_rate, 0)} commission` : ""}`}>
            {data.categories.length ? (
              <Bars rows={data.categories.slice(0, 8).map((c) => ({ label: c.name, value: c.amount, note: c.profit != null ? `${usd0(c.profit)} · ${pct(c.margin, 0)}${c.commission ? " comm." : ""}` : "needs cost" }))} />
            ) : <p className="text-[13px] text-[#9A9BA1]">No item sales in this range.</p>}
          </Panel>
          {data.departments.length > 0 && (
            <Panel title="Department sales" sub="Open-key sales with no barcode">
              <ul className="divide-y divide-[#F1F1F3] dark:divide-white/[0.06]">
                {data.departments.slice(0, 8).map((d) => (
                  <li key={d.name} className={cx("py-2 flex justify-between text-[13px]")}><span className="truncate">{d.name}</span><span className="tabular-nums">{usd0(d.amount)}</span></li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
