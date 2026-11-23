-- Price watch: the price the owner approved for each item (cash price, before tax), and alerts when the
-- register rang something different (an employee override). Owner answers Keep / Back / Ask employee.
CREATE TABLE IF NOT EXISTS price_book (
  product_id  INTEGER PRIMARY KEY REFERENCES products(id),
  cash_price  REAL NOT NULL,
  source      TEXT,                          -- owner | kept | learned
  approved_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS price_alerts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id  INTEGER NOT NULL REFERENCES products(id),
  sale_date   TEXT NOT NULL,
  approved    REAL,                          -- approved cash price
  rang        REAL,                          -- cash price the register charged (best guess)
  qty         REAL,
  days        INTEGER,                       -- days in the last week it rang off-price
  status      TEXT NOT NULL DEFAULT 'pending', -- pending | kept | back | asked
  decided_at  TEXT,
  created_at  TEXT DEFAULT (datetime('now')),
  UNIQUE (product_id, sale_date)
);
CREATE INDEX IF NOT EXISTS price_alerts_status ON price_alerts(status, sale_date);
