import { apiFetch } from '../lib/apiClient';
import type { Produk } from './koperasiService';

const IDB_NAME = 'simkop_pos_cache_db';
const IDB_STORE = 'catalog';
const CACHE_KEY = 'simkop_pos_catalog_v1';

interface CachedCatalogRecord {
  products: Produk[];
  cachedAt: number;
}

let memoryCache: CachedCatalogRecord | null = null;

function normalizePosProduct(raw: any): Produk {
  return {
    id: String(raw.id),
    sku: String(raw.sku ?? ''),
    name: String(raw.name ?? ''),
    category_id: raw.category_id ?? null,
    unit: String(raw.unit || 'pcs'),
    buy_price: Number(raw.buy_price ?? 0),
    sell_price: Number(raw.sell_price ?? 0),
    stock: Number(raw.stock ?? 0),
    min_stock_alert: Number(raw.min_stock_alert ?? 5),
    is_active: raw.is_active !== false && Number(raw.is_active ?? 1) === 1,
    is_cashier_entry: Boolean(raw.is_cashier_entry),
    created_at: String(raw.created_at ?? ''),
    updated_at: String(raw.updated_at ?? ''),
  };
}

function openCatalogDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readPersistentCache(): Promise<CachedCatalogRecord | null> {
  if (memoryCache && memoryCache.products.length > 0) {
    return memoryCache;
  }

  const db = await openCatalogDb();
  if (db) {
    try {
      const record = await new Promise<CachedCatalogRecord | null>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const getReq = store.get(CACHE_KEY);
        getReq.onsuccess = () => {
          const val = getReq.result as CachedCatalogRecord | undefined;
          resolve(val && Array.isArray(val.products) ? val : null);
        };
        getReq.onerror = () => resolve(null);
      });
      if (record && record.products.length > 0) {
        memoryCache = record;
        return record;
      }
    } catch {
      // fall through to localStorage
    }
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CachedCatalogRecord;
        if (parsed && Array.isArray(parsed.products) && parsed.products.length > 0) {
          memoryCache = parsed;
          return parsed;
        }
      }
    }
  } catch {
    // ignore storage errors
  }

  return null;
}

async function writePersistentCache(record: CachedCatalogRecord): Promise<void> {
  memoryCache = record;

  const db = await openCatalogDb();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(record, CACHE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      return;
    } catch {
      // fall through to localStorage
    }
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CACHE_KEY, JSON.stringify(record));
    }
  } catch {
    // ignore quota exceeded
  }
}

/**
 * Load active POS product catalog from local IndexedDB/memory cache (0 D1 reads on hit).
 * Fetches from D1 (`GET /api/products?active_only=1&compact=1`) only on cache miss or manual refresh.
 */
export async function loadPosCatalog(
  forceRefresh = false
): Promise<{ products: Produk[]; fromCache: boolean; cachedAt: number }> {
  if (!forceRefresh) {
    const cached = await readPersistentCache();
    if (cached && cached.products.length > 0) {
      return {
        products: cached.products,
        fromCache: true,
        cachedAt: cached.cachedAt,
      };
    }
  }

  const res = await apiFetch<{ products?: any[] }>('/api/products?active_only=1&compact=1', {
    method: 'GET',
  });
  const products = (res.products ?? []).map(normalizePosProduct);
  const record: CachedCatalogRecord = {
    products,
    cachedAt: Date.now(),
  };
  await writePersistentCache(record);

  return {
    products,
    fromCache: false,
    cachedAt: record.cachedAt,
  };
}

/**
 * Decrement stock locally after a successful checkout without re-fetching D1.
 */
export async function applyLocalStockDelta(
  items: Array<{ id: string; qty: number }>
): Promise<Produk[]> {
  const existing = await readPersistentCache();
  if (!existing) return [];

  const qtyById = new Map<string, number>();
  for (const item of items) {
    if (!item.id) continue;
    qtyById.set(item.id, (qtyById.get(item.id) ?? 0) + Number(item.qty || 0));
  }

  const updated = existing.products.map((prod) => {
    const soldQty = qtyById.get(prod.id);
    if (!soldQty) return prod;
    return {
      ...prod,
      stock: Math.max(0, Number(prod.stock ?? 0) - soldQty),
    };
  });

  await writePersistentCache({
    products: updated,
    cachedAt: existing.cachedAt,
  });

  return updated;
}

/**
 * Insert or update a single product in the local POS catalog cache
 * (used after cashier emergency product entry or inline price edit).
 */
export async function upsertLocalCatalogProduct(product: Produk): Promise<Produk[]> {
  const existing = await readPersistentCache();
  const list = existing ? existing.products : [];
  const normalized = normalizePosProduct(product);
  const idx = list.findIndex((p) => p.id === normalized.id);
  const next =
    idx >= 0
      ? list.map((p, i) => (i === idx ? { ...p, ...normalized } : p))
      : [normalized, ...list];

  await writePersistentCache({
    products: next,
    cachedAt: existing?.cachedAt ?? Date.now(),
  });

  return next;
}
