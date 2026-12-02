import { useState } from "react";
import { BarChart3, Receipt, Bell } from "lucide-react";
import { QilboLogo } from "../components/ui/QilboLogo";
import { storeApi, go } from "./api";
import { Button, Field, Input } from "./ui";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="qd min-h-screen bg-[#F5F5F7] dark:bg-[#0E0F12] flex">
      <div className="hidden lg:flex w-[44%] max-w-[560px] bg-ink text-white p-10 flex-col justify-between relative overflow-hidden">
        <div className="absolute -right-24 -top-24 w-80 h-80 rounded-full bg-accent/30 blur-3xl" />
        <div className="absolute -left-10 bottom-10 w-72 h-72 rounded-full bg-[#F5B53D]/10 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <QilboLogo layout="icon" showTagline={false} size="sm" />
          <span className="text-[16px] font-semibold tracking-tight">Qilbo</span>
        </div>
        <div className="relative space-y-7">
          <h2 className="text-[34px] leading-[1.1] font-semibold tracking-tight">Your store’s numbers, every morning, without the paperwork.</h2>
          <div className="space-y-4 text-[14px] text-white/75">
            {[
              [BarChart3, "Sales, margin and stock from your POS reports"],
              [Receipt, "Invoices read for you, from paper, email or Gmail"],
              [Bell, "A short morning brief on Telegram or email"],
            ].map(([I, t]) => {
              const Icon = I as typeof Bell;
              return (
                <div key={t as string} className="flex items-center gap-3">
                  <span className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center"><Icon className="w-4 h-4" /></span>
                  <span>{t as string}</span>
                </div>
              );
            })}
          </div>
        </div>
        <p className="relative text-[12px] text-white/40">Set up takes about 5 minutes.</p>
      </div>
      <div className="flex-1 flex items-center justify-center p-5">
        <div className="w-full max-w-[420px]">{children}</div>
      </div>
    </div>
  );
}

function Errors({ list }: { list: string[] }) {
  if (!list.length) return null;
  return (
    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[13px] space-y-0.5">
      {list.map((e) => <div key={e}>{e}</div>)}
    </div>
  );
}

export function Signup({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ name: "", store_name: "", email: "", phone: "", password: "", agree: false });
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors([]);
    const r = await storeApi.signup(f);
    setBusy(false);
    if (r.status === 200) onDone();
    else setErrors(r.errors || [r.error || "Something went wrong. Try again."]);
  };
  return (
    <Shell>
      <div className="lg:hidden flex items-center gap-2.5 mb-8"><QilboLogo layout="icon" showTagline={false} size="sm" /><span className="font-semibold text-[16px]">Qilbo</span></div>
      <h1 className="text-[26px] font-semibold tracking-tight text-ink dark:text-white">Create your store account</h1>
      <p className="text-[14px] text-[#74757B] mt-1.5">Free while you’re in the pilot. No card needed.</p>
      <form onSubmit={submit} className="mt-7 space-y-4">
        <Errors list={errors} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Your name"><Input value={f.name} onChange={set("name")} autoComplete="name" placeholder="Sam Lee" /></Field>
          <Field label="Store name"><Input value={f.store_name} onChange={set("store_name")} autoComplete="organization" placeholder="Casper Spirits" /></Field>
        </div>
        <Field label="Email"><Input type="email" value={f.email} onChange={set("email")} autoComplete="email" placeholder="you@store.com" /></Field>
        <Field label="Mobile phone"><Input type="tel" value={f.phone} onChange={set("phone")} autoComplete="tel" placeholder="(555) 555-0100" /></Field>
        <Field label="Password" hint="At least 8 characters"><Input type="password" value={f.password} onChange={set("password")} autoComplete="new-password" /></Field>
        <label className="flex items-start gap-2.5 text-[13px] text-[#55565C] dark:text-[#A1A1AA]">
          <input type="checkbox" checked={f.agree} onChange={set("agree")} className="mt-0.5 w-4 h-4 accent-[#F2620F]" />
          <span>I agree to the <a className="text-accent hover:underline" href="https://qilbo.pages.dev/terms.html" target="_blank" rel="noreferrer">Terms</a> and <a className="text-accent hover:underline" href="https://qilbo.pages.dev/privacy.html" target="_blank" rel="noreferrer">Privacy Policy</a>.</span>
        </label>
        <Button type="submit" disabled={busy} className="w-full h-11">{busy ? "Creating your account…" : "Create account"}</Button>
        <p className="text-center text-[13px] text-[#74757B]">
          Already have an account? <button type="button" onClick={() => go("/start/login")} className="text-accent font-medium hover:underline">Sign in</button>
        </p>
      </form>
    </Shell>
  );
}

export function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await storeApi.login(email, password);
    setBusy(false);
    if (r.status === 200) onDone();
    else setErrors(r.errors || ["Wrong email or password."]);
  };
  return (
    <Shell>
      <div className="lg:hidden flex items-center gap-2.5 mb-8"><QilboLogo layout="icon" showTagline={false} size="sm" /><span className="font-semibold text-[16px]">Qilbo</span></div>
      <h1 className="text-[26px] font-semibold tracking-tight text-ink dark:text-white">Welcome back</h1>
      <p className="text-[14px] text-[#74757B] mt-1.5">Sign in to your store.</p>
      <form onSubmit={submit} className="mt-7 space-y-4">
        <Errors list={errors} />
        <Field label="Email"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></Field>
        <Field label="Password"><Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></Field>
        <Button type="submit" disabled={busy} className="w-full h-11">{busy ? "Signing in…" : "Sign in"}</Button>
        <p className="text-center text-[13px] text-[#74757B]">
          New to Qilbo? <button type="button" onClick={() => go("/start")} className="text-accent font-medium hover:underline">Create an account</button>
        </p>
      </form>
    </Shell>
  );
}
