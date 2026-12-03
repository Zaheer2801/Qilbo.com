import { useRef, useState } from "react";
import { BarChart3, DollarSign, Percent, ShoppingBag, Info } from "lucide-react";
import { storeApi, type Me, type SalesView } from "../api";
import { Segmented, cx } from "../ui";
import GetData from "./GetData";
import { useLoad, Panel, Stat, LineChart, Bars, MarginPill, Loading, ErrorBox, Empty, usd, usd0, pct, num, day } from "./common";

const addDays = (d: string, n: number) => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
type Span = "7" | "30" | "90";

export default function Sales({ onUpload, target = 0.35, me, onConnections, reloadMe }: { onUpload: () => void; target?: number; me: Me; onConnections: () => void; reloadMe: () => void }) {
  const [span, setSpan] = useState<Span>("30");
  const latest = useRef<string | null>(null);
  const { data, error, loading, reload } = useLoad<SalesView>(async () => {
    if (!latest.current) {
      const first = await storeApi.sales();
      if (first.end) latest.current = first.end;
      if (span === "30" || !first.end) return first;
    }
    const e = latest.current as string;
    return storeApi.sales(addDays(e, -(Number(span) - 1)), e);
  }, [span]);
  const pick = (s: Span) => setSpan(s);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox msg={error} retry={reload} />;
  if (!data || data.empty)
    return (
      <Empty icon={<BarChart3 className="w-5 h-5" />} title="No sales yet"
        body="Send your daily sales report from your POS (item sales by day). Each day you send fills in this page: totals, best sellers, margin and how each weekday does.">
        <GetData me={me} kind="sales" onUpload={onUpload} onConnections={onConnections} reload={reloadMe} />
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
          <p className="text-[13px] text-[#8A8B91]">{day(data.start, { month: "short", day: "numeric" })} – {day(data.end, { month: "short", day: "numeric", year: "numeric" })} · {t.days} day{t.days === 1 ? "" : "s"} with reports{data.tax_included ? "" : " · before tax"}</p>
        </div>
        <Segmented value={span} onChange={pick} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }]} />
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <Stat label="Sales" icon={<DollarSign className="w-4 h-4" />} value={usd0(t.sales)} delta={data.change.sales} sub={data.comparable ? `vs ${usd0(data.prev.sales)} the period before` : "first period"} />
        <Stat label="Per day" icon={<BarChart3 className="w-4 h-4" />} value={usd0(avgDay)} sub={bestDay ? `${bestDay.name} is your best day` : ""} />
        <Stat label="Gross margin" icon={<Percent className="w-4 h-4" />} value={pct(t.margin)} tone={t.margin != null && t.margin < target ? "warn" : undefined}
          sub={t.coverage < 0.95 ? `on ${pct(t.coverage, 0)} of sales with a cost` : `${usd0(t.profit)} profit`} />
        <Stat label="Items sold" icon={<ShoppingBag className="w-4 h-4" />} value={num(t.items)} delta={data.change.items} sub={data.comparable ? "units" : "units sold"} />
      </div>

      {t.coverage < 0.95 && (
        <div className="flex gap-3 p-3.5 rounded-2xl bg-[#F7F7F8] dark:bg-white/[0.03] text-[13px] text-[#55565C] dark:text-[#A1A1AA]">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Margin is worked out only on items with a cost ({pct(t.coverage, 0)} of sales). Costs come from your item list and invoices; send more invoices and this gets closer to the real number.</span>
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
                  <th className="font-medium px-3 py-2.5 text-right hidden sm:table-cell">Avg price</th>
                  <th className="font-medium px-3 py-2.5 text-right">Sales</th>
                  <th className="font-medium px-3 sm:px-5 py-2.5 text-right">Margin</th>
                </tr>
              </thead>
              <tbody>
                {data.top.map((r, i) => (
                  <tr key={r.name + i} className="border-b border-[#F6F6F7] dark:border-white/[0.04] last:border-0">
                    <td className="px-3 sm:px-5 py-2.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="hidden sm:inline w-5 shrink-0 text-[12px] text-[#B4B5BA] tabular-nums">{i + 1}</span>
                        <span className="min-w-0"><span className="block truncate max-w-[160px] sm:max-w-[280px]">{r.name}{r.size ? <span className="text-[#9A9BA1]"> · {r.size}</span> : null}</span><span className="sm:hidden block text-[12px] text-[#9A9BA1]">{num(r.qty)} sold · {usd(r.avg_price)}</span></span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums hidden sm:table-cell">{num(r.qty)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums hidden sm:table-cell">{usd(r.avg_price)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-medium">{usd0(r.amount)}</td>
                    <td className="px-3 sm:px-5 py-2.5 text-right"><MarginPill m={r.margin} target={r.target ?? target} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <div className="space-y-4">
          <Panel title="By category">
            {data.categories.length ? (
              <Bars rows={data.categories.slice(0, 8).map((c) => ({ label: c.name, value: c.amount, note: c.margin != null ? pct(c.margin, 0) : undefined }))} />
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
