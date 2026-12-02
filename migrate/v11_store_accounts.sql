-- Organic signup: store owners make their own account at /start, answer the onboarding questions in the app,
-- and land on their own (empty) dashboard. Discount Liquor's password login is not affected.
CREATE TABLE IF NOT EXISTS store_users (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id    INTEGER NOT NULL REFERENCES stores(id),
  email       TEXT NOT NULL UNIQUE,
  name        TEXT,
  pass_hash   TEXT NOT NULL,                   -- PBKDF2-SHA256, 100k rounds
  pass_salt   TEXT NOT NULL,
  created_at  TEXT DEFAULT (datetime('now')),
  last_login  TEXT
);
CREATE INDEX IF NOT EXISTS store_users_store ON store_users(store_id);

ALTER TABLE stores ADD COLUMN onboarding TEXT;               -- JSON: answers to the onboarding questions
ALTER TABLE stores ADD COLUMN onboarding_step INTEGER DEFAULT 0;
ALTER TABLE stores ADD COLUMN onboarded_at TEXT;
ALTER TABLE stores ADD COLUMN source TEXT;                   -- join (old form) | app (signed up at /start)

-- Connected accounts (Gmail for invoices / sales reports). The refresh token is stored encrypted (AES-GCM).
CREATE TABLE IF NOT EXISTS store_connections (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id    INTEGER NOT NULL REFERENCES stores(id),
  kind        TEXT NOT NULL,                   -- gmail
  account     TEXT,                            -- the Gmail address
  secret      TEXT,                            -- encrypted refresh token
  status      TEXT NOT NULL DEFAULT 'connected', -- connected | error | disconnected
  last_sync   TEXT,
  note        TEXT,
  created_at  TEXT DEFAULT (datetime('now')),
  UNIQUE (store_id, kind)
);

-- Where a file came from inside its source (e.g. gmail:<message id>:<attachment name>), so it is never pulled twice.
ALTER TABLE store_files ADD COLUMN source_ref TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS store_files_ref ON store_files(store_id, source_ref);
