// Calls for a new store's own account (/api/store/*). Uses the qs session cookie.
export type Distributor = { name: string; method: "paper" | "email" | "portal" | "not_sure"; email?: string; portal?: string };
export type Answers = {
  store?: { name?: string; type?: string | null; address?: string; city?: string; state?: string; zip?: string; phone?: string; registers?: number; open?: string; close?: string };
  pos?: { name?: string | null; other?: string; export_items?: string | null; back_office?: string | null };
  sales?: { source?: string | null; email?: string; when?: string };
  invoices?: { distributors?: Distributor[] };
  inbox?: { email?: string; provider?: string | null; choice?: string | null };
  notify?: { channels?: string[]; email?: string; topics?: string[]; brief_time?: string };
  goals?: { spirits?: number; beer?: number; wine?: number; other?: number; problems?: string[]; notes?: string };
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
  gmailSync: () => req<{ saved: number; found: number }>("/api/store/gmail/sync", { method: "POST" }),
  gmailDisconnect: () => req<object>("/api/store/gmail/disconnect", { method: "POST" }),
};

export function go(path: string) {
  window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
