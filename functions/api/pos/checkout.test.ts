import { describe, expect, it, vi } from 'vitest';
import { onRequestPost } from './checkout';

interface MockDbOptions {
  cashierExists?: boolean;
  batchError?: Error | null;
  auditError?: Error | null;
}

function createMockDb(options: MockDbOptions = {}) {
  const executedBatches: Array<Array<{ sql: string; args: unknown[] }>> = [];
  const executedQueries: Array<{ sql: string; args: unknown[] }> = [];

  const db = {
    prepare(sql: string) {
      let boundArgs: unknown[] = [];
      const stmt = {
        sql,
        get args() {
          return boundArgs;
        },
        bind(...args: unknown[]) {
          boundArgs = args;
          return stmt;
        },
        async all<T>() {
          executedQueries.push({ sql, args: boundArgs });
          if (/FROM products/i.test(sql)) {
            return {
              results: [
                {
                  id: 'prod-1',
                  sku: 'SKU-001',
                  name: 'Kopi Sachet',
                  buy_price: 8000,
                  sell_price: 11000,
                  stock: 15,
                  is_active: 1,
                },
              ] as unknown as T[],
            };
          }
          if (/SELECT sale_number FROM sales/i.test(sql)) {
            return { results: [{ sale_number: 'POS2612-0003' }] as unknown as T[] };
          }
          return { results: [] as T[] };
        },
        async first<T>() {
          executedQueries.push({ sql, args: boundArgs });
          if (/SELECT id, status FROM cashier_shifts/i.test(sql)) {
            return { id: 'shift-1', status: 'open' } as unknown as T;
          }
          if (/SELECT id FROM users WHERE id = \?/i.test(sql)) {
            return (options.cashierExists ? { id: String(boundArgs[0]) } : null) as unknown as T;
          }
          if (/SELECT audit_logging_enabled FROM cooperative_settings/i.test(sql)) {
            return { audit_logging_enabled: 1 } as unknown as T;
          }
          return null;
        },
        async run() {
          executedQueries.push({ sql, args: boundArgs });
          if (/INSERT INTO audit_logs/i.test(sql) && options.auditError) {
            throw options.auditError;
          }
          return { success: true, meta: { changes: 1 } };
        },
      };
      return stmt;
    },
    async batch(statements: Array<{ sql: string; args: unknown[] }>) {
      executedBatches.push(statements.map((s) => ({ sql: s.sql, args: s.args })));
      if (options.batchError) {
        throw options.batchError;
      }
      return statements.map(() => ({ success: true, meta: { changes: 1 } }));
    },
  };

  return {
    db: db as unknown as D1Database,
    executedBatches,
    executedQueries,
  };
}

function buildContext(db: D1Database, body: Record<string, unknown>, role: 'admin' | 'operator' = 'admin') {
  const request = new Request('https://siskop.pages.dev/api/pos/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  return {
    request,
    env: { DB: db, JWT_SECRET: 'test-secret' },
    data: {
      user: {
        id: 'admin-user-1',
        email: 'admin@fashionstore-keisya.pages.dev',
        full_name: 'Admin Utama',
        role,
        is_active: true,
        can_access_pos: true,
        can_access_opname: true,
        opname_only: false,
        restrictions: [],
      },
    },
  } as unknown as Parameters<typeof onRequestPost>[0];
}

describe('POST /api/pos/checkout', () => {
  it('processes cash checkout (total Rp 11.000, paid Rp 50.000) cleanly with D1 batch writes', async () => {
    const { db, executedBatches } = createMockDb();
    const ctx = buildContext(db, {
      member_id: null,
      cashier_id: 'admin-user-1',
      shift_id: 'shift-1',
      subtotal: 11000,
      discount: 0,
      total_amount: 11000,
      paid_cash: 50000,
      paid_deposit: 0,
      paid_credit: 0,
      payment_scheme: 'cash',
      transaction_date: '2026-12-07',
      items: [
        {
          product_id: 'prod-1',
          product_name: 'Kopi Sachet',
          qty: 1,
          price: 11000,
        },
      ],
    });

    const response = await onRequestPost(ctx);
    const json = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(201);
    expect(json.success).toBe(true);
    expect(json.total_amount).toBe(11000);
    expect(json.paid_cash).toBe(11000);
    expect(json.change).toBe(39000);
    expect(json.payment_scheme).toBe('cash');
    expect(json.sale_number).toBe('POS2612-0004');

    expect(executedBatches).toHaveLength(1);
    const sqlList = executedBatches[0].map((s) => s.sql);
    expect(sqlList.some((s) => /UPDATE products/i.test(s))).toBe(true);
    expect(sqlList.some((s) => /INSERT INTO sales/i.test(s))).toBe(true);
    expect(sqlList.some((s) => /INSERT INTO sale_items/i.test(s))).toBe(true);
    expect(sqlList.some((s) => /INSERT INTO stock_movements/i.test(s))).toBe(true);
    expect(sqlList.some((s) => /INSERT INTO cash_flow/i.test(s))).toBe(true);
    expect(sqlList.some((s) => /UPDATE cashier_shifts/i.test(s))).toBe(true);
  });

  it('falls back safely to authenticated user id when admin passes non-existent cashier_id', async () => {
    const { db, executedBatches } = createMockDb({ cashierExists: false });
    const ctx = buildContext(db, {
      member_id: null,
      cashier_id: '00000000-0000-0000-0000-000000000000',
      shift_id: 'shift-1',
      subtotal: 11000,
      discount: 0,
      total_amount: 11000,
      paid_cash: 50000,
      paid_deposit: 0,
      paid_credit: 0,
      payment_scheme: 'cash',
      transaction_date: '2026-12-07',
      items: [{ product_id: 'prod-1', product_name: 'Kopi Sachet', qty: 1, price: 11000 }],
    });

    const response = await onRequestPost(ctx);
    const json = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(201);
    expect(json.success).toBe(true);

    const insertSale = executedBatches[0].find((s) => /INSERT INTO sales/i.test(s.sql));
    expect(insertSale?.args[3]).toBe('admin-user-1');
  });

  it('still returns 201 when writeAuditLog fails after D1 batch commits', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { db } = createMockDb({ auditError: new Error('audit_logs write failed') });
    const ctx = buildContext(db, {
      member_id: null,
      shift_id: 'shift-1',
      subtotal: 11000,
      discount: 0,
      total_amount: 11000,
      paid_cash: 50000,
      paid_deposit: 0,
      paid_credit: 0,
      payment_scheme: 'cash',
      transaction_date: '2026-12-07',
      items: [{ product_id: 'prod-1', product_name: 'Kopi Sachet', qty: 1, price: 11000 }],
    });

    const response = await onRequestPost(ctx);
    const json = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(201);
    expect(json.success).toBe(true);
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('returns explicit DB error detail instead of generic 500 message when batch fails', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { db } = createMockDb({
      batchError: new Error('D1_ERROR: CHECK constraint failed: sales'),
    });
    const ctx = buildContext(db, {
      member_id: null,
      shift_id: 'shift-1',
      subtotal: 11000,
      discount: 0,
      total_amount: 11000,
      paid_cash: 50000,
      paid_deposit: 0,
      paid_credit: 0,
      payment_scheme: 'cash',
      transaction_date: '2026-12-07',
      items: [{ product_id: 'prod-1', product_name: 'Kopi Sachet', qty: 1, price: 11000 }],
    });

    const response = await onRequestPost(ctx);
    const json = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(500);
    expect(String(json.error)).toContain('D1_ERROR: CHECK constraint failed: sales');
    expect(json.detail).toBe('D1_ERROR: CHECK constraint failed: sales');
    errSpy.mockRestore();
  });
});
