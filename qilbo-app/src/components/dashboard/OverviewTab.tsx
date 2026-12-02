import { useState, useEffect, useMemo } from "react";
import { RefreshCw, ArrowUpRight, ArrowDownRight, Receipt, ChevronRight, Wine } from "lucide-react";
import type { ApiSummaryResponse } from "../../types";
import { api } from "../../lib/api";
import { getCategoryConfig } from "../../lib/colors";
import DateRangePicker, { type DateRange, computePresets } from "./DateRangePicker";

interface Props {
  summary: ApiSummaryResponse | null;
  loading: boolean;
  onRefresh: () => void;
  onNavigateTab: (tabId: string, filter?: { category?: string; distributor?: string }) => void;
  selectedDate: string;
  onDateChange: (date: string) => void;
}

const REF = "2026-11-05";
const GROUPS = ["Spirits", "Beer & RTD", "Tobacco", "Drinks & Mixers", "Wine", "Snacks & Grocery"];
// one calm palette for charts: Qilbo orange first, then amber, sky, violet, slate
const PALETTE = ["#F2620F", "#F5B53D", "#38BDF8", "#8B5CF6", "#94A3B8", "#10B981"];

const usd = (n: number, d = 2) => "$" + (n || 0).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const usd0 = (n: number) => usd(n, 0);

function Delta({ pct }: { pct: number | null | undefined }) {
  if (pct == null || !Number.isFinite(pct)) return null;
  const up = pct >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 h-6 px-2 rounded-full text-[12px] font-medium ${
        up ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400" : "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400"
      }`}
    >
      {up ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
      {up ? "+" : ""}
      {pct.toFixed(1)}%
    </span>
  );
}

function Card({ title, action, onAction, children, className = "" }: { title: string; action?: string; onAction?: () => void; children: React.ReactNode; className?: string }) {
  return (
    <section className={`bg-white dark:bg-[#141519] border border-[#EAEAEC] dark:border-white/[0.07] rounded-[20px] p-5 flex flex-col min-w-0 ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-[13px] font-medium text-[#55565C] dark:text-[#A1A1AA]">{title}</h3>
        {action && (
          <button
            onClick={onAction}
            className="h-7 px-2.5 rounded-lg border border-[#EAEAEC] dark:border-white/10 text-[12px] font-medium text-[#3F4046] dark:text-[#D4D4D8] hover:bg-[#F6F6F7] dark:hover:bg-white/[0.05] transition shrink-0"
          >
            {action}
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

// Smooth line (or area) chart of daily sales. Plain SVG, no library.
function LineChart({ data, area = false, height = 120, highlight }: { data: { d: string; amount: number }[]; area?: boolean; height?: number; highlight?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (data.length < 2) return <div style={{ height }} className="flex items-center justify-center text-[12px] text-[#9A9BA1]">Not enough days to chart</div>;
  const W = 320, H = height, pad = 6;
  const max = Math.max(...data.map((d) => d.amount), 1) * 1.08;
  const min = Math.min(...data.map((d) => d.amount)) * 0.85;
  const x = (i: number) => pad + (i * (W - pad * 2)) / (data.length - 1);
  const y = (v: number) => H - pad - ((v - min) / (max - min || 1)) * (H - pad * 2);
  const pts = data.map((d, i) => [x(i), y(d.amount)] as const);
  // Monotone cubic (no overshoot): a soft line that never dips below or above the real values
  const n = pts.length;
  const dx = pts.slice(1).map((p, i) => p[0] - pts[i][0]);
  const sl = pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / dx[i]);
  const m = pts.map((_, i) => (i === 0 ? sl[0] : i === n - 1 ? sl[n - 2] : sl[i - 1] * sl[i] <= 0 ? 0 : (sl[i - 1] + sl[i]) / 2));
  for (let i = 0; i < n - 1; i++) {
    if (sl[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / sl[i], b = m[i + 1] / sl[i], t = a * a + b * b;
    if (t > 9) { const k = 3 / Math.sqrt(t); m[i] = k * a * sl[i]; m[i + 1] = k * b * sl[i]; }
  }
  let path = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const h3 = dx[i] / 3;
    path += ` C${pts[i][0] + h3},${pts[i][1] + m[i] * h3} ${pts[i + 1][0] - h3},${pts[i + 1][1] - m[i + 1] * h3} ${pts[i + 1][0]},${pts[i + 1][1]}`;
  }
  const h = hover != null ? data[hover] : null;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full block" style={{ height }} onMouseLeave={() => setHover(null)}>
        {[0.25, 0.5, 0.75].map((g) => (
          <line key={g} x1={0} x2={W} y1={H * g} y2={H * g} stroke="currentColor" className="text-[#EFEFF1] dark:text-white/[0.06]" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
        ))}
        {area && (
          <>
            <defs>
              <linearGradient id="qa" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#F2620F" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#F2620F" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <path d={`${path} L${pts[pts.length - 1][0]},${H} L${pts[0][0]},${H} Z`} fill="url(#qa)" />
          </>
        )}
        <path d={path} fill="none" stroke="#F2620F" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        {data.map((d, i) => (
          <rect key={d.d} x={x(i) - (W / data.length) / 2} y={0} width={W / data.length} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="#F2620F" strokeOpacity={0.35} vectorEffect="non-scaling-stroke" />}
        {(hover != null ? [hover] : highlight ? [data.findIndex((d) => d.d === highlight)].filter((i) => i >= 0) : []).map((i) => (
          <circle key={i} cx={x(i)} cy={y(data[i].amount)} r={3.5} fill="#fff" stroke="#F2620F" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      {h && (
        <div className="absolute -top-1 right-0 text-right pointer-events-none">
          <div className="text-[11px] text-[#9A9BA1]">{new Date(h.d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</div>
          <div className="text-[13px] font-semibold text-ink dark:text-white tabular-nums">{usd(h.amount)}</div>
        </div>
      )}
    </div>
  );
}

const PRESETS: { key: string; short: string }[] = [
  { key: "today", short: "1D" },
  { key: "last7", short: "7D" },
  { key: "last30", short: "30D" },
  { key: "thisMonth", short: "MTD" },
];

export default function OverviewTab({ summary: initialSummary, loading: initialLoading, onRefresh, onNavigateTab, selectedDate, onDateChange }: Props) {
  const presets = computePresets(REF);
  const [currentRange, setCurrentRange] = useState<DateRange>({ startDate: presets.last7.start, endDate: presets.last7.end, label: "Last 7 days" });
  const [summaryData, setSummaryData] = useState<ApiSummaryResponse | null>(null);
  const [loadingRange, setLoadingRange] = useState(false);

  const loadRangeSummary = async (range: DateRange) => {
    setLoadingRange(true);
    try {
      setSummaryData(await api.getSummary(undefined, undefined, range.startDate, range.endDate));
    } catch (err) {
      console.error("Failed to load range summary:", err);
    } finally {
      setLoadingRange(false);
    }
  };

  useEffect(() => {
    loadRangeSummary(currentRange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRangeChange = (r: DateRange) => {
    setCurrentRange(r);
    onDateChange(r.endDate);
    loadRangeSummary(r);
  };

  const summary = summaryData || initialSummary;
  const isLoading = initialLoading || loadingRange;

  const view = useMemo(() => {
    if (!summary) return null;
    const range = summary.range;
    // keep the chart to the chosen range (the API can send more days than the range)
    const daily = (range.daily || []).filter((d) => d.d >= currentRange.startDate && d.d <= currentRange.endDate).sort((a, b) => a.d.localeCompare(b.d));
    const cats = (range.by_category || []).filter((c) => c.category !== "Lottery" && c.amount > 0).sort((a, b) => b.amount - a.amount);
    const groups = GROUPS.map((g) => {
      const f = cats.find((c) => c.category === g);
      return { name: g, amount: f?.amount || 0, qty: f?.qty || 0 };
    }).filter((g) => g.amount > 0).sort((a, b) => b.amount - a.amount);
    const groupTotal = groups.reduce((a, g) => a + g.amount, 0) || 1;
    const unitTotal = groups.reduce((a, g) => a + g.qty, 0) || 1;
    // finer categories (spirit types etc.), without the group totals
    const fine = cats.filter((c) => !GROUPS.includes(c.category));
    return { range, daily, groups, groupTotal, unitTotal, fine: fine.length ? fine : cats };
  }, [summary, currentRange]);

  if (!summary || !view) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-[#9A9BA1]">
        {isLoading ? <RefreshCw className="w-6 h-6 animate-spin mb-3 text-accent" /> : null}
        <p className="text-[13px]">{isLoading ? "Loading your store…" : "No sales or inventory data yet."}</p>
        {!isLoading && (
          <button onClick={onRefresh} className="mt-4 h-9 px-4 bg-accent text-white rounded-xl text-[13px] font-semibold">
            Retry
          </button>
        )}
      </div>
    );
  }

  const { range, daily, groups, groupTotal, unitTotal, fine } = view;
  const inv = summary.inventory;
  const tracked = inv.tracked || 1;
  const counts = (inv.counts || {}) as Record<string, number>;
  const okPct = Math.round(((counts.OK || 0) / tracked) * 100);
  const avgDay = daily.length ? daily.reduce((a, d) => a + d.amount, 0) / daily.length : 0;
  const best = daily.reduce<{ d: string; amount: number } | null>((b, d) => (!b || d.amount > b.amount ? d : b), null);
  const topShelf = range.top_shelf;
  const fineMax = Math.max(...fine.slice(0, 7).map((c) => c.amount), 1);
  const activePreset = PRESETS.find((p) => presets[p.key] && presets[p.key].start === currentRange.startDate && presets[p.key].end === currentRange.endDate)?.key;

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex p-1 rounded-xl bg-white dark:bg-[#141519] border border-[#EAEAEC] dark:border-white/[0.07]">
            {PRESETS.filter((p) => presets[p.key]).map((p) => (
              <button
                key={p.key}
                onClick={() => handleRangeChange({ startDate: presets[p.key].start, endDate: presets[p.key].end, label: presets[p.key].label })}
                className={`h-7 px-3 rounded-lg text-[12px] font-medium transition ${
                  activePreset === p.key ? "bg-[#F1F1F3] dark:bg-white/10 text-ink dark:text-white" : "text-[#74757B] hover:text-ink dark:hover:text-white"
                }`}
              >
                {p.short}
              </button>
            ))}
          </div>
          <DateRangePicker currentRange={currentRange} onChange={handleRangeChange} referenceDate={REF} />
        </div>
        <button
          onClick={() => loadRangeSummary(currentRange)}
          className="h-9 px-3 rounded-xl bg-white dark:bg-[#141519] border border-[#EAEAEC] dark:border-white/[0.07] text-[13px] font-medium text-[#3F4046] dark:text-[#D4D4D8] flex items-center gap-2 hover:bg-[#F6F6F7] transition"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin text-accent" : "text-[#8A8B91]"}`} /> <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>

      {summary.pending_invoices > 0 && (
        <button
          onClick={() => onNavigateTab("invoices")}
          className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl bg-accent-50 dark:bg-accent/10 border border-accent-100 dark:border-accent/20 text-left hover:bg-accent-100/70 transition"
        >
          <span className="w-8 h-8 rounded-lg bg-white dark:bg-[#141519] text-accent flex items-center justify-center shrink-0">
            <Receipt className="w-4 h-4" />
          </span>
          <span className="flex-1 text-[13px] text-[#3F4046] dark:text-[#D4D4D8]">
            <b className="font-semibold text-ink dark:text-white">{summary.pending_invoices} invoice{summary.pending_invoices > 1 ? "s" : ""} waiting for review</b> before they go into stock.
          </span>
          <ChevronRight className="w-4 h-4 text-accent" />
        </button>
      )}

      {/* Row 1 */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {/* Sales */}
        <Card title="Store sales" action="Report" onAction={() => onNavigateTab("dailysales")}>
          <div className="flex items-center gap-2 mt-1.5">
            <span className="text-[28px] font-semibold tracking-tight text-ink dark:text-white tabular-nums">{usd(range.store_sales)}</span>
            <Delta pct={range.sales_change_pct} />
          </div>
          <p className="text-[12px] text-[#9A9BA1] mt-0.5">{usd(range.store_sales / 1.07)} before tax · lottery not included</p>
          <div className="mt-4 -mx-1">
            <LineChart data={daily} highlight={selectedDate} />
          </div>
          <div className="mt-4 divide-y divide-[#F1F1F3] dark:divide-white/[0.06]">
            {groups.slice(0, 3).map((g, i) => (
              <button key={g.name} onClick={() => onNavigateTab("inventory", { category: g.name })} className="w-full flex items-center gap-3 py-2.5 text-[13px] group">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: PALETTE[i] }} />
                <span className="flex-1 text-left text-[#3F4046] dark:text-[#D4D4D8] group-hover:text-ink dark:group-hover:text-white">{g.name}</span>
                <span className="font-medium text-ink dark:text-white tabular-nums">{usd(g.amount)}</span>
                <span className="w-12 text-right text-[12px] text-[#9A9BA1] tabular-nums">{Math.round((g.amount / groupTotal) * 100)}%</span>
              </button>
            ))}
          </div>
        </Card>

        {/* Units */}
        <Card title="Units sold" action="Details" onAction={() => onNavigateTab("dailysales")}>
          <div className="flex items-center gap-2 mt-1.5">
            <span className="text-[28px] font-semibold tracking-tight text-ink dark:text-white tabular-nums">{range.scanned_items.toLocaleString()}</span>
            <Delta pct={range.items_change_pct} />
          </div>
          <p className="text-[12px] text-[#9A9BA1] mt-0.5">{currentRange.label} · scanned at the register</p>
          <div className="mt-5 pt-4 border-t border-[#F1F1F3] dark:border-white/[0.06] grid grid-cols-3 gap-3">
            {groups.slice(0, 3).map((g, i) => {
              const pct = (g.qty / unitTotal) * 100;
              return (
                <div key={g.name} className="flex flex-col min-w-0">
                  <span className="text-[12px] text-[#74757B] truncate">{g.name}</span>
                  <span className="text-[22px] font-semibold text-ink dark:text-white tabular-nums mt-1">{Math.round(pct)}%</span>
                  <span className="text-[12px] text-[#9A9BA1] tabular-nums">{g.qty.toLocaleString()} units</span>
                  <div className="pt-3">
                    <div className="h-2 rounded-full bg-[#F1F1F3] dark:bg-white/[0.06] overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${Math.max(6, pct)}%`, backgroundColor: PALETTE[i] }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-5 pt-4 border-t border-[#F1F1F3] dark:border-white/[0.06] space-y-2.5 text-[13px]">
            {[
              ["Units a day", daily.length ? Math.round(range.scanned_items / daily.length).toLocaleString() : "–"],
              ["Average sale per unit", range.scanned_items ? usd((range.scanned_sales ?? range.store_sales) / range.scanned_items) : "–"],
              ["Top-shelf bottles", topShelf ? topShelf.qty.toLocaleString() : "–"],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between">
                <span className="text-[#74757B]">{k}</span>
                <span className="font-medium text-ink dark:text-white tabular-nums">{v}</span>
              </div>
            ))}
          </div>
        </Card>

        {/* Margin */}
        <Card title="Gross margin" action="Prices" onAction={() => onNavigateTab("inventory")} className="md:col-span-2 xl:col-span-1">
          <div className="flex items-center gap-2 mt-1.5">
            <span className="text-[28px] font-semibold tracking-tight text-ink dark:text-white tabular-nums">
              {range.tracked_margin != null ? `${(range.tracked_margin * 100).toFixed(1)}%` : "–"}
            </span>
            {range.tracked_margin != null && (
              <span className={`h-6 px-2 rounded-full text-[12px] font-medium inline-flex items-center ${range.tracked_margin >= 0.35 ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400" : "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400"}`}>
                goal 35%
              </span>
            )}
          </div>
          <div className="mt-3 space-y-2.5 text-[13px]">
            {[
              ["Profit on invoiced items", usd(range.tracked_profit)],
              ["Average day", usd(avgDay)],
              ["Best day", best ? `${usd0(best.amount)} · ${new Date(best.d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}` : "–"],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between">
                <span className="text-[#74757B]">{k}</span>
                <span className="font-medium text-ink dark:text-white tabular-nums">{v}</span>
              </div>
            ))}
          </div>
          <div className="mt-4 -mx-1 flex-1 flex items-end">
            <div className="w-full rounded-xl overflow-hidden bg-[#FAFAFB] dark:bg-white/[0.02] border border-[#F1F1F3] dark:border-white/[0.05] p-1">
              <LineChart data={daily} area height={96} />
            </div>
          </div>
        </Card>
      </div>

      {/* Row 2 */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {/* Stock health */}
        <Card title="Stock health" action="Inventory" onAction={() => onNavigateTab("inventory")}>
          <div className="flex items-center gap-2 mt-1.5">
            <span className="text-[28px] font-semibold tracking-tight text-ink dark:text-white tabular-nums">{okPct}%</span>
            <span className="text-[12px] text-[#9A9BA1]">of {inv.tracked} tracked items are OK</span>
          </div>
          <div className="mt-4 h-2.5 rounded-full bg-[#F1F1F3] dark:bg-white/[0.06] overflow-hidden flex gap-0.5">
            {[
              ["OK", "#10B981"],
              ["REORDER", "#F5B53D"],
              ["OUT", "#F2620F"],
              ["OVERSTOCK", "#8B5CF6"],
              ["NOT SELLING", "#CBD5E1"],
            ].map(([k, c]) => (counts[k] ? <div key={k} style={{ width: `${(counts[k] / tracked) * 100}%`, backgroundColor: c }} /> : null))}
          </div>
          <div className="mt-4 divide-y divide-[#F1F1F3] dark:divide-white/[0.06]">
            {[
              ["Out of stock", counts.OUT || 0, "#F2620F"],
              ["Reorder soon", counts.REORDER || 0, "#F5B53D"],
              ["Too much stock", counts.OVERSTOCK || 0, "#8B5CF6"],
              ["Not selling (60 days)", counts["NOT SELLING"] || 0, "#CBD5E1"],
            ].map(([k, n, c]) => (
              <button key={k as string} onClick={() => onNavigateTab("inventory")} className="w-full flex items-center gap-3 py-2.5 text-[13px]">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: c as string }} />
                <span className="flex-1 text-left text-[#3F4046] dark:text-[#D4D4D8]">{k}</span>
                <span className="font-medium text-ink dark:text-white tabular-nums">{n as number}</span>
              </button>
            ))}
          </div>
          <p className="mt-auto pt-3 text-[12px] text-[#9A9BA1]">Stock value {usd0(inv.stock_value || 0)} · {(inv.needs_count || 0).toLocaleString()} items never counted</p>
        </Card>

        {/* Categories */}
        <Card title="Sales by category" action="View all" onAction={() => onNavigateTab("inventory")}>
          <div className="mt-3 space-y-3">
            {fine.slice(0, 7).map((c) => {
              const conf = getCategoryConfig(c.category);
              return (
                <button key={c.category} onClick={() => onNavigateTab("inventory", { category: c.category })} className="w-full text-left group">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="flex items-center gap-2 text-[#3F4046] dark:text-[#D4D4D8] group-hover:text-ink dark:group-hover:text-white">
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: conf.hex }} />
                      {c.category}
                    </span>
                    <span className="font-medium text-ink dark:text-white tabular-nums">{usd0(c.amount)}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 rounded-full bg-[#F1F1F3] dark:bg-white/[0.06] overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${(c.amount / fineMax) * 100}%`, backgroundColor: conf.hex, opacity: 0.85 }} />
                  </div>
                </button>
              );
            })}
          </div>
        </Card>

        {/* Best sellers */}
        <Card title="Best sellers" action="Daily sales" onAction={() => onNavigateTab("dailysales")} className="md:col-span-2 xl:col-span-1">
          {topShelf && topShelf.amount > 0 && (
            <div className="mt-3 flex items-center gap-3 p-3 rounded-xl bg-[#FAFAFB] dark:bg-white/[0.03] border border-[#F1F1F3] dark:border-white/[0.05]">
              <span className="w-8 h-8 rounded-lg bg-accent-50 dark:bg-accent/10 text-accent flex items-center justify-center shrink-0">
                <Wine className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-ink dark:text-white">Top shelf {usd0(topShelf.amount)}</div>
                <div className="text-[12px] text-[#9A9BA1]">{topShelf.qty} bottles · {(topShelf.share * 100).toFixed(1)}% of sales</div>
              </div>
            </div>
          )}
          <div className="mt-2 divide-y divide-[#F1F1F3] dark:divide-white/[0.06]">
            {(range.top_items || []).slice(0, 6).map((it, i) => (
              <div key={it.name + i} className="flex items-center gap-3 py-2.5 text-[13px]">
                <span className="w-6 h-6 rounded-md bg-[#F4F4F5] dark:bg-white/[0.05] text-[11px] font-medium text-[#74757B] flex items-center justify-center shrink-0">{i + 1}</span>
                <span className="flex-1 min-w-0 truncate text-[#3F4046] dark:text-[#D4D4D8]">
                  {it.name}
                  {it.size && !it.name.toLowerCase().includes(String(it.size).toLowerCase()) ? <span className="text-[#9A9BA1]"> · {it.size}</span> : null}
                </span>
                <span className="text-[12px] text-[#9A9BA1] tabular-nums">×{it.qty}</span>
                <span className="w-16 text-right font-medium text-ink dark:text-white tabular-nums">{usd0(it.amount)}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
