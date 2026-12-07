-- Migration: 0009_single_active_session_lock.sql
-- Tujuan: Menambahkan kolom pelacakan sesi aktif tunggal per user untuk mencegah
--         login bersamaan dari beberapa perangkat/browser pada satu username.

ALTER TABLE users ADD COLUMN active_session_id TEXT;
ALTER TABLE users ADD COLUMN session_device_info TEXT;
ALTER TABLE users ADD COLUMN last_heartbeat_at TEXT;

CREATE INDEX IF NOT EXISTS idx_users_active_session_id ON users (active_session_id);
