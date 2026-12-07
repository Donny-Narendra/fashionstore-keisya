-- Migration: 0008_cashier_emergency_product_entry.sql
-- Tujuan: Mendukung input produk darurat oleh kasir (tanpa akses edit stok lanjutan)
--         beserta tabel log notifikasi untuk diverifikasi admin di Katalog Produk.

ALTER TABLE products ADD COLUMN is_cashier_entry INTEGER NOT NULL DEFAULT 0 CHECK (is_cashier_entry IN (0, 1));
ALTER TABLE products ADD COLUMN cashier_initial_stock INTEGER;
ALTER TABLE products ADD COLUMN cashier_entry_note TEXT;
ALTER TABLE products ADD COLUMN cashier_entered_by TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE products ADD COLUMN cashier_entered_at TEXT;

CREATE INDEX IF NOT EXISTS idx_products_cashier_entry ON products (is_cashier_entry);

CREATE TABLE IF NOT EXISTS cashier_product_notifications (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    sku TEXT NOT NULL,
    product_name TEXT NOT NULL,
    initial_stock INTEGER NOT NULL DEFAULT 0,
    sell_price INTEGER NOT NULL DEFAULT 0,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_by_name TEXT,
    is_resolved INTEGER NOT NULL DEFAULT 0 CHECK (is_resolved IN (0, 1)),
    resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    resolved_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_cashier_product_notifications_resolved_created
    ON cashier_product_notifications (is_resolved, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cashier_product_notifications_product_id
    ON cashier_product_notifications (product_id);
