// A small two-letter badge for the store's register department (LI = Liquor, BE = Beer, LO = Lottery...),
// each with its own icon and color, so the department reads at a glance in tables.
import type { LucideIcon } from "lucide-react";
import {
  Martini, Beer, Wine, Ticket, Cigarette, Flame, Wind, Scroll, CupSoda, Droplet, Zap, Citrus, Popcorn, Candy,
  IceCreamCone, Milk, Sandwich, ShoppingBasket, House, SprayCan, PawPrint, Pill, Cookie, Shirt, Apple, Fish, Package,
} from "lucide-react";

type Dept = { code: string; label: string; icon: LucideIcon; color: string };

// [pattern on the department name, badge]. First match wins; colors are the text/icon color, the fill is a light tint of it.
const DEPTS: [RegExp, Dept][] = [
  [/liquor|spirit/i, { code: "LI", label: "Liquor", icon: Martini, color: "#B45309" }],
  [/beer|rtd/i, { code: "BE", label: "Beer", icon: Beer, color: "#A16207" }],
  [/wine/i, { code: "WI", label: "Wine", icon: Wine, color: "#9D174D" }],
  [/lotter|scratch/i, { code: "LO", label: "Lottery", icon: Ticket, color: "#15803D" }],
  [/cigarette/i, { code: "CI", label: "Cigarettes", icon: Cigarette, color: "#57534E" }],
  [/cigar/i, { code: "CG", label: "Cigars & cigarillos", icon: Flame, color: "#9A3412" }],
  [/tobacco/i, { code: "TO", label: "Tobacco", icon: Cigarette, color: "#7C2D12" }],
  [/vape/i, { code: "VA", label: "Vape", icon: Wind, color: "#0F766E" }],
  [/paper|wrap/i, { code: "PW", label: "Papers & wraps", icon: Scroll, color: "#78716C" }],
  [/soda|cold drink|drinks/i, { code: "SO", label: "Soda & cold drinks", icon: CupSoda, color: "#DC2626" }],
  [/water/i, { code: "WA", label: "Water", icon: Droplet, color: "#0284C7" }],
  [/energy/i, { code: "EN", label: "Energy drinks", icon: Zap, color: "#4D7C0F" }],
  [/juice|mixer/i, { code: "JU", label: "Juice & mixers", icon: Citrus, color: "#EA580C" }],
  [/chip|dip|snack/i, { code: "CH", label: "Chips & dips", icon: Popcorn, color: "#CA8A04" }],
  [/candy|gum/i, { code: "CA", label: "Candy & gum", icon: Candy, color: "#DB2777" }],
  [/ice cream|bag ice/i, { code: "IC", label: "Ice cream & ice", icon: IceCreamCone, color: "#0891B2" }],
  [/dairy|cheese/i, { code: "DA", label: "Dairy & cheese", icon: Milk, color: "#2563EB" }],
  [/deli|sausage/i, { code: "DE", label: "Deli", icon: Sandwich, color: "#B91C1C" }],
  [/donut|cookie/i, { code: "DO", label: "Donuts & cookies", icon: Cookie, color: "#92400E" }],
  [/fruit|vegetable|vagetable|peanut/i, { code: "FR", label: "Fruit & veg", icon: Apple, color: "#16A34A" }],
  [/meat|fish/i, { code: "ME", label: "Meat & fish", icon: Fish, color: "#BE123C" }],
  [/vitamin|medicine/i, { code: "VI", label: "Vitamins & medicine", icon: Pill, color: "#7C3AED" }],
  [/pet/i, { code: "PE", label: "Pet food", icon: PawPrint, color: "#A16207" }],
  [/clean/i, { code: "CL", label: "Cleaning", icon: SprayCan, color: "#0369A1" }],
  [/household/i, { code: "HO", label: "Household", icon: House, color: "#4338CA" }],
  [/shirt/i, { code: "TS", label: "T-shirts", icon: Shirt, color: "#6D28D9" }],
  [/food|grocery/i, { code: "GR", label: "Grocery", icon: ShoppingBasket, color: "#65A30D" }],
  [/^misc/i, { code: "MI", label: "Misc", icon: Package, color: "#71717A" }],
];
const OTHER: Dept = { code: "MI", label: "Misc", icon: Package, color: "#71717A" };

export function deptOf(department?: string | null, category?: string | null): Dept | null {
  const d = String(department || "").trim(), c = String(category || "").trim();
  if (!d && !c) return null;
  // Lottery games are sometimes filed under another register department (e.g. "Cashbacks" under Liquor).
  if (/^lottery$/i.test(c)) return DEPTS.find(([re]) => re.test("lottery"))![1];
  for (const [re, v] of DEPTS) if (re.test(d)) return v;
  for (const [re, v] of DEPTS) if (re.test(c)) return v;
  return OTHER;
}

export default function DeptBadge({ department, category }: { department?: string | null; category?: string | null }) {
  const d = deptOf(department, category);
  if (!d) return <span className="inline-block w-[38px] shrink-0" />;
  const Icon = d.icon;
  return (
    <span title={department || d.label} aria-label={`Department: ${department || d.label}`}
      className="inline-flex shrink-0 items-center justify-center gap-[3px] h-[20px] w-[38px] rounded-md text-[10.5px] font-bold tracking-[0.02em] tabular-nums"
      style={{ color: d.color, backgroundColor: d.color + "1A", boxShadow: `inset 0 0 0 1px ${d.color}33` }}>
      <Icon className="w-3 h-3" strokeWidth={2.25} aria-hidden="true" />
      {d.code}
    </span>
  );
}
