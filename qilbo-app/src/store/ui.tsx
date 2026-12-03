// Small building blocks for the new-store screens, in the same calm style as the dashboard.
import type { ReactNode, InputHTMLAttributes } from "react";
import { Check } from "lucide-react";

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={cx("bg-white dark:bg-[#141519] border border-[#EAEAEC] dark:border-white/[0.07] rounded-[20px]", className)}>{children}</div>;
}

export function Button({ children, onClick, kind = "primary", type = "button", disabled, className = "", href }: {
  children: ReactNode; onClick?: () => void; kind?: "primary" | "ghost" | "dark" | "link"; type?: "button" | "submit"; disabled?: boolean; className?: string; href?: string;
}) {
  const cls = cx(
    "inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-[13px] font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed",
    kind === "primary" && "bg-accent hover:bg-accent-600 text-white shadow-[0_1px_2px_rgba(0,0,0,0.08)]",
    kind === "dark" && "bg-ink hover:bg-black text-white",
    kind === "ghost" && "bg-white dark:bg-transparent border border-[#E4E4E7] dark:border-white/10 text-[#3F4046] dark:text-[#D4D4D8] hover:bg-[#F6F6F7] dark:hover:bg-white/[0.05]",
    kind === "link" && "h-auto px-0 text-accent hover:underline",
    className,
  );
  if (href) return <a href={href} onClick={onClick} className={cls} target={href.startsWith("http") || href.startsWith("/api/") ? "_blank" : undefined} rel="noreferrer">{children}</a>;
  return <button type={type} onClick={onClick} disabled={disabled} className={cls}>{children}</button>;
}

export function Field({ label, hint, children, className = "" }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <span className="block text-[13px] font-medium text-[#3F4046] dark:text-[#D4D4D8] mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-[12px] text-[#9A9BA1] mt-1">{hint}</span>}
    </label>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cx(
        "w-full h-10 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-white dark:bg-white/[0.03] text-[14px] text-ink dark:text-white placeholder:text-[#B4B5BA] focus:outline-none focus:border-[#F7A46E] focus:ring-4 focus:ring-accent/10 transition",
        props.className,
      )}
    />
  );
}

// A big tappable answer (icon, title, one line), used for single and multiple choice.
export function Choice({ selected, onClick, icon, title, sub, compact = false }: { selected: boolean; onClick: () => void; icon?: ReactNode; title: string; sub?: string; compact?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        "relative text-left rounded-2xl border transition flex items-center gap-3",
        compact ? "px-3.5 py-3" : "p-4",
        selected
          ? "border-accent bg-accent-50/60 dark:bg-accent/10 ring-4 ring-accent/10"
          : "border-[#E4E4E7] dark:border-white/10 bg-white dark:bg-white/[0.02] hover:border-[#CFCFD4] dark:hover:border-white/20",
      )}
    >
      {icon && (
        <span className={cx("w-9 h-9 rounded-xl flex items-center justify-center shrink-0", selected ? "bg-white text-accent dark:bg-[#141519]" : "bg-[#F4F4F5] dark:bg-white/[0.05] text-[#55565C] dark:text-[#A1A1AA]")}>{icon}</span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-medium text-ink dark:text-white leading-snug">{title}</span>
        {sub && <span className="block text-[12px] text-[#74757B] mt-0.5 leading-snug">{sub}</span>}
      </span>
      {selected && (
        <span className="w-5 h-5 rounded-full bg-accent text-white flex items-center justify-center shrink-0">
          <Check className="w-3 h-3" strokeWidth={3} />
        </span>
      )}
    </button>
  );
}

export function Chip({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        "h-9 px-3.5 rounded-full border text-[13px] transition inline-flex items-center gap-1.5",
        selected ? "border-accent bg-accent-50 text-[#B5470A] dark:bg-accent/10 dark:text-[#FDBA8C] font-medium" : "border-[#E4E4E7] dark:border-white/10 text-[#3F4046] dark:text-[#D4D4D8] hover:border-[#CFCFD4]",
      )}
    >
      {selected && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
      {children}
    </button>
  );
}

export function Segmented<T extends string>({ value, onChange, options, full = false }: { value: T | null | undefined; onChange: (v: T) => void; options: { value: T; label: string }[]; full?: boolean }) {
  return (
    <div className={cx("p-1 rounded-xl bg-[#F4F4F5] dark:bg-white/[0.05] gap-0.5", full ? "grid w-full sm:w-auto sm:inline-grid" : "inline-flex flex-wrap")} style={full ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, auto))` } : undefined}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cx(
            "h-7 px-3 rounded-lg text-[12px] font-medium transition whitespace-nowrap",
            value === o.value ? "bg-white dark:bg-[#1F2026] text-ink dark:text-white shadow-[0_1px_2px_rgba(0,0,0,0.06)]" : "text-[#74757B] hover:text-ink dark:hover:text-white",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Note({ children, tone = "info", icon }: { children: ReactNode; tone?: "info" | "good" | "warn"; icon?: ReactNode }) {
  return (
    <div
      className={cx(
        "flex gap-3 p-3.5 rounded-2xl text-[13px] leading-relaxed",
        tone === "info" && "bg-[#F7F7F8] dark:bg-white/[0.03] text-[#3F4046] dark:text-[#D4D4D8]",
        tone === "good" && "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
        tone === "warn" && "bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300",
      )}
    >
      {icon && <span className="shrink-0 mt-0.5">{icon}</span>}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function Copy({ text }: { text: string }) {
  return (
    <button
      type="button"
      onClick={() => navigator.clipboard?.writeText(text)}
      className="h-8 px-3 rounded-lg border border-[#E4E4E7] dark:border-white/10 text-[12px] font-medium text-[#3F4046] dark:text-[#D4D4D8] hover:bg-[#F6F6F7] dark:hover:bg-white/[0.05]"
    >
      Copy
    </button>
  );
}
