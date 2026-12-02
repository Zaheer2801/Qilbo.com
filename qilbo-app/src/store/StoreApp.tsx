// A new store's side of Qilbo, under /start:
//   /start            create an account      /start/login   sign in
//   /start/onboarding the setup questions    /start/app     the store's own dashboard (empty until data arrives)
import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { storeApi, go, type Me } from "./api";
import { Signup, Login } from "./Auth";
import Onboarding from "./Onboarding";
import StoreDashboard from "./Dashboard";

export default function StoreApp() {
  const [path, setPath] = useState(window.location.pathname);
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  const load = useCallback(async () => {
    const r = await storeApi.me();
    setMe(r.status === 200 ? (r as unknown as Me) : null);
  }, []);

  useEffect(() => {
    const on = () => setPath(window.location.pathname);
    window.addEventListener("popstate", on);
    load();
    return () => window.removeEventListener("popstate", on);
  }, [load]);

  // send people to the right screen for where they are in setup
  useEffect(() => {
    if (me === undefined) return;
    if (me === null && (path === "/start/onboarding" || path === "/start/app")) go("/start/login");
    if (me && (path === "/start" || path === "/start/" || path === "/start/login")) go(me.onboarding.done ? "/start/app" : "/start/onboarding");
    if (me && path === "/start/app" && !me.onboarding.done) go("/start/onboarding");
  }, [me, path]);

  if (me === undefined) {
    return (
      <div className="min-h-screen bg-[#F5F5F7] flex items-center justify-center text-[#9A9BA1]">
        <RefreshCw className="w-5 h-5 animate-spin text-accent" />
      </div>
    );
  }
  const after = async () => { await load(); };
  if (!me) return path === "/start/login" ? <Login onDone={after} /> : <Signup onDone={after} />;
  if (path === "/start/onboarding" || !me.onboarding.done) return <Onboarding me={me} reload={load} />;
  return <StoreDashboard me={me} reload={load} />;
}
