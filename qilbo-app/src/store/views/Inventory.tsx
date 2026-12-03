import { useMemo, useState } from "react";
import { Package, AlertTriangle, CircleDollarSign, Moon, Download, ArrowUpDown } from "lucide-react";
import { storeApi, type Me, type InventoryView, type InvItem } from "../api";
import { Button, Chip, cx } from "../ui";
import GetData from "./GetData";
import { useLoad, Panel, Stat, MarginPill, Loading, ErrorBox, Empty, Search, usd, num, day } from "./common";

type Filter = "all" | "under" | "loss" | "no_cost" | "not_selling" | "selling";
type Sort = "sales" | "margin" | "name";
const GOAL_LABEL: Record<string, string> = { spirits: "Liquor", beer: "Beer", wine: "Wine", other: "Other" };

export default function Inventory({ onUpload, me, onConnections, reloadMe, onImport }: { onUpload: () => void; me: Me; onConnections: () => void; reloadMe: () => void; onImport?: () => void }) {
  const { data, error, loading, reload } = useLoad<InventoryView>(() => storeApi.inventory());
  const [filter, setFilter] = useState<Filter>("all");
  const [cat, setCat] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("sales");
  const [limit, setLimit] = useState(60);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const f: Record<Filter, (i: InvItem) => boolean> = {
      all: () => true, under: (i) => i.flag === "under" || i.flag === "loss", loss: (i) => i.flag === "loss", no_cost: (i) => i.flag === "no_cost",
      not_selling: (i) => !i.sold30, selling: (i) => i.sold30 > 0,
    };
    const out = (data?.items || []).filter((i) => f[filter](i) && (!cat || (i.category || "Uncategorized") === cat) && (!s || `${i.name} ${i.size || ""}`.toLowerCase().includes(s)));
    out.sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) : sort === "margin" ? (a.margin ?? 9) - (b.margin ?? 9) : (b.sales30 || 0) - (a.sales30 || 0) || a.name.localeCompare(b.name));
    return out;
  }, [data, filter, cat, q, sort]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox msg={error} retry={reload} />;
  if (!data || data.empty)
    return (
      <Empty icon={<Package className="w-5 h-5" />} title="No items yet"
        body="Export your item list from your POS (CSV or Excel, with cost and price if you have them). Qilbo checks every item against your margin goals and shows what to fix.">
        <GetData me={me} kind="items" onUpload={onUpload} onConnections={onConnections} reload={reloadMe} onImport={onImport} />
      </Empty>
    );

  const sm = data.summary;
  const fixes = data.items.filter((i) => i.fix_price != null && (i.flag === "under" || i.flag === "loss"));
  const download = () => {
    const head = "Item,Size,Category,Cost,Price now,Margin now,Goal,New price,New margin\n";
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const body = fixes.map((i) => [i.name, i.size, i.category, i.cost, i.price, i.margin != null ? (i.margin * 100).toFixed(1) + "%" : "", (i.target * 100).toFixed(0) + "%", i.fix_price,
      i.cost && i.fix_price ? (((i.fix_price - i.cost) / i.fix_price) * 100).toFixed(1) + "%" : ""].map(esc).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([head + body], { type: "text/csv" }));
    a.download = "price-fixes.csv";
    a.click();
  };
  const chip = (id: Filter, label: string, n?: number) => (
    <Chip selected={filter === id} onClick={() => { setFilter(id); setLimit(60); }}>{label}{n != null && <span className="text-[12px] opacity-70 tabular-nums">{n}</span>}</Chip>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-tight">Inventory</h2>
          <p className="text-[13px] text-[#8A8B91]">Margin goals: {Object.entries(data.goals).map(([k, v]) => `${GOAL_LABEL[k] || k} ${v}%`).join(" · ")}</p>
        </div>
        {fixes.length > 0 && <Button kind="ghost" onClick={download}><Download className="w-4 h-4" /> Price fixes (CSV)</Button>}
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <Stat label="Items" icon={<Package className="w-4 h-4" />} value={num(sm.n)} sub={`${num(sm.costed)} with a cost · ${num(sm.priced)} with a price`} />
        <Stat label="Under your goal" icon={<AlertTriangle className="w-4 h-4" />} value={num(sm.under + sm.loss)} tone={sm.under + sm.loss ? "warn" : "good"} sub={sm.loss ? `${sm.loss} sell below cost` : "priced below the margin goal"} />
        <Stat label="No cost yet" icon={<CircleDollarSign className="w-4 h-4" />} value={num(sm.no_cost)} sub="comes in with invoices" />
        <Stat label="Not selling" icon={<Moon className="w-4 h-4" />} value={num(sm.not_selling)} sub="no sales in 30 days" />
      </div>

      <Panel pad={false}>
        <div className="p-5 pb-3 flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            {chip("all", "All", sm.n)}
            {chip("under", "Under goal", sm.under + sm.loss)}
            {sm.loss > 0 && chip("loss", "Below cost", sm.loss)}
            {chip("no_cost", "No cost", sm.no_cost)}
            {chip("selling", "Selling", sm.selling)}
            {chip("not_selling", "Not selling", sm.not_selling)}
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <Search value={q} onChange={(v) => { setQ(v); setLimit(60); }} placeholder="Search items" />
            <select value={cat} onChange={(e) => setCat(e.target.value)} className="h-9 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-white dark:bg-[#141519] text-[13px]">
              <option value="">All categories</option>
              {data.categories.map((c) => <option key={c.name} value={c.name}>{c.name} ({c.n})</option>)}
            </select>
            <button onClick={() => setSort(sort === "sales" ? "margin" : sort === "margin" ? "name" : "sales")} className="h-9 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 text-[13px] inline-flex items-center gap-1.5 text-[#55565C] dark:text-[#A1A1AA]">
              <ArrowUpDown className="w-3.5 h-3.5" /> {sort === "sales" ? "Best sellers first" : sort === "margin" ? "Lowest margin first" : "A to Z"}
            </button>
            <span className="text-[12px] text-[#9A9BA1] ml-auto">{num(rows.length)} items</span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[12px] text-[#9A9BA1] border-y border-[#F1F1F3] dark:border-white/[0.06]">
                <th className="font-medium px-3 sm:px-5 py-2.5">Item</th>
                <th className="font-medium px-3 py-2.5 text-right hidden sm:table-cell">Cost</th>
                <th className="font-medium px-3 py-2.5 text-right">Price</th>
                <th className="font-medium px-3 py-2.5 text-right">Margin</th>
                <th className="font-medium px-3 py-2.5 text-right hidden sm:table-cell">Price for goal</th>
                <th className="font-medium px-3 sm:px-5 py-2.5 text-right hidden sm:table-cell">Sold, 30 days</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, limit).map((i) => (
                <tr key={i.id} className="border-b border-[#F6F6F7] dark:border-white/[0.04] last:border-0">
                  <td className="px-3 sm:px-5 py-2.5">
                    <div className="truncate max-w-[180px] sm:max-w-[300px]">{i.name}{i.size ? <span className="text-[#9A9BA1]"> · {i.size}</span> : null}</div>
                    <div className="text-[12px] text-[#9A9BA1] truncate max-w-[180px] sm:max-w-[300px]">
                      <span className="sm:hidden">cost {usd(i.cost)} · {i.sold30 || 0} sold{i.fix_price != null && (i.flag === "under" || i.flag === "loss") ? <span className="text-accent font-medium"> · → {usd(i.fix_price)}</span> : null}</span>
                      <span className="hidden sm:inline">{i.category || "Uncategorized"}{i.last_sold ? ` · last sold ${day(i.last_sold)}` : ""}</span>
                    </div>
                  </td>
                  <td className={cx("px-3 py-2.5 text-right tabular-nums hidden sm:table-cell", i.cost == null && "text-[#B4B5BA]")}>{usd(i.cost)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{usd(i.price)}</td>
                  <td className="px-3 py-2.5 text-right"><MarginPill m={i.margin} target={i.target} /></td>
                  <td className="px-3 py-2.5 text-right tabular-nums hidden sm:table-cell">
                    {i.fix_price != null && (i.flag === "under" || i.flag === "loss") ? <span className="font-medium text-accent">{usd(i.fix_price)}</span> : <span className="text-[#B4B5BA]">—</span>}
                  </td>
                  <td className="px-3 sm:px-5 py-2.5 text-right tabular-nums hidden sm:table-cell">{i.sold30 ? num(i.sold30) : <span className="text-[#B4B5BA]">0</span>}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={6} className="px-5 py-8 text-center text-[13px] text-[#9A9BA1]">Nothing here.</td></tr>}
            </tbody>
          </table>
        </div>
        {rows.length > limit && (
          <div className="p-4 text-center border-t border-[#F1F1F3] dark:border-white/[0.06]">
            <Button kind="ghost" onClick={() => setLimit(limit + 100)}>Show more ({num(rows.length - limit)} left)</Button>
          </div>
        )}
      </Panel>
    </div>
  );
}
