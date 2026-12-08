-- ============================================================================
-- Migration 0010: Cloudflare D1 Index Audit & Optimization
-- ============================================================================
-- Notes from migration audit (0001..0009):
--   1. products(sku) is already backed by UNIQUE constraint autoindex
--      (sqlite_autoindex_products_1); do not create a duplicate index.
--   2. sale_items(sale_id) already exists as idx_sale_items_sale_id.
-- ============================================================================

-- 1. Essential read indexes for date-range & expiration queries
CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales (created_at);
CREATE INDEX IF NOT EXISTS idx_stock_movements_created_at ON stock_movements (created_at);
CREATE INDEX IF NOT EXISTS idx_parked_notes_status_expires ON parked_notes (status, expires_at);

-- 2. Drop redundant / write-amplifying indexes
-- Leftmost prefix of idx_parked_notes_status_expires (status, expires_at)
DROP INDEX IF EXISTS idx_parked_notes_status;

-- Low-cardinality boolean index on products.is_active (causes write amplification)
DROP INDEX IF EXISTS idx_products_active;

-- Leftmost prefix of idx_audit_logs_table_record (table_name, record_id)
DROP INDEX IF EXISTS idx_audit_logs_table_name;

-- Redundant with UNIQUE constraint autoindex on anggota(nrp)
DROP INDEX IF EXISTS idx_anggota_nrp;

-- Leftmost prefix of idx_mms_year_month_status (fiscal_year, period_month, member_status)
DROP INDEX IF EXISTS idx_mms_year_month;
