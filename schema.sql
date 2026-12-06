-- Vintage Consultants FZC LLC (store.vcfzc.com) — Cloudflare D1 Schema
CREATE TABLE IF NOT EXISTS products (
  sku TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  series TEXT NOT NULL,
  category TEXT NOT NULL,
  architecture TEXT NOT NULL,
  vram TEXT NOT NULL,
  cuda_cores TEXT NOT NULL,
  memory_bus TEXT NOT NULL,
  tdp_w INTEGER NOT NULL,
  pcie_gen TEXT NOT NULL,
  supplier_cost_usd REAL NOT NULL,
  margin_pct REAL NOT NULL DEFAULT 12.0,
  price_usd REAL NOT NULL,
  weight_kg REAL NOT NULL,
  dim_cm TEXT NOT NULL,
  stock_qty INTEGER NOT NULL DEFAULT 5,
  stock_status TEXT NOT NULL DEFAULT 'In Stock',
  demand_badge TEXT NOT NULL DEFAULT 'High Demand',
  image_url TEXT NOT NULL,
  summary TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  order_id TEXT PRIMARY KEY,
  payment_method TEXT NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'PENDING',
  ziina_intent_id TEXT,
  selected_bank TEXT,
  buyer_name TEXT NOT NULL,
  buyer_company TEXT,
  buyer_email TEXT NOT NULL,
  buyer_phone TEXT NOT NULL,
  ship_address TEXT NOT NULL,
  ship_city TEXT NOT NULL,
  ship_postal TEXT,
  ship_country TEXT NOT NULL,
  carrier_code TEXT NOT NULL,
  carrier_name TEXT NOT NULL,
  items_json TEXT NOT NULL,
  subtotal_usd REAL NOT NULL,
  shipping_usd REAL NOT NULL,
  insurance_usd REAL NOT NULL,
  vat_usd REAL NOT NULL,
  total_usd REAL NOT NULL,
  charge_currency TEXT NOT NULL,
  charge_amount_minor INTEGER NOT NULL,
  visitor_ip TEXT,
  visitor_country TEXT,
  export_decl_accepted INTEGER NOT NULL DEFAULT 1,
  export_decl_timestamp TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS webhook_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  event_type TEXT,
  reference_id TEXT,
  source_ip TEXT,
  signature_valid INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_orders_ziina_intent ON orders(ziina_intent_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(payment_status);
