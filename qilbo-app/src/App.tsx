import React, { useState, useEffect, useCallback } from "react";
import {
  LayoutDashboard,
  BarChart3,
  Package,
  Receipt,
  Truck,
  Settings,
  MessageSquare,
  LogOut,
  Lock,
  RefreshCw,
  Store,
  X,
  Sun,
  Moon,
  Sparkles,
  Brain,
  Bell,
  ChevronRight,
  ChevronsUpDown,
} from "lucide-react";
import type { ApiSummaryResponse, AppState } from "./types";
import { api } from "./lib/api";
import { emptyState } from "./lib/state";
import { CATEGORY_COLORS } from "./lib/colors";

// 5 Main Tabs
import OverviewTab from "./components/dashboard/OverviewTab";
import DailySalesTab from "./components/dashboard/DailySalesTab";
import InventoryTab from "./components/dashboard/InventoryTab";
import InvoicesTab from "./components/dashboard/InvoicesTab";
import OrdersTab from "./components/dashboard/OrdersTab";
import BrainTab from "./components/dashboard/BrainTab";
import StoresTab from "./components/dashboard/StoresTab";

// Floating Chat & Logo
import QilboChatbot from "./components/dashboard/QilboChatbot";
import { QilboLogo } from "./components/ui/QilboLogo";
import ReviewCategoriesModal from "./components/dashboard/ReviewCategoriesModal";

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "brain", label: "Brain", icon: Brain },
  { id: "dailysales", label: "Daily Sales", icon: BarChart3 },
  { id: "inventory", label: "Inventory", icon: Package },
  { id: "invoices", label: "Invoices", icon: Receipt },
  { id: "orders", label: "Orders", icon: Truck },
  { id: "stores", label: "Stores", icon: Store },
];

const SIDEBAR_CATEGORIES = [
  { name: "Spirits", count: 555 },
  { name: "Beer & RTD", count: 277 },
  { name: "Drinks & Mixers", count: 330 },
  { name: "Tobacco", count: 166 },
  { name: "Snacks & Grocery", count: 96 },
  { name: "Wine", count: 71 },
  { name: "Lottery", count: 45 },
  { name: "Vodka", count: 147 },
  { name: "Whiskey", count: 121 },
  { name: "Tequila/Mezcal", count: 102 },
  { name: "Beer", count: 168 },
  { name: "RTD/Seltzer", count: 109 },
  { name: "Cognac/Brandy", count: 61 },
  { name: "Liqueur", count: 44 },
  { name: "Rum", count: 33 },
  { name: "Gin", count: 22 },
  { name: "Other Spirits – review", count: 25 },
];

// The 6 store groups shown in the sidebar (spirit types are filters inside Inventory)
const SIDEBAR_GROUPS = SIDEBAR_CATEGORIES.slice(0, 6);

const SIDEBAR_DISTRIBUTORS = [
  { name: "Southern Glazer's", count: 71 },
  { name: "Breakthru", count: 110 },
  { name: "Gold Coast", count: 44 },
  { name: "Florida Distributors", count: 0 },
  { name: "Wayne Densch", count: 15 },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<string>("overview");
  const [selectedDate, setSelectedDate] = useState<string>("2026-11-05");
  const [summary, setSummary] = useState<ApiSummaryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [passwordInput, setPasswordInput] = useState("");
  const [loginError, setLoginError] = useState(false);
  const [loginSubmitting, setLoginSubmitting] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [isReviewCategoriesOpen, setIsReviewCategoriesOpen] = useState(false);

  // Global Filter State for Inventory
  const [inventoryCategory, setInventoryCategory] = useState<string>("all");
  const [inventoryDistributor, setInventoryDistributor] = useState<string>("all");

  const dummyState: AppState = emptyState();

  const loadSummaryData = useCallback(async (date: string) => {
    console.log('[loadSummaryData START]');
    setLoading(true);
    try {
      const data = await api.getSummary(date);
      console.log('[loadSummaryData SUCCESS]');
      setSummary(data);
      setAuthenticated(true);
    } catch (err: any) {
      console.log('[loadSummaryData CAUGHT]', err?.status, err?.message);
      if (err?.status === 401 || err?.message?.includes("401") || err?.message?.includes("login") || err?.message?.includes("Login")) {
        setAuthenticated(false);
      } else {
        console.error("Summary fetch error:", err);
        setAuthenticated(false);
      }
    } finally {
      console.log('[loadSummaryData FINALLY]');
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSummaryData(selectedDate);
  }, [loadSummaryData, selectedDate]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginSubmitting(true);
    setLoginError(false);
    try {
      const ok = await api.login(passwordInput);
      if (ok) {
        setAuthenticated(true);
        setPasswordInput("");
        await loadSummaryData(selectedDate);
      } else {
        setLoginError(true);
      }
    } catch {
      setLoginError(true);
    } finally {
      setLoginSubmitting(false);
    }
  };

  const handleLogout = async () => {
    try {
      await api.logout();
      setAuthenticated(false);
      setIsSettingsOpen(false);
    } catch (err) {
      console.error("Logout error:", err);
    }
  };

  const handleCategoryClick = (catName: string) => {
    setInventoryCategory(catName);
    setInventoryDistributor("all");
    setActiveTab("inventory");
  };

  const handleDistributorClick = (distName: string) => {
    setInventoryDistributor(distName);
    setInventoryCategory("all");
    setActiveTab("inventory");
  };

  const handleNavigateTab = (tabId: string, filter?: { category?: string; distributor?: string }) => {
    if (filter?.category) setInventoryCategory(filter.category);
    if (filter?.distributor) setInventoryDistributor(filter.distributor);
    setActiveTab(tabId);
  };

  // Toggle dark mode class on html/body
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  }, [isDarkMode]);

  // 1. Unauthenticated Login Screen (Bright Light Theme)
  if (authenticated === false) {
    return (
      <div className={`min-h-screen bg-[#F6F7FB] dark:bg-slate-950 flex items-center justify-center p-4`}>
        <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-7 shadow-lg">
          <div className="flex flex-col items-center text-center mb-6">
            <div className="w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 flex items-center justify-center text-blue-600 mb-3 shadow-sm">
              <Store className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Discount Liquor
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              2105 E Orange Ave, Eustis FL 32726 • Owner Portal
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            {loginError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-600 text-center font-semibold">
                Incorrect password. Please try again.
              </div>
            )}
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                Dashboard Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="password"
                  placeholder="Enter store password"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  required
                  autoFocus
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loginSubmitting}
              className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold transition shadow-sm disabled:opacity-50"
            >
              {loginSubmitting ? "Signing in..." : "Sign In to Qilbo"}
            </button>
          </form>

          <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 text-center text-[11px] text-slate-400">
            Protected Private Portal • Cloudflare Workers + D1 Ledger
          </div>
        </div>
      </div>
    );
  }

  // 2. Initial Loading Screen
  if (authenticated === null && loading) {
    return (
      <div className="min-h-screen bg-[#F6F7FB] dark:bg-slate-950 flex flex-col items-center justify-center text-slate-500">
        <RefreshCw className="w-8 h-8 animate-spin text-blue-600 mb-3" />
        <p className="text-sm font-semibold">Connecting to Discount Liquor Backend...</p>
      </div>
    );
  }

  // 3. Main Dashboard UI (Desktop Left Sidebar + Mobile Bottom Tab Bar)
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const activeLabel = TABS.find((t) => t.id === activeTab)?.label || "Overview";
  const navItem = (t: (typeof TABS)[number], badge?: number) => {
    const Icon = t.icon;
    const isActive = activeTab === t.id;
    return (
      <button
        key={t.id}
        onClick={() => {
          if (t.id === "inventory") {
            setInventoryCategory("all");
            setInventoryDistributor("all");
          }
          setActiveTab(t.id);
        }}
        className={`relative w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] transition ${
          isActive
            ? "bg-[#F1F1F3] dark:bg-white/[0.06] text-ink dark:text-white font-semibold"
            : "text-[#55565C] dark:text-[#A1A1AA] font-medium hover:bg-[#F6F6F7] dark:hover:bg-white/[0.04] hover:text-ink dark:hover:text-white"
        }`}
      >
        {isActive && <span className="absolute -left-3 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-accent" />}
        <Icon className={`w-[18px] h-[18px] shrink-0 ${isActive ? "text-ink dark:text-white" : "text-[#8A8B91]"}`} strokeWidth={1.75} />
        <span className="flex-1 text-left">{t.label}</span>
        {badge ? (
          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-accent/10 text-accent text-[11px] font-semibold flex items-center justify-center">{badge}</span>
        ) : isActive ? (
          <ChevronRight className="w-4 h-4 text-[#8A8B91]" />
        ) : null}
      </button>
    );
  };

  return (
    <div className={`qd min-h-screen bg-[#F5F5F7] dark:bg-[#0E0F12] text-ink dark:text-[#F4F4F5] flex ${isDarkMode ? "dark" : ""}`}>
      {/* DESKTOP LEFT SIDEBAR */}
      <aside className="hidden lg:flex flex-col w-[248px] bg-white dark:bg-[#141519] border-r border-[#EAEAEC] dark:border-white/[0.06] sticky top-0 h-screen shrink-0 select-none">
        {/* Store card */}
        <div className="px-4 pt-5 pb-4">
          <button
            onClick={() => setActiveTab("stores")}
            className="w-full flex items-center gap-3 p-2 -m-2 rounded-xl hover:bg-[#F6F6F7] dark:hover:bg-white/[0.04] transition text-left"
          >
            <QilboLogo layout="icon" showTagline={false} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-semibold text-ink dark:text-white leading-tight truncate">Discount Liquor</div>
              <div className="text-[12px] text-[#8A8B91] leading-tight mt-0.5">Qilbo · Eustis, FL</div>
            </div>
            <span className="w-7 h-7 rounded-lg border border-[#EAEAEC] dark:border-white/10 flex items-center justify-center text-[#8A8B91]">
              <ChevronsUpDown className="w-3.5 h-3.5" />
            </span>
          </button>
        </div>
        <div className="mx-4 border-t border-[#EFEFF1] dark:border-white/[0.06]" />

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          <div className="space-y-0.5">
            <div className="px-3 pb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[#A0A1A7]">Main</div>
            {TABS.filter((t) => t.id !== "stores").map((t) =>
              navItem(t, t.id === "invoices" && summary && summary.pending_invoices > 0 ? summary.pending_invoices : undefined)
            )}
          </div>

          <div className="space-y-0.5">
            <div className="px-3 pb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[#A0A1A7]">Categories</div>
            {SIDEBAR_GROUPS.map((cat) => {
              const conf = CATEGORY_COLORS[cat.name] || { hex: "#94A3B8" };
              const isSelected = activeTab === "inventory" && inventoryCategory === cat.name;
              return (
                <button
                  key={cat.name}
                  onClick={() => handleCategoryClick(cat.name)}
                  className={`w-full flex items-center gap-3 px-3 py-1.5 rounded-lg text-[13px] transition ${
                    isSelected
                      ? "bg-[#F1F1F3] dark:bg-white/[0.06] text-ink dark:text-white font-semibold"
                      : "text-[#55565C] dark:text-[#A1A1AA] hover:bg-[#F6F6F7] dark:hover:bg-white/[0.04]"
                  }`}
                >
                  <span className="w-[18px] flex justify-center"><span className="w-2 h-2 rounded-full" style={{ backgroundColor: conf.hex }} /></span>
                  <span className="flex-1 text-left truncate">{cat.name}</span>
                  <span className="text-[11px] text-[#A0A1A7] tabular-nums">{cat.count}</span>
                </button>
              );
            })}
          </div>

          <div className="space-y-0.5">
            <div className="px-3 pb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[#A0A1A7]">Distributors</div>
            {SIDEBAR_DISTRIBUTORS.map((dist) => {
              const isSelected = activeTab === "inventory" && inventoryDistributor === dist.name;
              return (
                <button
                  key={dist.name}
                  onClick={() => handleDistributorClick(dist.name)}
                  className={`w-full flex items-center gap-3 px-3 py-1.5 rounded-lg text-[13px] transition ${
                    isSelected
                      ? "bg-[#F1F1F3] dark:bg-white/[0.06] text-ink dark:text-white font-semibold"
                      : "text-[#55565C] dark:text-[#A1A1AA] hover:bg-[#F6F6F7] dark:hover:bg-white/[0.04]"
                  }`}
                >
                  <Truck className="w-[18px] h-[18px] text-[#A0A1A7] shrink-0" strokeWidth={1.5} />
                  <span className="flex-1 text-left truncate">{dist.name}</span>
                  <span className="text-[11px] text-[#A0A1A7] tabular-nums">{dist.count}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="px-3 pb-2 space-y-0.5">
          {navItem(TABS.find((t) => t.id === "stores")!)}
          <button
            onClick={() => setIsSettingsOpen(true)}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium text-[#55565C] dark:text-[#A1A1AA] hover:bg-[#F6F6F7] dark:hover:bg-white/[0.04] transition"
          >
            <Settings className="w-[18px] h-[18px] text-[#8A8B91]" strokeWidth={1.75} />
            <span>Settings</span>
          </button>
        </div>

        {/* Owner card */}
        <div className="mx-4 border-t border-[#EFEFF1] dark:border-white/[0.06]" />
        <div className="p-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#FFB36B] to-accent text-white text-[13px] font-semibold flex items-center justify-center shrink-0">
            ZS
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold text-ink dark:text-white truncate">Zaheer Shaik</div>
            <div className="text-[12px] text-[#8A8B91] truncate">Owner</div>
          </div>
          <button
            onClick={handleLogout}
            title="Sign out"
            className="p-1.5 rounded-lg text-[#8A8B91] hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-8">
        {/* Desktop top bar */}
        <header className="hidden lg:flex items-center justify-between gap-4 px-8 pt-6 pb-2 max-w-[1400px] w-full mx-auto">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#FFB36B] to-accent text-white font-semibold flex items-center justify-center shrink-0">
              ZS
            </div>
            <div className="min-w-0">
              <h1 className="text-[18px] font-semibold text-ink dark:text-white leading-tight tracking-tight">
                {greeting}, Zaheer
              </h1>
              <p className="text-[13px] text-[#8A8B91] mt-0.5 truncate">
                {activeTab === "overview" ? "Here’s how Discount Liquor is doing." : `Discount Liquor · ${activeLabel}`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsDarkMode(!isDarkMode)}
              title="Toggle theme"
              className="w-10 h-10 rounded-xl border border-[#EAEAEC] dark:border-white/10 bg-white dark:bg-[#141519] text-[#55565C] dark:text-[#A1A1AA] hover:text-ink dark:hover:text-white flex items-center justify-center transition"
            >
              {isDarkMode ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
            </button>
            <button
              onClick={() => setActiveTab(summary && summary.pending_invoices > 0 ? "invoices" : "brain")}
              title={summary && summary.pending_invoices > 0 ? `${summary.pending_invoices} invoices waiting` : "Brain findings"}
              className="relative w-10 h-10 rounded-xl border border-[#EAEAEC] dark:border-white/10 bg-white dark:bg-[#141519] text-[#55565C] dark:text-[#A1A1AA] hover:text-ink dark:hover:text-white flex items-center justify-center transition"
            >
              <Bell className="w-[18px] h-[18px]" />
              {summary && summary.pending_invoices > 0 && <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-accent ring-2 ring-white dark:ring-[#141519]" />}
            </button>
            <button
              onClick={() => setIsChatOpen(!isChatOpen)}
              className="h-10 px-4 rounded-xl bg-accent hover:bg-accent-600 text-white text-[13px] font-semibold flex items-center gap-2 shadow-[0_1px_2px_rgba(0,0,0,0.08)] transition"
            >
              <Sparkles className="w-4 h-4" /> Ask Qilbo
            </button>
          </div>
        </header>

        {/* Mobile Top Header (< 1024px) */}
        <header className="lg:hidden sticky top-0 z-40 bg-white/90 dark:bg-[#141519]/90 backdrop-blur border-b border-[#EAEAEC] dark:border-white/[0.06] px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <QilboLogo layout="icon" showTagline={false} size="sm" />
            <div>
              <div className="font-semibold text-ink dark:text-white text-[14px] leading-tight">Discount Liquor</div>
              <p className="text-[11px] text-[#8A8B91]">{activeLabel}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setIsDarkMode(!isDarkMode)}
              className="w-9 h-9 rounded-xl border border-[#EAEAEC] dark:border-white/10 text-[#55565C] dark:text-[#A1A1AA] flex items-center justify-center"
            >
              {isDarkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              onClick={() => setIsSettingsOpen(true)}
              className="w-9 h-9 rounded-xl border border-[#EAEAEC] dark:border-white/10 text-[#55565C] dark:text-[#A1A1AA] flex items-center justify-center"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Tab Content Container */}
        <main className="flex-1 max-w-[1400px] w-full mx-auto px-4 py-4 sm:px-6 lg:px-8 lg:py-5">
          {activeTab === "overview" && (
            <OverviewTab
              summary={summary}
              loading={loading}
              onRefresh={() => loadSummaryData(selectedDate)}
              onNavigateTab={handleNavigateTab}
              selectedDate={selectedDate}
              onDateChange={(d) => setSelectedDate(d)}
            />
          )}

          {activeTab === "dailysales" && (
            <DailySalesTab
              selectedDate={selectedDate}
              onDateChange={(d) => setSelectedDate(d)}
            />
          )}

          {activeTab === "inventory" && (
            <InventoryTab
              initialCategory={inventoryCategory}
              initialDistributor={inventoryDistributor}
            />
          )}

          {activeTab === "invoices" && <InvoicesTab />}

          {activeTab === "orders" && <OrdersTab />}
          {activeTab === "brain" && <BrainTab />}
          {activeTab === "stores" && <StoresTab />}
        </main>
      </div>

      {/* MOBILE BOTTOM TAB BAR (< 1024px) */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#141519]/95 backdrop-blur border-t border-[#EAEAEC] dark:border-white/[0.06] px-1 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-around">
          {TABS.filter((t) => t.id !== "stores").map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => {
                  if (t.id === "inventory") {
                    setInventoryCategory("all");
                    setInventoryDistributor("all");
                  }
                  setActiveTab(t.id);
                }}
                className={`flex flex-col items-center py-1 px-2 rounded-xl text-[10px] font-medium transition ${
                  isActive ? "text-accent" : "text-[#8A8B91]"
                }`}
              >
                <Icon className="w-[18px] h-[18px] mb-0.5" strokeWidth={isActive ? 2 : 1.75} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Floating AI Assistant Button (mobile only; desktop uses "Ask Qilbo" in the top bar) */}
      <button
        onClick={() => setIsChatOpen(!isChatOpen)}
        title="Open Qilbo AI Assistant"
        className="lg:hidden fixed right-4 bottom-20 z-40 w-12 h-12 bg-accent hover:bg-accent-600 text-white rounded-full shadow-lg transition flex items-center justify-center"
      >
        <MessageSquare className="w-5 h-5" />
      </button>

      {/* Floating AI Chatbot Drawer */}
      <QilboChatbot
        state={dummyState}
        isOpen={isChatOpen}
        onClose={() => setIsChatOpen(false)}
      />

      {/* Settings Modal (Behind Gear Icon) */}
      {isSettingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <Settings className="w-5 h-5 text-blue-600" />
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Store Settings & Info</h3>
              </div>
              <button
                onClick={() => setIsSettingsOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 p-3.5 rounded-2xl space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white text-sm">Discount Liquor</div>
                <div className="text-slate-500">2105 E Orange Ave, Eustis FL 32726</div>
                <div className="text-slate-500">Owner: Zaheer • Single Store (Registers: 87287, 83954, 60696)</div>
                <div className="text-blue-600 font-mono text-[11px] font-bold pt-1">Florida Tax: 7% Sales Tax Separated</div>
              </div>

              <div className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/50 p-3.5 rounded-2xl flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="font-extrabold text-slate-900 dark:text-white text-sm flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-blue-600" />
                    <span>Review Categories</span>
                  </div>
                  <div className="text-slate-500 text-[11px]">
                    Review suggestions for &quot;Other Spirits – review&quot; items
                  </div>
                </div>
                <button
                  onClick={() => {
                    setIsSettingsOpen(false);
                    setIsReviewCategoriesOpen(true);
                  }}
                  className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-extrabold rounded-xl text-xs transition shadow-2xs shrink-0 flex items-center gap-1"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Open
                </button>
              </div>

              <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 p-3.5 rounded-2xl space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white text-sm">Theme Preference</div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-slate-600 dark:text-slate-300">Appearance Mode</span>
                  <button
                    onClick={() => setIsDarkMode(!isDarkMode)}
                    className="px-3 py-1 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-2xs"
                  >
                    {isDarkMode ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5 text-amber-500" />}
                    <span>{isDarkMode ? "Dark Theme" : "Light Theme"}</span>
                  </button>
                </div>
              </div>

              <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 p-3.5 rounded-2xl space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white text-sm">Architecture & Engine</div>
                <div className="text-slate-500">Cloudflare Workers + D1 Stock Ledger Engine</div>
                <div className="text-slate-500">AI Model: Google Gemini 3.5 Flash (Pinned Stable)</div>
                <div className="text-slate-500">Telegram Bot: @DiscountLiquorBot (Private Chat)</div>
              </div>
            </div>

            <div className="pt-2 flex justify-between items-center border-t border-slate-100 dark:border-slate-800">
              <span className="text-xs text-slate-400 font-mono">Qilbo v2.0 Light</span>
              <button
                onClick={handleLogout}
                className="px-4 py-2 bg-red-50 hover:bg-red-100 border border-red-200 text-red-600 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Review Categories Modal */}
      <ReviewCategoriesModal
        isOpen={isReviewCategoriesOpen}
        onClose={() => setIsReviewCategoriesOpen(false)}
        onApplied={() => {
          loadSummaryData(selectedDate);
        }}
      />
    </div>
  );
}
