-- Migration: 20261207_cashier_emergency_product_entry.sql
-- Tujuan: Menambahkan kolom penanda input kasir darurat pada public.products,
--         tabel log cashier_product_notifications, trigger proteksi edit stok operator,
--         serta RPC create_cashier_emergency_product untuk kasir POS.

-- 1. Tambah kolom penanda input kasir pada public.products
ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS is_cashier_entry BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS cashier_initial_stock INTEGER,
    ADD COLUMN IF NOT EXISTS cashier_entry_note TEXT,
    ADD COLUMN IF NOT EXISTS cashier_entered_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS cashier_entered_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_products_is_cashier_entry
    ON public.products (is_cashier_entry)
    WHERE is_cashier_entry = true;

-- 2. Tabel log notifikasi produk baru input kasir untuk Admin
CREATE TABLE IF NOT EXISTS public.cashier_product_notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    sku TEXT NOT NULL,
    product_name TEXT NOT NULL,
    initial_stock INTEGER NOT NULL CHECK (initial_stock >= 1),
    sell_price NUMERIC(15, 2) NOT NULL DEFAULT 0,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    is_resolved BOOLEAN NOT NULL DEFAULT false,
    resolved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cashier_product_notifications_resolved_created
    ON public.cashier_product_notifications (is_resolved, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cashier_product_notifications_product_id
    ON public.cashier_product_notifications (product_id);

-- 3. RLS untuk public.cashier_product_notifications
ALTER TABLE public.cashier_product_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin can manage cashier product notifications" ON public.cashier_product_notifications;
CREATE POLICY "Admin can manage cashier product notifications"
    ON public.cashier_product_notifications
    FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.pengelola p
            WHERE p.id = auth.uid() AND p.role = 'admin'
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.pengelola p
            WHERE p.id = auth.uid() AND p.role = 'admin'
        )
    );

DROP POLICY IF EXISTS "Staff can insert cashier product notifications" ON public.cashier_product_notifications;
CREATE POLICY "Staff can insert cashier product notifications"
    ON public.cashier_product_notifications
    FOR INSERT
    TO authenticated
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.pengelola p
            WHERE p.id = auth.uid() AND p.role IN ('admin', 'operator', 'kasir')
        )
    );

-- 4. Trigger proteksi agar operator/kasir TIDAK bisa mengubah kolom stock produk yang sudah ada
--    kecuali melalui RPC SECURITY DEFINER (seperti process_pos_checkout) atau konteks admin.
CREATE OR REPLACE FUNCTION public.prevent_operator_stock_edit()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_is_admin BOOLEAN := false;
BEGIN
    IF NEW.stock IS NOT DISTINCT FROM OLD.stock THEN
        RETURN NEW;
    END IF;

    -- Izinkan jika dijalankan oleh RPC SECURITY DEFINER (owner postgres/service_role)
    -- atau secara eksplisit diizinkan oleh transaksi process_pos_checkout
    IF current_user IN ('postgres', 'supabase_admin', 'service_role')
       OR current_setting('app.allow_pos_checkout_stock', true) = 'true' THEN
        RETURN NEW;
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.pengelola p
        WHERE p.id = auth.uid() AND p.role = 'admin'
    ) INTO v_is_admin;

    IF NOT v_is_admin THEN
        RAISE EXCEPTION 'Forbidden: Kasir/operator tidak diizinkan mengubah stok produk yang sudah ada.';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_operator_stock_edit ON public.products;
CREATE TRIGGER trg_prevent_operator_stock_edit
    BEFORE UPDATE ON public.products
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_operator_stock_edit();

-- 5. RPC kasir untuk input barang baru darurat (buy_price = 0, stock = p_initial_stock, is_cashier_entry = true)
CREATE OR REPLACE FUNCTION public.create_cashier_emergency_product(
    p_sku TEXT,
    p_name TEXT,
    p_unit TEXT,
    p_sell_price NUMERIC,
    p_initial_stock INTEGER,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_has_access BOOLEAN := false;
    v_clean_sku TEXT := TRIM(COALESCE(p_sku, ''));
    v_clean_name TEXT := TRIM(COALESCE(p_name, ''));
    v_clean_unit TEXT := COALESCE(NULLIF(TRIM(COALESCE(p_unit, '')), ''), 'pcs');
    v_sell_price NUMERIC(15, 2) := ROUND(COALESCE(p_sell_price, 0)::NUMERIC, 2);
    v_now TIMESTAMPTZ := NOW();
    v_product public.products%ROWTYPE;
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Sesi login tidak ditemukan.';
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.pengelola p
        WHERE p.id = v_caller_id
          AND (
              p.role = 'admin'
              OR (p.role IN ('operator', 'kasir') AND COALESCE(p.can_access_pos, true) = true)
          )
    ) INTO v_has_access;

    IF NOT v_has_access THEN
        RAISE EXCEPTION 'Forbidden: Akun tidak memiliki izin akses kasir POS.';
    END IF;

    IF v_clean_sku = '' OR v_clean_name = '' THEN
        RAISE EXCEPTION 'SKU/Barcode dan nama barang wajib diisi.';
    END IF;

    IF COALESCE(p_initial_stock, 0) < 1 OR p_initial_stock > 100000 THEN
        RAISE EXCEPTION 'Jumlah awal di rak harus antara 1 hingga 100.000 unit.';
    END IF;

    IF v_sell_price < 0 OR v_sell_price > 100000000 THEN
        RAISE EXCEPTION 'Harga jual harus antara Rp 0 hingga Rp 100.000.000.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.products
        WHERE LOWER(TRIM(sku)) = LOWER(v_clean_sku)
    ) THEN
        RAISE EXCEPTION 'SKU "%" sudah terdaftar di katalog produk.', v_clean_sku;
    END IF;

    INSERT INTO public.products (
        sku,
        name,
        unit,
        buy_price,
        sell_price,
        stock,
        min_stock_alert,
        is_active,
        is_cashier_entry,
        cashier_initial_stock,
        cashier_entry_note,
        cashier_entered_by,
        cashier_entered_at,
        created_at,
        updated_at
    ) VALUES (
        v_clean_sku,
        v_clean_name,
        v_clean_unit,
        0,
        v_sell_price,
        p_initial_stock,
        5,
        true,
        true,
        p_initial_stock,
        NULLIF(TRIM(COALESCE(p_note, '')), ''),
        v_caller_id,
        v_now,
        v_now,
        v_now
    )
    RETURNING * INTO v_product;

    INSERT INTO public.cashier_product_notifications (
        product_id,
        sku,
        product_name,
        initial_stock,
        sell_price,
        created_by,
        is_resolved,
        created_at
    ) VALUES (
        v_product.id,
        v_product.sku,
        v_product.name,
        p_initial_stock,
        v_sell_price,
        v_caller_id,
        false,
        v_now
    );

    RETURN to_jsonb(v_product);
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_cashier_emergency_product(TEXT, TEXT, TEXT, NUMERIC, INTEGER, TEXT) TO authenticated;
