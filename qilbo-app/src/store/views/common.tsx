// Shared bits for the store's Sales, Invoices, Inventory and Brain screens.
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { ArrowUpRight, ArrowDownRight, Loader2 } from "lucide-react";
import { cx } from "../ui";

export const usd = (n: number | null | undefined, d = 2) =>
  n == null || !Number.isFinite(n) ? "—" : (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export const usd0 = (n: number | null | undefined) => usd(n, 0);
export const pct = (m: number | null | undefined, d = 1) => (m == null || !Number.isFinite(m) ? "—" : `${(m * 100).toFixed(d)}%`);
export const num = (n: number | null | undefined) => (n == null ? "—" : Number(n).toLocaleString("en-US", { maximumFractionDigits: 1 }));
export const day = (d: string, o: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) =>
  d ? new Date(d.slice(0, 10) + "T12:00:00").toLocaleDateString("en-US", o) : "—";

// Load once, reload on demand.
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const run = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = (await fn()) as T & { status?: number; error?: string };
      if (r && r.status && r.status >= 400) setError(r.error || "Couldn’t load this. Try again.");
      else setData(r);
    } catch {
      setError("Couldn’t load this. Try again.");
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { run(); }, [run]);
  return { data, error, loading, reload: run };
}

export function Panel({ title, sub, right, children, className = "", pad = true }: { title?: string; sub?: string; right?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cx("bg-white dark:bg-[#141519] border border-[#EAEAEC] dark:border-white/[0.07] rounded-[20px] min-w-0", pad && "p-5", className)}>
      {(title || right) && (
        <div className={cx("flex items-start justify-between gap-3", !pad && "px-5 pt-5", "mb-4")}>
          <div className="min-w-0">
            {title && <h3 className="text-[14px] font-semibold tracking-tight">{title}</h3>}
            {sub && <p className="text-[12px] text-[#9A9BA1] mt-0.5">{sub}</p>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Delta({ v, invert = false }: { v: number | null | undefined; invert?: boolean }) {
  if (v == null || !Number.isFinite(v)) return null;
  const good = invert ? v <= 0 : v >= 0;
  return (
    <span className={cx("inline-flex items-center gap-0.5 h-6 px-2 rounded-full text-[12px] font-medium tabular-nums",
      good ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400" : "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400")}>
      {v >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
      {v >= 0 ? "+" : ""}{v.toFixed(1)}%
    </span>
  );
}

export function Stat({ label, value, sub, delta, icon, tone }: { label: string; value: ReactNode; sub?: ReactNode; delta?: number | null; icon?: ReactNode; tone?: "warn" | "bad" | "good" }) {
  return (
    <div className="bg-white dark:bg-[#141519] border border-[#EAEAEC] dark:border-white/[0.07] rounded-[20px] p-5 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-[#55565C] dark:text-[#A1A1AA] truncate">{label}</span>
        {icon && <span className="w-8 h-8 rounded-lg bg-[#F4F4F5] dark:bg-white/[0.05] text-[#74757B] flex items-center justify-center shrink-0">{icon}</span>}
      </div>
      <div className={cx("mt-2 text-[26px] font-semibold tracking-tight tabular-nums",
        tone === "bad" && "text-rose-600 dark:text-rose-400", tone === "warn" && "text-amber-600 dark:text-amber-400", tone === "good" && "text-emerald-600 dark:text-emerald-400")}>{value}</div>
      <div className="mt-1 flex items-center gap-2 text-[12px] text-[#9A9BA1] min-h-[24px]">{delta !== undefined && <Delta v={delta} />}<span className="truncate">{sub}</span></div>
    </div>
  );
}

export function Loading() {
  return <div className="h-64 flex items-center justify-center text-[#9A9BA1]"><Loader2 className="w-5 h-5 animate-spin" /></div>;
}
export function ErrorBox({ msg, retry }: { msg: string; retry: () => void }) {
  return (
    <div className="p-5 rounded-2xl bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[13px] flex items-center justify-between gap-3">
      {msg}<button onClick={retry} className="font-medium underline">Try again</button>
    </div>
  );
}

// Shown before a screen has data: what fills it and how to send it.
export function Empty({ icon, title, body, children }: { icon: ReactNode; title: string; body: string; children?: ReactNode }) {
  return (
    <div className="bg-white dark:bg-[#141519] border border-dashed border-[#DCDCE0] dark:border-white/10 rounded-[20px] px-6 py-14 text-center">
      <div className="mx-auto w-12 h-12 rounded-2xl bg-accent-50 dark:bg-accent/10 text-accent flex items-center justify-center">{icon}</div>
      <h3 className="mt-4 text-[17px] font-semibold tracking-tight">{title}</h3>
      <p className="mt-1.5 text-[13px] text-[#74757B] max-w-md mx-auto leading-relaxed">{body}</p>
      {children && <div className="mt-5 flex justify-center gap-2 flex-wrap">{children}</div>}
    </div>
  );
}

// Smooth daily line with hover read-out. Days with no report show as gaps on the axis, not as zero sales.
export function LineChart({ data, height = 200, money = true }: { data: { d: string; amount: number; has?: boolean }[]; height?: number; money?: boolean }) {
  const gid = useId().replace(/:/g, "");
  const [hover, setHover] = useState<number | null>(null);
  const pts0 = data.map((d, i) => ({ ...d, i })).filter((d) => d.has !== false);
  if (pts0.length < 2) return <div style={{ height }} className="flex items-center justify-center text-[12px] text-[#9A9BA1]">The chart starts after 2 days of sales.</div>;
  const W = 640, H = height, padX = 8, padY = 12;
  const max = Math.max(...pts0.map((d) => d.amount), 1) * 1.1;
  const x = (i: number) => padX + (i * (W - padX * 2)) / Math.max(1, data.length - 1);
  const y = (v: number) => H - padY - (v / max) * (H - padY * 2);
  const pts = pts0.map((d) => [x(d.i), y(d.amount)] as const);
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
  const ticks = [0, Math.floor((data.length - 1) / 2), data.length - 1];
  return (
    <div className="relative">
      {h && (
        <div className="absolute top-0 left-0 pointer-events-none">
          <span className="text-[12px] text-[#9A9BA1]">{day(h.d, { weekday: "short", month: "short", day: "numeric" })} · </span>
          <span className="text-[13px] font-semibold tabular-nums">{h.has === false ? "no report" : money ? usd(h.amount) : num(h.amount)}</span>
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full block mt-6" style={{ height }} onMouseLeave={() => setHover(null)}>
        {[0.25, 0.5, 0.75].map((g) => (
          <line key={g} x1={0} x2={W} y1={H * g} y2={H * g} stroke="currentColor" className="text-[#EFEFF1] dark:text-white/[0.06]" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
        ))}
        <defs>
          <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#F2620F" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#F2620F" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <path d={`${path} L${pts[n - 1][0]},${H} L${pts[0][0]},${H} Z`} fill={`url(#${gid})`} />
        <path d={path} fill="none" stroke="#F2620F" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        {data.map((d, i) => (
          <rect key={d.d} x={x(i) - W / data.length / 2} y={0} width={W / data.length} height={H} fill="transparent" onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)} />
        ))}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="#F2620F" strokeOpacity={0.35} vectorEffect="non-scaling-stroke" />}
      </svg>
      {hover != null && data[hover].has !== false && (
        <span className="absolute w-2.5 h-2.5 rounded-full bg-white border-2 border-accent -translate-x-1/2 -translate-y-1/2 pointer-events-none"
          style={{ left: `${(x(hover) / W) * 100}%`, top: 24 + y(data[hover].amount) }} />
      )}
      <div className="flex justify-between text-[11px] text-[#9A9BA1] mt-2">{ticks.map((t) => <span key={t}>{day(data[t].d)}</span>)}</div>
    </div>
  );
}

// Horizontal bars (categories, distributors, weekdays).
export function Bars({ rows, money = true, max: maxIn }: { rows: { label: string; value: number; note?: ReactNode }[]; money?: boolean; max?: number }) {
  const max = maxIn ?? Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-3">
      {rows.map((r, i) => (
        <li key={r.label + i}>
          <div className="flex items-center justify-between gap-3 text-[13px]">
            <span className="truncate">{r.label}</span>
            <span className="tabular-nums font-medium shrink-0">{money ? usd0(r.value) : num(r.value)}{r.note && <span className="ml-2 text-[12px] font-normal text-[#9A9BA1]">{r.note}</span>}</span>
          </div>
          <div className="mt-1.5 h-2 rounded-full bg-[#F4F4F5] dark:bg-white/[0.05] overflow-hidden">
            <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, opacity: 1 - Math.min(i, 6) * 0.1 }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function MarginPill({ m, target }: { m: number | null | undefined; target?: number }) {
  if (m == null) return <span className="text-[#B4B5BA]">—</span>;
  const t = target ?? 0.3;
  const cls = m < 0 ? "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300" : m < t ? "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300" : "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300";
  return <span className={cx("inline-flex h-6 px-2 items-center rounded-full text-[12px] font-medium tabular-nums", cls)}>{pct(m)}</span>;
}

export function Search({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
      className="h-9 w-full sm:w-64 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-white dark:bg-white/[0.03] text-[13px] placeholder:text-[#B4B5BA] focus:outline-none focus:border-[#F7A46E] focus:ring-4 focus:ring-accent/10" />
  );
}
