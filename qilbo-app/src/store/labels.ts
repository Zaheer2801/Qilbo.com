// Plain-English labels for the onboarding answers (shared by the questions, the review and the dashboard).
export const SALES_SOURCES = [
  { value: "email", title: "It’s emailed to me", sub: "My POS sends a daily report to my inbox" },
  { value: "download", title: "I download it from the POS website", sub: "Back office / dashboard on the computer" },
  { value: "paper", title: "Printed on paper at closing", sub: "Z-report or end-of-day slip" },
  { value: "app", title: "On the POS phone app", sub: "I check it on my phone" },
  { value: "not_sure", title: "Not sure", sub: "We’ll help you find it" },
] as const;

export const INVOICE_METHODS = [
  { value: "paper", label: "Paper" },
  { value: "email", label: "Email" },
  { value: "portal", label: "Online portal" },
  { value: "not_sure", label: "Not sure" },
] as const;

export const TOPICS: Record<string, { title: string; sub: string }> = {
  morning_brief: { title: "Morning brief", sub: "Yesterday’s sales and the few things to fix today" },
  low_stock: { title: "Running low", sub: "Best sellers about to run out" },
  price_changes: { title: "Price changed at the register", sub: "When a price rings different from yours" },
  invoices_read: { title: "Invoice read", sub: "When Qilbo finishes reading an invoice" },
  cost_increases: { title: "Cost went up", sub: "A distributor raised a cost" },
  weekly_summary: { title: "Weekly summary", sub: "Monday recap of the week" },
};

export const salesLabel = (v?: string | null) => SALES_SOURCES.find((s) => s.value === v)?.title || "Not answered";
export const methodLabel = (v?: string | null) => INVOICE_METHODS.find((s) => s.value === v)?.label || "Not sure";

// What each POS can do for the daily report, in one line.
export const POS_TIPS: Record<string, string> = {
  NRS: "NRS can email a daily sales CSV. In the NRS back office: Reports → Email Reports.",
  Clover: "Clover can email reports. In your Clover dashboard: Reports → Item Sales → Email, or export to Excel.",
  Square: "Square can export Item Sales. In the Square Dashboard: Reports → Item Sales → Export (CSV).",
  Modisoft: "Modisoft can email an Item Sales report daily from the back office.",
  "Verifone Commander / Ruby": "Commander prints and saves end-of-day reports; your back office (like Modisoft or Petrosoft) can email them.",
  "Gilbarco Passport": "Passport saves end-of-day reports; most stores send them through their back office software.",
  Petrosoft: "Petrosoft can email daily sales and item movement reports.",
  Lightspeed: "Lightspeed can export sales by item as CSV from Reports.",
  Toast: "Toast can email a daily summary and export item sales.",
  "Shopify POS": "Shopify can export sales by product as CSV from Analytics.",
  "No POS (cash register)": "No problem: a photo of the end-of-day slip works to start.",
};
