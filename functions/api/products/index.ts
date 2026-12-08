import { requireAdmin, writeAuditLog } from '../../lib/audit';
import { jsonResponse } from '../../lib/auth';
import { executeChunkedBatch, parseJsonBody, toIntRupiah } from '../../lib/d1Helpers';
import { isMissingCashierEntrySchemaError } from '../../lib/productSchema';
import type { AppPagesFunction } from '../../lib/types';

interface ProductJoinedRow {
  id: string;
  sku: string;
  name: string;
  category_id: string | null;
  category_name: string | null;
  unit: string;
  buy_price: number;
  sell_price: number;
  stock: number;
  min_stock_alert: number;
  is_active: number;
  is_cashier_entry?: number;
  cashier_initial_stock?: number | null;
  cashier_entry_note?: string | null;
  cashier_entered_by?: string | null;
  cashier_entered_at?: string | null;
  created_at: string;
  updated_at: string;
}

function serializeProduct(row: ProductJoinedRow) {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    category_id: row.category_id ?? null,
    category_name: row.category_name ?? null,
    product_categories: row.category_id
      ? { id: row.category_id, name: row.category_name ?? null }
      : null,
    unit: row.unit || 'pcs',
    buy_price: Number(row.buy_price ?? 0),
    sell_price: Number(row.sell_price ?? 0),
    stock: Number(row.stock ?? 0),
    min_stock_alert: Number(row.min_stock_alert ?? 5),
    is_active: Number(row.is_active) === 1,
    is_cashier_entry: Number(row.is_cashier_entry ?? 0) === 1,
    cashier_initial_stock:
      row.cashier_initial_stock !== null && row.cashier_initial_stock !== undefined
        ? Number(row.cashier_initial_stock)
        : null,
    cashier_entry_note: row.cashier_entry_note ?? null,
    cashier_entered_by: row.cashier_entered_by ?? null,
    cashier_entered_at: row.cashier_entered_at ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export const onRequestGet: AppPagesFunction = async ({ request, env, data }) => {
  if (!data.user) {
    return jsonResponse({ error: 'Unauthorized: Sesi tidak ditemukan.' }, 401);
  }

  const url = new URL(request.url);
  const search = (url.searchParams.get('search') || '').trim();
  const categoryId = (url.searchParams.get('category_id') || '').trim();
  const activeOnly = (url.searchParams.get('active_only') || '').trim().toLowerCase();
  const lowStock = (url.searchParams.get('low_stock') || '').trim().toLowerCase();
  const compact = (url.searchParams.get('compact') || '').trim().toLowerCase();
  const includeSummary = (url.searchParams.get('include_summary') || '').trim().toLowerCase();
  const rawLimit = url.searchParams.get('limit');
  const rawPage = url.searchParams.get('page');
  const sortBy = (url.searchParams.get('sort_by') || '').trim().toLowerCase();
  const sortDir = (url.searchParams.get('sort_dir') || 'asc').trim().toLowerCase() === 'desc' ? 'DESC' : 'ASC';

  const isCompactMode = compact === '1' || compact === 'true';
  const isPaginated = rawLimit !== null && rawLimit !== '';
  const limit = isPaginated
    ? Math.min(200, Math.max(1, Math.trunc(Number(rawLimit) || 10)))
    : 0;
  const page = isPaginated
    ? Math.max(1, Math.trunc(Number(rawPage) || 1))
    : 1;
  const offset = isPaginated ? (page - 1) * limit : 0;

  const whereClauses: string[] = [];
  const bindings: unknown[] = [];

  if (search) {
    const pattern = `%${search.toLowerCase()}%`;
    whereClauses.push('(LOWER(p.sku) LIKE ? OR LOWER(p.name) LIKE ?)');
    bindings.push(pattern, pattern);
  }

  if (categoryId && categoryId !== 'all') {
    whereClauses.push('p.category_id = ?');
    bindings.push(categoryId);
  }

  if (activeOnly === 'true' || activeOnly === '1') {
    whereClauses.push('p.is_active = 1');
  }

  if (lowStock === 'true' || lowStock === '1') {
    whereClauses.push('p.stock <= p.min_stock_alert');
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const sortMap: Record<string, string> = {
    name: `p.name ${sortDir}, p.created_at ASC`,
    buy_price: `p.buy_price ${sortDir}, p.name ASC`,
    sell_price: `p.sell_price ${sortDir}, p.name ASC`,
    stock: `p.stock ${sortDir}, p.name ASC`,
  };
  const orderBySql = sortMap[sortBy] || 'p.name ASC, p.created_at ASC';

  // Compact POS catalog mode: slim projection, no category JOIN
  if (isCompactMode && !isPaginated) {
    let res: D1Result<ProductJoinedRow>;
    try {
      res = await env.DB.prepare(
        `SELECT
           p.id,
           p.sku,
           p.name,
           p.category_id,
           NULL AS category_name,
           p.unit,
           p.buy_price,
           p.sell_price,
           p.stock,
           p.min_stock_alert,
           p.is_active,
           p.is_cashier_entry,
           p.created_at,
           p.updated_at
         FROM products p
         ${whereSql}
         ORDER BY ${orderBySql}`
      )
        .bind(...bindings)
        .all<ProductJoinedRow>();
    } catch (err) {
      if (!isMissingCashierEntrySchemaError(err)) {
        throw err;
      }
      res = await env.DB.prepare(
        `SELECT
           p.id,
           p.sku,
           p.name,
           p.category_id,
           NULL AS category_name,
           p.unit,
           p.buy_price,
           p.sell_price,
           p.stock,
           p.min_stock_alert,
           p.is_active,
           p.created_at,
           p.updated_at
         FROM products p
         ${whereSql}
         ORDER BY ${orderBySql}`
      )
        .bind(...bindings)
        .all<ProductJoinedRow>();
    }

    const products = (res.results ?? []).map(serializeProduct);
    return jsonResponse({ products, total: products.length }, 200);
  }

  const paginationSql = isPaginated ? ' LIMIT ? OFFSET ?' : '';
  const queryBindings = isPaginated ? [...bindings, limit, offset] : bindings;

  const selectWithCashier = `SELECT
         p.id,
         p.sku,
         p.name,
         p.category_id,
         pc.name AS category_name,
         p.unit,
         p.buy_price,
         p.sell_price,
         p.stock,
         p.min_stock_alert,
         p.is_active,
         p.is_cashier_entry,
         p.cashier_initial_stock,
         p.cashier_entry_note,
         p.cashier_entered_by,
         p.cashier_entered_at,
         p.created_at,
         p.updated_at
       FROM products p
       LEFT JOIN product_categories pc ON pc.id = p.category_id
       ${whereSql}
       ORDER BY ${orderBySql}${paginationSql}`;

  const selectFallback = `SELECT
         p.id,
         p.sku,
         p.name,
         p.category_id,
         pc.name AS category_name,
         p.unit,
         p.buy_price,
         p.sell_price,
         p.stock,
         p.min_stock_alert,
         p.is_active,
         p.created_at,
         p.updated_at
       FROM products p
       LEFT JOIN product_categories pc ON pc.id = p.category_id
       ${whereSql}
       ORDER BY ${orderBySql}${paginationSql}`;

  let res: D1Result<ProductJoinedRow>;
  let hasCashierEntrySchema = true;
  try {
    res = await env.DB.prepare(selectWithCashier)
      .bind(...queryBindings)
      .all<ProductJoinedRow>();
  } catch (err) {
    if (!isMissingCashierEntrySchemaError(err)) {
      throw err;
    }
    hasCashierEntrySchema = false;
    res = await env.DB.prepare(selectFallback)
      .bind(...queryBindings)
      .all<ProductJoinedRow>();
  }

  const products = (res.results ?? []).map(serializeProduct);

  if (!isPaginated) {
    return jsonResponse({ products, total: products.length }, 200);
  }

  const wantSummary = includeSummary === '1' || includeSummary === 'true';

  const [countRow, lowStockRow, cashierEntryRes] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS total FROM products p ${whereSql}`)
      .bind(...bindings)
      .first<{ total: number }>(),
    wantSummary
      ? env.DB.prepare('SELECT COUNT(*) AS low_stock_count FROM products WHERE stock <= min_stock_alert')
          .first<{ low_stock_count: number }>()
      : Promise.resolve(null),
    wantSummary && hasCashierEntrySchema
      ? env.DB.prepare(
          `SELECT
             p.id, p.sku, p.name, p.category_id, pc.name AS category_name,
             p.unit, p.buy_price, p.sell_price, p.stock, p.min_stock_alert,
             p.is_active, p.is_cashier_entry, p.cashier_initial_stock,
             p.cashier_entry_note, p.cashier_entered_by, p.cashier_entered_at,
             p.created_at, p.updated_at
           FROM products p
           LEFT JOIN product_categories pc ON pc.id = p.category_id
           WHERE p.is_cashier_entry = 1
           ORDER BY p.cashier_entered_at DESC, p.created_at DESC
           LIMIT 50`
        )
          .all<ProductJoinedRow>()
          .catch(() => ({ results: [] as ProductJoinedRow[] }))
      : Promise.resolve({ results: [] as ProductJoinedRow[] }),
  ]);

  const total = Number(countRow?.total ?? products.length);
  const responsePayload: Record<string, unknown> = {
    products,
    total,
    page,
    limit,
  };

  if (wantSummary) {
    responsePayload.lowStockCount = Number(lowStockRow?.low_stock_count ?? 0);
    responsePayload.cashierEntryProducts = (cashierEntryRes.results ?? []).map(serializeProduct);
  }

  return jsonResponse(responsePayload, 200);
};

interface NormalizedProductInput {
  sku: string;
  name: string;
  category_id?: string | null;
  unit: string;
  buy_price: number;
  sell_price: number;
  stock: number;
  min_stock_alert: number;
  is_active: number;
}

export const onRequestPost: AppPagesFunction = async (context) => {
  const { request, env, data } = context;
  if (!data.user) {
    return jsonResponse({ error: 'Unauthorized: Sesi tidak ditemukan.' }, 401);
  }

  const body = await parseJsonBody(request);
  if (!body) {
    return jsonResponse({ error: 'Format body JSON tidak valid.' }, 400);
  }

  const nowIso = new Date().toISOString();

  // Optional bulk utilities for ManajemenProduk inventory tools (admin only)
  if (!Array.isArray(body.products) && typeof body.action === 'string') {
    const adminErr = requireAdmin(context);
    if (adminErr) return adminErr;

    const action = body.action.trim().toLowerCase();

    if (action === 'bulk_set_stock') {
      const targetStock = toIntRupiah(body.target_stock ?? body.stock, -1);
      if (targetStock < 0) {
        return jsonResponse({ error: 'target_stock harus bernilai >= 0.' }, 400);
      }

      const res = await env.DB.prepare(
        'UPDATE products SET stock = ?, updated_at = ? WHERE COALESCE(stock, -1) != ?'
      )
        .bind(targetStock, nowIso, targetStock)
        .run();

      const updatedCount = Number(res.meta?.changes ?? 0);
      await writeAuditLog(env.DB, {
        userId: data.user.id,
        userEmail: data.user.email,
        performerName: data.user.full_name,
        tableName: 'products',
        recordId: 'BULK_STOCK',
        action: 'BULK_SET_STOCK',
        newData: { target_stock: targetStock, updated_count: updatedCount },
        notes: `Set stok massal seluruh produk menjadi ${targetStock}`,
      });

      return jsonResponse({ success: true, target_stock: targetStock, updatedCount }, 200);
    }

    if (action === 'bulk_set_min_stock') {
      const minStockAlert = toIntRupiah(body.min_stock_alert ?? body.min_stock, -1);
      if (minStockAlert < 0) {
        return jsonResponse({ error: 'min_stock_alert harus bernilai >= 0.' }, 400);
      }

      const res = await env.DB.prepare(
        'UPDATE products SET min_stock_alert = ?, updated_at = ? WHERE COALESCE(min_stock_alert, -1) != ?'
      )
        .bind(minStockAlert, nowIso, minStockAlert)
        .run();

      const updatedCount = Number(res.meta?.changes ?? 0);
      await writeAuditLog(env.DB, {
        userId: data.user.id,
        userEmail: data.user.email,
        performerName: data.user.full_name,
        tableName: 'products',
        recordId: 'BULK_MIN_STOCK',
        action: 'BULK_SET_MIN_STOCK',
        newData: { min_stock_alert: minStockAlert, updated_count: updatedCount },
        notes: `Set batas minimum stok massal seluruh produk menjadi ${minStockAlert}`,
      });

      return jsonResponse({ success: true, min_stock_alert: minStockAlert, updatedCount }, 200);
    }

    if (action === 'delete_all') {
      const fkCheck = await env.DB.prepare(
        `SELECT
           (SELECT COUNT(*) FROM purchase_items) AS purchase_item_count,
           (SELECT COUNT(*) FROM purchase_return_items) AS return_item_count`
      ).first<{ purchase_item_count: number; return_item_count: number }>();

      if (
        Number(fkCheck?.purchase_item_count ?? 0) > 0 ||
        Number(fkCheck?.return_item_count ?? 0) > 0
      ) {
        return jsonResponse(
          {
            error:
              'Sebagian produk tidak dapat dihapus karena sudah memiliki riwayat transaksi pembelian/retur. Gunakan opsi Reset Stok ke 0.',
          },
          409
        );
      }

      const res = await env.DB.prepare('DELETE FROM products').run();
      const deletedCount = Number(res.meta?.changes ?? 0);

      await writeAuditLog(env.DB, {
        userId: data.user.id,
        userEmail: data.user.email,
        performerName: data.user.full_name,
        tableName: 'products',
        recordId: 'DELETE_ALL',
        action: 'DELETE_ALL',
        oldData: { deleted_count: deletedCount },
        notes: `Hapus seluruh ${deletedCount} produk dari katalog`,
      });

      return jsonResponse({ success: true, deletedCount }, 200);
    }
  }

  // Batch upsert mode (Excel catalog import, admin only)
  if (Array.isArray(body.products)) {
    const adminErr = requireAdmin(context);
    if (adminErr) return adminErr;

    const rawList = body.products as unknown[];
    const uniqueMap = new Map<string, NormalizedProductInput>();
    let duplicateMergedCount = 0;

    for (const raw of rawList) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const sku = String(item.sku ?? '').trim();
      const name = String(item.name ?? item.nama_produk ?? '').trim();
      if (!sku || !name) continue;

      const key = sku.toLowerCase();
      if (uniqueMap.has(key)) {
        duplicateMergedCount += 1;
      }

      const unit = String(item.unit ?? item.satuan ?? 'pcs').trim() || 'pcs';
      const buy_price = Math.max(0, toIntRupiah(item.buy_price ?? item.harga_beli, 0));
      const sell_price = Math.max(0, toIntRupiah(item.sell_price ?? item.harga_jual, 0));
      const stock = Math.max(0, toIntRupiah(item.stock ?? item.stok_awal, 0));
      const min_stock_alert = Math.max(
        0,
        toIntRupiah(item.min_stock_alert ?? item.min_stok_alert, 5)
      );
      const is_active =
        item.is_active === false || item.is_active === 0 ? 0 : 1;

      const hasCategoryField =
        item.category_id !== undefined &&
        item.category_id !== null &&
        String(item.category_id).trim() !== '';

      const normalized: NormalizedProductInput = {
        sku,
        name,
        unit,
        buy_price,
        sell_price,
        stock,
        min_stock_alert,
        is_active,
      };
      if (hasCategoryField) {
        normalized.category_id = String(item.category_id).trim();
      }

      uniqueMap.set(key, normalized);
    }

    const items = Array.from(uniqueMap.values());
    if (items.length === 0) {
      return jsonResponse({ error: 'Tidak ada produk valid untuk diimpor.' }, 400);
    }

    const existingRows = await env.DB.prepare(
      `SELECT id, sku, name, category_id, unit, buy_price, sell_price, stock, min_stock_alert, is_active
       FROM products`
    ).all<{
      id: string;
      sku: string;
      name: string;
      category_id: string | null;
      unit: string;
      buy_price: number;
      sell_price: number;
      stock: number;
      min_stock_alert: number;
      is_active: number;
    }>();
    const existingBySkuLower = new Map<
      string,
      {
        id: string;
        sku: string;
        name: string;
        category_id: string | null;
        unit: string;
        buy_price: number;
        sell_price: number;
        stock: number;
        min_stock_alert: number;
        is_active: number;
      }
    >();
    for (const row of existingRows.results ?? []) {
      existingBySkuLower.set(String(row.sku).trim().toLowerCase(), row);
    }

    const statements: D1PreparedStatement[] = [];
    let insertedCount = 0;
    let updatedCount = 0;
    let skippedUnchangedCount = 0;

    for (const item of items) {
      const existing = existingBySkuLower.get(item.sku.toLowerCase());
      if (existing) {
        const effectiveCategoryId =
          item.category_id !== undefined ? item.category_id : existing.category_id ?? null;
        const isUnchanged =
          String(existing.sku) === item.sku &&
          String(existing.name) === item.name &&
          (existing.category_id ?? null) === effectiveCategoryId &&
          String(existing.unit || 'pcs') === item.unit &&
          Number(existing.buy_price ?? 0) === item.buy_price &&
          Number(existing.sell_price ?? 0) === item.sell_price &&
          Number(existing.stock ?? 0) === item.stock &&
          Number(existing.min_stock_alert ?? 5) === item.min_stock_alert &&
          Number(existing.is_active ?? 1) === item.is_active;

        if (isUnchanged) {
          skippedUnchangedCount += 1;
          continue;
        }

        updatedCount += 1;
        if (item.category_id !== undefined) {
          statements.push(
            env.DB.prepare(
              `UPDATE products
               SET sku = ?, name = ?, category_id = ?, unit = ?, buy_price = ?, sell_price = ?,
                   stock = ?, min_stock_alert = ?, is_active = ?, updated_at = ?
               WHERE id = ?`
            ).bind(
              item.sku,
              item.name,
              item.category_id,
              item.unit,
              item.buy_price,
              item.sell_price,
              item.stock,
              item.min_stock_alert,
              item.is_active,
              nowIso,
              existing.id
            )
          );
        } else {
          // Preserve existing category_id when Excel row leaves category_id unspecified
          statements.push(
            env.DB.prepare(
              `UPDATE products
               SET sku = ?, name = ?, unit = ?, buy_price = ?, sell_price = ?,
                   stock = ?, min_stock_alert = ?, is_active = ?, updated_at = ?
               WHERE id = ?`
            ).bind(
              item.sku,
              item.name,
              item.unit,
              item.buy_price,
              item.sell_price,
              item.stock,
              item.min_stock_alert,
              item.is_active,
              nowIso,
              existing.id
            )
          );
        }
      } else {
        insertedCount += 1;
        const newId = crypto.randomUUID();
        statements.push(
          env.DB.prepare(
            `INSERT INTO products (
               id, sku, name, category_id, unit, buy_price, sell_price,
               stock, min_stock_alert, is_active, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(sku) DO UPDATE SET
               name = excluded.name,
               category_id = COALESCE(excluded.category_id, products.category_id),
               unit = excluded.unit,
               buy_price = excluded.buy_price,
               sell_price = excluded.sell_price,
               stock = excluded.stock,
               min_stock_alert = excluded.min_stock_alert,
               is_active = excluded.is_active,
               updated_at = excluded.updated_at
             WHERE products.name != excluded.name
                OR COALESCE(products.category_id, '') != COALESCE(excluded.category_id, products.category_id, '')
                OR products.unit != excluded.unit
                OR products.buy_price != excluded.buy_price
                OR products.sell_price != excluded.sell_price
                OR products.stock != excluded.stock
                OR products.min_stock_alert != excluded.min_stock_alert
                OR products.is_active != excluded.is_active`
          ).bind(
            newId,
            item.sku,
            item.name,
            item.category_id ?? null,
            item.unit,
            item.buy_price,
            item.sell_price,
            item.stock,
            item.min_stock_alert,
            item.is_active,
            nowIso,
            nowIso
          )
        );
      }
    }

    if (statements.length > 0) {
      await executeChunkedBatch(env.DB, statements);
    }

    await writeAuditLog(env.DB, {
      userId: data.user.id,
      userEmail: data.user.email,
      performerName: data.user.full_name,
      tableName: 'products',
      recordId: 'BATCH_UPSERT',
      action: 'BATCH_UPSERT',
      newData: {
        totalCount: items.length,
        insertedCount,
        updatedCount,
        skippedUnchangedCount,
        duplicateMergedCount,
      },
      notes: `Impor batch katalog produk: ${insertedCount} baru, ${updatedCount} diperbarui, ${skippedUnchangedCount} tidak berubah`,
    });

    return jsonResponse(
      {
        success: true,
        totalCount: items.length,
        insertedCount,
        updatedCount,
        skippedUnchangedCount,
        duplicateMergedCount,
      },
      201
    );
  }

  // Single product insert (admin or POS-enabled operator in cashier-entry mode)
  const isOperator = data.user.role === 'operator';
  if (isOperator) {
    if (!data.user.can_access_pos) {
      return jsonResponse(
        { error: 'Forbidden: Akun operator tidak memiliki izin akses Kasir POS.' },
        403
      );
    }
  } else {
    const adminErr = requireAdmin(context);
    if (adminErr) return adminErr;
  }

  const isCashierEntry = isOperator
    ? true
    : body.is_cashier_entry === true || body.is_cashier_entry === 1;

  const sku = typeof body.sku === 'string' ? body.sku.trim() : '';
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const unit =
    typeof body.unit === 'string' && body.unit.trim() ? body.unit.trim() : 'pcs';
  const categoryId =
    typeof body.category_id === 'string' && body.category_id.trim()
      ? body.category_id.trim()
      : null;

  if (!sku || !name) {
    return jsonResponse({ error: 'SKU dan nama produk wajib diisi.' }, 400);
  }

  let buyPrice = toIntRupiah(body.buy_price, 0);
  const sellPrice = toIntRupiah(body.sell_price, 0);
  let stock = toIntRupiah(body.stock, 0);
  const minStockAlert = toIntRupiah(body.min_stock_alert, 5);
  let isActive = body.is_active === false || body.is_active === 0 ? 0 : 1;

  let cashierInitialStock: number | null = null;
  let cashierEntryNote: string | null = null;
  let cashierEnteredBy: string | null = null;
  let cashierEnteredAt: string | null = null;

  if (isCashierEntry) {
    // Kasir darurat tidak menginput harga beli (diset sementara 0) dan wajib mengisi stok awal >= 1
    buyPrice = 0;
    const initialStock = toIntRupiah(body.initial_stock ?? body.stock, 0);
    if (initialStock < 1 || initialStock > 100000) {
      return jsonResponse(
        { error: 'Jumlah awal di rak wajib antara 1 hingga 100.000 unit.' },
        400
      );
    }
    stock = initialStock;
    isActive = 1;
    cashierInitialStock = initialStock;
    cashierEntryNote =
      typeof body.cashier_entry_note === 'string' && body.cashier_entry_note.trim()
        ? body.cashier_entry_note.trim()
        : null;
    cashierEnteredBy = data.user.id;
    cashierEnteredAt = nowIso;
  }

  if (buyPrice < 0 || sellPrice < 0 || stock < 0 || minStockAlert < 0) {
    return jsonResponse(
      { error: 'Harga beli, harga jual, stok, dan min stok alert tidak boleh negatif.' },
      400
    );
  }

  const duplicateSku = await env.DB.prepare(
    'SELECT id FROM products WHERE LOWER(TRIM(sku)) = LOWER(?) LIMIT 1'
  )
    .bind(sku)
    .first<{ id: string }>();

  if (duplicateSku) {
    return jsonResponse({ error: `SKU "${sku}" sudah terdaftar pada produk lain.` }, 409);
  }

  let categoryName: string | null = null;
  if (categoryId) {
    const catRow = await env.DB.prepare(
      'SELECT id, name FROM product_categories WHERE id = ? LIMIT 1'
    )
      .bind(categoryId)
      .first<{ id: string; name: string }>();
    if (!catRow) {
      return jsonResponse({ error: 'Kategori produk tidak ditemukan.' }, 404);
    }
    categoryName = catRow.name;
  }

  const id = crypto.randomUUID();
  let persistedCashierSchema = true;
  try {
    await env.DB.prepare(
      `INSERT INTO products (
         id, sku, name, category_id, unit, buy_price, sell_price,
         stock, min_stock_alert, is_active,
         is_cashier_entry, cashier_initial_stock, cashier_entry_note,
         cashier_entered_by, cashier_entered_at,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        sku,
        name,
        categoryId,
        unit,
        buyPrice,
        sellPrice,
        stock,
        minStockAlert,
        isActive,
        isCashierEntry ? 1 : 0,
        cashierInitialStock,
        cashierEntryNote,
        cashierEnteredBy,
        cashierEnteredAt,
        nowIso,
        nowIso
      )
      .run();

    if (isCashierEntry) {
      await env.DB.prepare(
        `INSERT INTO cashier_product_notifications (
           id, product_id, sku, product_name, initial_stock, sell_price,
           created_by, created_by_name, is_resolved, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
        .bind(
          crypto.randomUUID(),
          id,
          sku,
          name,
          cashierInitialStock ?? stock,
          sellPrice,
          data.user.id,
          data.user.full_name || data.user.email,
          nowIso
        )
        .run();
    }
  } catch (err) {
    if (!isMissingCashierEntrySchemaError(err)) {
      throw err;
    }
    persistedCashierSchema = false;
    await env.DB.prepare(
      `INSERT INTO products (
         id, sku, name, category_id, unit, buy_price, sell_price,
         stock, min_stock_alert, is_active, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        sku,
        name,
        categoryId,
        unit,
        buyPrice,
        sellPrice,
        stock,
        minStockAlert,
        isActive,
        nowIso,
        nowIso
      )
      .run();
  }

  const product = serializeProduct({
    id,
    sku,
    name,
    category_id: categoryId,
    category_name: categoryName,
    unit,
    buy_price: buyPrice,
    sell_price: sellPrice,
    stock,
    min_stock_alert: minStockAlert,
    is_active: isActive,
    is_cashier_entry: persistedCashierSchema && isCashierEntry ? 1 : 0,
    cashier_initial_stock: persistedCashierSchema ? cashierInitialStock : null,
    cashier_entry_note: persistedCashierSchema ? cashierEntryNote : null,
    cashier_entered_by: persistedCashierSchema ? cashierEnteredBy : null,
    cashier_entered_at: persistedCashierSchema ? cashierEnteredAt : null,
    created_at: nowIso,
    updated_at: nowIso,
  });

  await writeAuditLog(env.DB, {
    userId: data.user.id,
    userEmail: data.user.email,
    performerName: data.user.full_name,
    tableName: 'products',
    recordId: id,
    action: isCashierEntry ? 'CASHIER_CREATE' : 'CREATE',
    newData: product,
    notes: isCashierEntry
      ? `Input barang baru darurat kasir: ${sku} - ${name} (Stok awal: ${stock} ${unit})`
      : `Tambah produk baru: ${sku} - ${name}`,
  });

  return jsonResponse({ product }, 201);
};
