-- Phase B: each pilot store's products, sales and invoices live in its own database (Durable Object StoreData,
-- see src/storedata.js), not in this D1 database. Here we only remember when a store got its first brief, so the
-- daily brief starts after that and the "first brief" message is sent once.
ALTER TABLE stores ADD COLUMN first_brief_at TEXT;
