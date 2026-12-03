import { useMemo, useState } from "react";
import { Receipt, TrendingUp, TrendingDown, Truck, X, FileText, Link2 } from "lucide-react";
import { storeApi, type Me, type InvoicesView, type InvoiceDetail } from "../api";
import { cx } from "../ui";
import GetData from "./GetData";
import { useLoad, Panel, Stat, Bars, MarginPill, Loading, ErrorBox, Empty, Search, usd, usd0, num, day } from "./common";

export default function Invoices({ onUpload, target = 0.35, me, onConnections, reloadMe, onImport }: { onUpload: () => void; target?: number; me: Me; onConnections: () => void; reloadMe: () => void; onImport?: () => void }) {
  const { data, error, loading, reload } = useLoad<InvoicesView>(() => storeApi.invoices());
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data?.invoices || []).filter((i) => !s || `${i.distributor} ${i.invoice_no}`.toLowerCase().includes(s));
  }, [data, q]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox msg={error} retry={reload} />;
  if (!data || data.empty)
    return (
      <Empty icon={<Receipt className="w-5 h-5" />} title="No invoices yet"
        body="Send a photo or PDF of a distributor invoice, forward the invoice email, or let Qilbo read them from Gmail. Each one updates your costs, and you’ll see spend by distributor and every cost change here.">
        <GetData me={me} kind="invoices" onUpload={onUpload} onConnections={onConnections} reload={reloadMe} onImport={onImport} />
      </Empty>
    );

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[20px] font-semibold tracking-tight">Invoices</h2>
        <p className="text-[13px] text-[#8A8B91]">{data.invoices.length} read · latest {day(data.last, { month: "short", day: "numeric", year: "numeric" })}</p>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <Stat label="Spend, last 30 days" icon={<Receipt className="w-4 h-4" />} value={usd0(data.spend30)} sub={`${data.count30} invoice${data.count30 === 1 ? "" : "s"}`} />
        <Stat label="Distributors" icon={<Truck className="w-4 h-4" />} value={data.distributors.length} sub={data.distributors[0] ? `Most: ${data.distributors[0].name}` : ""} />
        <Stat label="Costs went up" icon={<TrendingUp className="w-4 h-4" />} value={data.ups} tone={data.ups ? "warn" : undefined} sub="items, last 90 days" />
        <Stat label="Costs went down" icon={<TrendingDown className="w-4 h-4" />} value={data.downs} tone={data.downs ? "good" : undefined} sub="items, last 90 days" />
      </div>

      <div className="grid xl:grid-cols-2 gap-4">
        <Panel title="Spend by month">
          {data.months.length ? <MonthBars months={data.months} /> : <p className="text-[13px] text-[#9A9BA1]">No dated invoices yet.</p>}
        </Panel>
        <Panel title="By distributor" sub="All invoices read">
          <Bars rows={data.distributors.slice(0, 7).map((d) => ({ label: d.name, value: d.total, note: `${d.n}×` }))} />
        </Panel>
      </div>

      {data.changes.length > 0 && (
        <Panel title="Cost changes" sub="Newest invoice cost against the one before it" pad={false}>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[12px] text-[#9A9BA1] border-y border-[#F1F1F3] dark:border-white/[0.06]">
                  <th className="font-medium px-3 sm:px-5 py-2.5">Item</th>
                  <th className="font-medium px-3 py-2.5 hidden sm:table-cell">Date</th>
                  <th className="font-medium px-3 py-2.5 text-right hidden sm:table-cell">Was</th>
                  <th className="font-medium px-3 py-2.5 text-right">Now</th>
                  <th className="font-medium px-3 py-2.5 text-right">Change</th>
                  <th className="font-medium px-3 py-2.5 text-right hidden sm:table-cell">Shelf price</th>
                  <th className="font-medium px-3 sm:px-5 py-2.5 text-right">Margin now</th>
                </tr>
              </thead>
              <tbody>
                {data.changes.slice(0, 15).map((c, i) => (
                  <tr key={c.name + i} className="border-b border-[#F6F6F7] dark:border-white/[0.04] last:border-0">
                    <td className="px-3 sm:px-5 py-2.5"><div className="truncate max-w-[150px] sm:max-w-[260px]">{c.name}{c.size ? <span className="text-[#9A9BA1]"> · {c.size}</span> : null}</div><div className="text-[12px] text-[#9A9BA1] truncate max-w-[150px] sm:max-w-none"><span className="sm:hidden">was {usd(c.was)} · </span>{c.distributor}</div></td>
                    <td className="px-3 py-2.5 text-[#74757B] whitespace-nowrap hidden sm:table-cell">{day(c.date)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[#74757B] hidden sm:table-cell">{usd(c.was)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-medium">{usd(c.now)}</td>
                    <td className={cx("px-3 py-2.5 text-right tabular-nums font-medium", c.diff > 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400")}>{c.diff > 0 ? "+" : ""}{c.pct}%</td>
                    <td className="px-3 py-2.5 text-right tabular-nums hidden sm:table-cell">{usd(c.price)}</td>
                    <td className="px-3 sm:px-5 py-2.5 text-right"><MarginPill m={c.margin} target={target} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <Panel title="All invoices" right={<Search value={q} onChange={setQ} placeholder="Search distributor or number" />} pad={false}>
        <ul className="divide-y divide-[#F1F1F3] dark:divide-white/[0.06] border-t border-[#F1F1F3] dark:border-white/[0.06]">
          {list.slice(0, 100).map((i) => (
            <li key={i.id}>
              <button onClick={() => setOpen(i.id)} className="w-full px-5 py-3 flex items-center gap-3 text-left hover:bg-[#FAFAFB] dark:hover:bg-white/[0.02] transition">
                <span className="w-9 h-9 rounded-xl bg-[#F4F4F5] dark:bg-white/[0.05] text-[#74757B] flex items-center justify-center shrink-0"><FileText className="w-4 h-4" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium truncate">{i.distributor || "Unknown distributor"}</span>
                  <span className="block text-[12px] text-[#9A9BA1] truncate">#{i.invoice_no || "—"} · {day(i.invoice_date || i.created_at)} · {i.lines} lines{i.lines - i.matched > 0 ? ` · ${i.lines - i.matched} not matched` : ""}</span>
                </span>
                <span className="text-[14px] font-semibold tabular-nums">{usd(i.total)}</span>
              </button>
            </li>
          ))}
          {!list.length && <li className="px-5 py-6 text-[13px] text-[#9A9BA1]">Nothing matches “{q}”.</li>}
        </ul>
      </Panel>

      {open != null && <Drawer id={open} target={target} onClose={() => setOpen(null)} />}
    </div>
  );
}

function MonthBars({ months }: { months: { m: string; total: number; n: number }[] }) {
  const max = Math.max(...months.map((m) => m.total), 1);
  return (
    <div className="flex items-end gap-3 h-44">
      {months.map((m, i) => (
        <div key={m.m} className="flex-1 flex flex-col items-center gap-2 min-w-0 h-full justify-end">
          <span className="text-[11px] tabular-nums text-[#74757B]">{usd0(m.total)}</span>
          <div className={cx("w-full max-w-[56px] rounded-t-lg", i === months.length - 1 ? "bg-accent" : "bg-accent/25")} style={{ height: `${Math.max(4, (m.total / max) * 100)}%` }} />
          <span className="text-[11px] text-[#9A9BA1]">{new Date(m.m + "-15T12:00:00").toLocaleDateString("en-US", { month: "short" })}</span>
        </div>
      ))}
    </div>
  );
}

function Drawer({ id, onClose, target }: { id: number; onClose: () => void; target: number }) {
  const { data, error, loading, reload } = useLoad<InvoiceDetail>(() => storeApi.invoice(id), [id]);
  const inv = data?.invoice;
  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <div className="relative w-full max-w-[640px] h-full bg-white dark:bg-[#141519] shadow-2xl overflow-y-auto">
        <div className="sticky top-0 bg-white/95 dark:bg-[#141519]/95 backdrop-blur px-5 py-4 border-b border-[#F1F1F3] dark:border-white/[0.06] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[16px] font-semibold truncate">{inv?.distributor || "Invoice"}</div>
            <div className="text-[12px] text-[#9A9BA1]">{inv ? `#${inv.invoice_no || "—"} · ${day(inv.invoice_date || "", { month: "short", day: "numeric", year: "numeric" })} · ${usd(inv.total)}` : ""}</div>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-[#F4F4F5] dark:hover:bg-white/[0.05]" aria-label="Close"><X className="w-4 h-4" /></button>
        </div>
        {loading && !data ? <Loading /> : error ? <div className="p-5"><ErrorBox msg={error} retry={reload} /></div> : (
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[12px] text-[#9A9BA1] border-b border-[#F1F1F3] dark:border-white/[0.06]">
                <th className="font-medium px-3 sm:px-5 py-2.5">Item</th>
                <th className="font-medium px-2 py-2.5 text-right">Qty</th>
                <th className="font-medium px-2 py-2.5 text-right">Cost</th>
                <th className="font-medium px-2 py-2.5 text-right">Price</th>
                <th className="font-medium px-3 sm:px-5 py-2.5 text-right">Margin</th>
              </tr>
            </thead>
            <tbody>
              {data?.lines.map((l) => (
                <tr key={l.id} className="border-b border-[#F6F6F7] dark:border-white/[0.04]">
                  <td className="px-3 sm:px-5 py-2.5">
                    <div className="truncate max-w-[260px]">{l.product || l.description}</div>
                    <div className="text-[12px] text-[#9A9BA1] truncate max-w-[260px] flex items-center gap-1">
                      {l.product_id ? <><Link2 className="w-3 h-3" /> {l.description}</> : <span className="text-amber-600 dark:text-amber-400">Not matched to an item yet</span>}
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums whitespace-nowrap">{l.cases ? `${num(l.cases)} cs` : ""}{l.bottles ? <div className="text-[12px] text-[#9A9BA1]">{num(l.bottles)} units</div> : null}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{usd(l.unit_cost)}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{usd(l.price)}</td>
                  <td className="px-3 sm:px-5 py-2.5 text-right"><MarginPill m={l.margin} target={target} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
