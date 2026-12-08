// Calls for a new store's own account (/api/store/*). Uses the qs session cookie.
export type Distributor = { name: string; method: "paper" | "email" | "portal" | "not_sure"; email?: string; portal?: string };
export type Answers = {
  store?: { name?: string; type?: string | null; address?: string; city?: string; state?: string; zip?: string; phone?: string; registers?: number; open?: string; close?: string };
  pos?: { name?: string | null; other?: string; export_items?: string | null; back_office?: string | null };
  sales?: { source?: string | null; email?: string; when?: string; match?: { from: string; subject: string } };
  invoices?: { distributors?: Distributor[] };
  inbox?: { email?: string; provider?: string | null; choice?: string | null };
  notify?: { channels?: string[]; email?: string; topics?: string[]; brief_time?: string };
  goals?: { spirits?: number; beer?: number; wine?: number; other?: number; lottery?: number; tobacco?: number; problems?: string[]; notes?: string };
};
export type Me = {
  user: { name: string; email: string };
  store: { id: number; code: string; name: string; city: string | null; state: string | null; pos: string | null; status: string };
  onboarding: { answers: Answers; step: number; done: boolean; steps: string[] };
  options: { store_types: string[]; pos: string[]; distributors: string[]; topics: string[]; problems: string[] };
  channels: {
    forward_email: string; telegram: boolean; telegram_link: string | null; upload_page: string;
    gmail: { account: string; status: string; last_sync: string | null; note: string | null } | null;
    gmail_available: boolean; email_sending: boolean;
  };
  files: { counts: Record<string, number>; ready: boolean; steps?: unknown };
  stats: { products: { n: number; costed: number }; sales: { days: number; first: string | null; last: string | null; amount: number }; invoices: { n: number }; counted: number } | null;
  recent_files: { id: number; kind: string; file_name: string; source: string; report_date: string | null; status: string; created_at: string }[];
};

async function req<T>(path: string, init: RequestInit = {}): Promise<T & { ok?: boolean; errors?: string[]; error?: string; status?: number }> {
  const headers = new Headers(init.headers || {});
  if (init.body && !(init.body instanceof FormData)) headers.set("content-type", "application/json");
  const res = await fetch(path, { ...init, headers, credentials: "include" });
  const data = await res.json().catch(() => ({}));
  return { ...data, status: res.status };
}

export const storeApi = {
  me: () => req<Me>("/api/store/me"),
  signup: (b: Record<string, unknown>) => req<{ code: string }>("/api/store/signup", { method: "POST", body: JSON.stringify(b) }),
  login: (email: string, password: string) => req<object>("/api/store/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  logout: () => req<object>("/api/store/logout", { method: "POST" }),
  save: (answers: Answers, step: number) => req<{ answers: Answers; step: number }>("/api/store/onboarding", { method: "PUT", body: JSON.stringify({ answers, step }) }),
  finish: () => req<object>("/api/store/onboarding/finish", { method: "POST" }),
  upload: (file: File, kind: string) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("kind", kind);
    return req<{ id: number; kind: string }>("/api/store/upload", { method: "POST", body: fd });
  },
  gmailSync: (days?: number) => req<{ saved: number; found: number; results?: { file: string; kind: string; status: string }[] }>("/api/store/gmail/sync", { method: "POST", body: JSON.stringify({ days }) }),
  gmailSamples: () => req<{ account: string; samples: GmailSample[]; match: ReportMatch | null }>("/api/store/gmail/samples"),
  importScan: (from: string, to: string, match?: ReportMatch) => req<{ ids: string[]; account: string; more: boolean }>("/api/store/gmail/import/scan", { method: "POST", body: JSON.stringify({ from, to, match }) }),
  importBatch: (from: string, to: string, ids: string[], match?: ReportMatch) =>
    req<{ results: { id: string; subject?: string; date: string | null; skipped?: string; error?: string; files: { file: string; status: string; saved?: boolean }[] }[] }>("/api/store/gmail/import/batch", { method: "POST", body: JSON.stringify({ from, to, ids, match }) }),
  gmailDisconnect: () => req<object>("/api/store/gmail/disconnect", { method: "POST" }),
  sales: (start?: string, end?: string) => req<SalesView>(`/api/store/view/sales${start && end ? `?start=${start}&end=${end}` : ""}`),
  invoices: () => req<InvoicesView>("/api/store/view/invoices"),
  invoice: (id: number) => req<InvoiceDetail>(`/api/store/view/invoice?id=${id}`),
  inventory: () => req<InventoryView>("/api/store/view/inventory"),
  brain: () => req<BrainView>("/api/store/view/brain"),
  decide: (id: number, decision: "approve" | "skip" | "reopen") => req<object>("/api/store/brain/decide", { method: "POST", body: JSON.stringify({ id, decision }) }),
  runBrain: () => req<object>("/api/store/brain/run", { method: "POST" }),
};

export type ReportMatch = { from: string; subject: string };
export type GmailSample = { id: string; from: string; email: string; subject: string; date: string; files: string[]; pattern: string; count: number };

// ---------- the store's screens ----------
type Totals = { sales: number; items: number; days: number; costed_sales: number; cost: number; profit: number; margin: number | null; coverage: number; lottery_sales: number; lottery_profit: number };
export type SalesView = {
  empty: boolean; start: string; end: string; available: { first: string | null; last: string | null; days: number }; tax_included: boolean;
  totals: Totals; prev: Totals & { start: string; end: string }; comparable: boolean; change: { sales: number | null; items: number | null; profit: number | null };
  daily: { d: string; amount: number; has: boolean }[]; weekdays: { name: string; avg: number | null }[];
  categories: { name: string; qty: number; amount: number; margin: number | null; target: number; profit: number | null; commission: boolean }[];
  departments: { name: string; qty: number; amount: number }[];
  top: { name: string; size: string | null; category: string | null; department?: string | null; qty: number; amount: number; avg_price: number | null; margin: number | null; target: number; profit: number | null; commission: boolean; estimated?: boolean }[];
  lottery_rate: number; tobacco_rate: number;
};
export type InvoiceRow = { id: number; distributor: string | null; invoice_no: string | null; invoice_date: string | null; total: number; source: string | null; status: string; created_at: string; lines: number; matched: number };
export type CostChange = { name: string; size: string | null; distributor: string | null; date: string; was: number; now: number; diff: number; pct: number; price: number | null; margin: number | null };
export type InvoicesView = {
  empty: boolean; last: string; invoices: InvoiceRow[];
  distributors: { name: string; n: number; total: number; last30: number; last: string | null }[];
  months: { m: string; total: number; n: number }[]; spend30: number; count30: number; unmatched: number;
  changes: CostChange[]; ups: number; downs: number;
};
export type InvoiceDetail = {
  invoice: { id: number; distributor: string | null; invoice_no: string | null; invoice_date: string | null; total: number; source: string | null; file_key: string | null };
  lines: { id: number; description: string | null; item_code: string | null; upc: string | null; cases: number | null; bottles: number | null; unit_cost: number | null; line_total: number | null; product_id: number | null; product: string | null; size: string | null; price: number | null; margin: number | null }[];
};
export type InvItem = {
  id: number; name: string; size: string | null; category: string | null; distributor: string | null; cost: number | null; price: number | null; margin: number | null;
  goal: "spirits" | "beer" | "wine" | "other"; target: number; flag: "ok" | "under" | "loss" | "no_cost" | "no_price"; fix_price: number | null;
  sold30: number; sales30: number; last_sold: string | null; per_week: number; on_hand: number | null; status: string; stock_value: number | null;
};
export type InventoryView = {
  empty: boolean; goals: Record<string, number>; items: InvItem[];
  summary: { n: number; costed: number; priced: number; under: number; loss: number; no_cost: number; selling: number; not_selling: number; counted: number; stock_value: number };
  categories: { name: string; n: number; under: number; sales30: number }[];
};
export type Finding = {
  id: number; key: string; engine: string; type: string; severity: number; title: string; detail: string | null; action: string | null; value: number;
  status: "open" | "approved" | "verified" | "skipped"; first_seen: string; last_seen: string; decided_at: string | null; data: Record<string, unknown> | null;
};
export type BrainView = {
  findings: Finding[]; done: Finding[];
  summary: { open: number; approved: number; verified: number; value_open: number; value_verified: number; by_engine: Record<string, Record<string, number>> };
  last_run: { started_at: string; raised: number; refreshed: number; closed: number } | null;
};

export function go(path: string) {
  window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
