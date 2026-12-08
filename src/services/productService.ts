import { apiFetch } from '../lib/apiClient';
import type { Produk } from './koperasiService';

export interface ImportProgress {
  currentBatch: number;
  totalBatches: number;
  processedCount: number;
  totalCount: number;
}

export interface ImportExcelProductRow {
  sku?: unknown;
  nama_produk?: unknown;
  name?: unknown;
  kategori?: unknown;
  category?: unknown;
  category_id?: unknown;
  satuan?: unknown;
  unit?: unknown;
  harga_beli?: unknown;
  buy_price?: unknown;
  harga_jual?: unknown;
  sell_price?: unknown;
  stok_awal?: unknown;
  stock?: unknown;
  min_stok_alert?: unknown;
  min_stock_alert?: unknown;
}

export interface ImportProductsResult {
  totalCount: number;
  duplicateMergedCount: number;
  totalBatches: number;
}

interface ProductUpsertPayload {
  sku: string;
  name: string;
  category_id?: string | null;
  unit: string;
  buy_price: number;
  sell_price: number;
  stock: number;
  min_stock_alert: number;
  is_active: boolean;
  updated_at: string;
}

function normalizeProductRow(p: Produk): Produk {
  return {
    ...p,
    buy_price: Number(p.buy_price ?? 0),
    sell_price: Number(p.sell_price ?? 0),
    stock: Number(p.stock ?? 0),
    min_stock_alert: Number(p.min_stock_alert ?? 5),
    is_active: Boolean(p.is_active),
    is_cashier_entry: Boolean(p.is_cashier_entry),
    cashier_initial_stock:
      p.cashier_initial_stock !== undefined && p.cashier_initial_stock !== null
        ? Number(p.cashier_initial_stock)
        : null,
  };
}

export interface PaginatedProductsResponse {
  products: Produk[];
  total: number;
  page: number;
  limit: number;
  lowStockCount: number;
  cashierEntryProducts: Produk[];
}

/**
 * Mengambil satu halaman produk dari D1 dengan server-side pagination, sorting, search,
 * dan ringkasan ringan (COUNT low stock & produk input kasir).
 */
export async function fetchProductsPage(params: {
  page: number;
  limit: number;
  search?: string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  includeSummary?: boolean;
}): Promise<PaginatedProductsResponse> {
  const qs = new URLSearchParams();
  qs.set('page', String(Math.max(1, params.page)));
  qs.set('limit', String(Math.min(200, Math.max(1, params.limit))));
  if (params.search && params.search.trim()) {
    qs.set('search', params.search.trim());
  }
  if (params.sortBy) {
    qs.set('sort_by', params.sortBy);
    qs.set('sort_dir', params.sortDir || 'asc');
  }
  if (params.includeSummary !== false) {
    qs.set('include_summary', '1');
  }

  const res = await apiFetch<{
    products?: Produk[];
    total?: number;
    page?: number;
    limit?: number;
    lowStockCount?: number;
    cashierEntryProducts?: Produk[];
  }>(`/api/products?${qs.toString()}`, { method: 'GET' });

  const products = (res.products ?? []).map(normalizeProductRow);
  const cashierEntryProducts = (res.cashierEntryProducts ?? []).map(normalizeProductRow);
  return {
    products,
    total: Number(res.total ?? products.length),
    page: Number(res.page ?? params.page),
    limit: Number(res.limit ?? params.limit),
    lowStockCount: Number(res.lowStockCount ?? 0),
    cashierEntryProducts,
  };
}

/**
 * Mengambil seluruh baris produk dari D1 via GET /api/products.
 */
export async function fetchAllProductsPaged(): Promise<Produk[]> {
  const res = await apiFetch<{ products?: Produk[] }>('/api/products', {
    method: 'GET',
  });
  return (res.products ?? []).map(normalizeProductRow);
}

/**
 * Mengimpor produk dari baris Excel dengan deduplikasi SKU dan chunked upsert
 * (maksimal 100 baris per batch) melalui POST /api/products.
 * Tidak menyertakan category_id agar kategori produk lama yang sudah diatur admin tetap terjaga.
 */
export async function importProductsFromExcel(
  rows: ImportExcelProductRow[],
  onProgress?: (progress: ImportProgress) => void
): Promise<ImportProductsResult> {
  const uniqueMap = new Map<string, ProductUpsertPayload>();
  let duplicateMergedCount = 0;
  const nowIso = new Date().toISOString();

  for (const row of rows) {
    const sku = String(row.sku ?? '').trim();
    const name = String(row.nama_produk ?? row.name ?? '').trim();
    if (!sku || !name) continue;

    const key = sku.toLowerCase();
    if (uniqueMap.has(key)) {
      duplicateMergedCount += 1;
    }

    const unit = String(row.satuan ?? row.unit ?? 'pcs').trim() || 'pcs';
    const buy_price = Math.max(0, Number(row.harga_beli ?? row.buy_price ?? 0) || 0);
    const sell_price = Math.max(0, Number(row.harga_jual ?? row.sell_price ?? 0) || 0);
    const stock = Math.max(0, Math.round(Number(row.stok_awal ?? row.stock ?? 0) || 0));
    const min_stock_alert = Math.max(
      0,
      Math.round(Number(row.min_stok_alert ?? row.min_stock_alert ?? 5) || 5)
    );

    const resolvedCategoryId =
      typeof row.category_id === 'string' && row.category_id.trim() !== ''
        ? row.category_id.trim()
        : undefined;

    const payload: ProductUpsertPayload = {
      sku,
      name,
      unit,
      buy_price,
      sell_price,
      stock,
      min_stock_alert,
      is_active: true,
      updated_at: nowIso,
    };

    if (resolvedCategoryId !== undefined) {
      payload.category_id = resolvedCategoryId;
    }

    uniqueMap.set(key, payload);
  }

  const uniqueProducts = Array.from(uniqueMap.values());
  const totalCount = uniqueProducts.length;
  if (totalCount === 0) {
    return { totalCount: 0, duplicateMergedCount, totalBatches: 0 };
  }

  const withCategory = uniqueProducts.filter((p) => p.category_id !== undefined);
  const withoutCategory = uniqueProducts.filter((p) => p.category_id === undefined);

  const CHUNK_SIZE = 100;
  const groups = [withCategory, withoutCategory].filter((g) => g.length > 0);
  const totalBatches = groups.reduce((acc, g) => acc + Math.ceil(g.length / CHUNK_SIZE), 0);

  let currentBatch = 0;
  let processedCount = 0;

  for (const group of groups) {
    const groupBatches = Math.ceil(group.length / CHUNK_SIZE);
    for (let i = 0; i < groupBatches; i++) {
      currentBatch += 1;
      const batch = group.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      processedCount = Math.min(processedCount + batch.length, totalCount);

      onProgress?.({
        currentBatch,
        totalBatches,
        processedCount,
        totalCount,
      });

      await apiFetch('/api/products', {
        method: 'POST',
        body: JSON.stringify({ products: batch }),
      });
    }
  }

  return {
    totalCount,
    duplicateMergedCount,
    totalBatches,
  };
}

/**
 * Mereset stok seluruh produk di tabel products menjadi 0.
 */
export async function resetAllProductStockToZero(): Promise<void> {
  await bulkSetAllProductStock(0);
}

/**
 * Menghapus seluruh data produk dari tabel products di D1.
 */
export async function deleteAllProductsInventory(): Promise<number> {
  const res = await apiFetch<{ success: boolean; deletedCount?: number }>('/api/products', {
    method: 'POST',
    body: JSON.stringify({ action: 'delete_all' }),
  });

  return Number(res.deletedCount ?? 0);
}

/**
 * Memperbarui stok seluruh produk di tabel products menjadi targetStock (default 100).
 */
export async function bulkSetAllProductStock(targetStock: number = 100): Promise<void> {
  await apiFetch('/api/products', {
    method: 'POST',
    body: JSON.stringify({
      action: 'bulk_set_stock',
      target_stock: targetStock,
    }),
  });
}

/**
 * Memperbarui batas minimum stok (min_stock_alert) seluruh produk di tabel products.
 */
export async function bulkSetAllProductMinStock(minStockAlert: number): Promise<void> {
  const validMinStock = Math.max(0, Math.round(Number(minStockAlert) || 0));
  await apiFetch('/api/products', {
    method: 'POST',
    body: JSON.stringify({
      action: 'bulk_set_min_stock',
      min_stock_alert: validMinStock,
    }),
  });
}

/**
 * Memperbarui harga jual produk (sell_price) langsung dari kasir POS
 * serta mencatat perubahan harga tersebut ke audit_logs di server.
 */
export async function updateProductSellPriceFromPos(
  productId: string,
  newSellPrice: number,
  _oldSellPrice: number,
  _userId?: string
): Promise<void> {
  const validPrice = Math.max(0, Math.round(Number(newSellPrice) || 0));

  await apiFetch(`/api/products/${encodeURIComponent(productId)}`, {
    method: 'PUT',
    body: JSON.stringify({
      sell_price: validPrice,
    }),
  });
}

export interface CashierEmergencyProductPayload {
  sku: string;
  name: string;
  unit: string;
  sell_price: number;
  initial_stock: number;
  note?: string;
}

/**
 * Mendaftarkan produk baru secara darurat oleh kasir di halaman POS.
 * Harga beli diset sementara Rp 0, stok awal dikunci sesuai input awal,
 * dan flag `is_cashier_entry = true` dibuat agar admin menerima notifikasi.
 */
export async function createCashierEmergencyProduct(
  payload: CashierEmergencyProductPayload
): Promise<Produk> {
  const sku = String(payload.sku ?? '').trim();
  const name = String(payload.name ?? '').trim();
  const unit = String(payload.unit ?? '').trim() || 'pcs';
  const sellPrice = Math.round(Number(payload.sell_price));
  const initialStock = Math.trunc(Number(payload.initial_stock));

  if (!sku || !name) {
    throw new Error('Barcode/SKU dan Nama Barang wajib diisi.');
  }

  if (!Number.isFinite(sellPrice) || sellPrice < 0 || sellPrice > 100000000) {
    throw new Error('Harga jual harus bernilai antara Rp 0 hingga Rp 100.000.000.');
  }

  if (!Number.isFinite(initialStock) || initialStock < 1 || initialStock > 100000) {
    throw new Error('Jumlah awal di rak wajib diisi minimal 1 unit (maksimal 100.000).');
  }

  const res = await apiFetch<{ product: Produk }>('/api/products', {
    method: 'POST',
    body: JSON.stringify({
      sku,
      name,
      unit,
      buy_price: 0,
      sell_price: sellPrice,
      stock: initialStock,
      initial_stock: initialStock,
      min_stock_alert: 5,
      is_active: true,
      is_cashier_entry: true,
      cashier_entry_note: payload.note?.trim() || null,
    }),
  });

  return res.product;
}
