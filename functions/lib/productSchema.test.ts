import { describe, expect, it } from 'vitest';
import { isMissingCashierEntrySchemaError } from './productSchema';

describe('isMissingCashierEntrySchemaError', () => {
  it('returns true for missing cashier entry columns in D1 error messages', () => {
    expect(
      isMissingCashierEntrySchemaError(new Error('D1_ERROR: no such column: p.is_cashier_entry'))
    ).toBe(true);
    expect(
      isMissingCashierEntrySchemaError('SQLITE_ERROR: no such column: cashier_initial_stock')
    ).toBe(true);
    expect(
      isMissingCashierEntrySchemaError(new Error('no such column: cashier_entered_at'))
    ).toBe(true);
  });

  it('returns true when cashier_product_notifications table is missing', () => {
    expect(
      isMissingCashierEntrySchemaError(
        new Error('D1_ERROR: no such table: cashier_product_notifications')
      )
    ).toBe(true);
  });

  it('returns false for unrelated database errors', () => {
    expect(
      isMissingCashierEntrySchemaError(new Error('UNIQUE constraint failed: products.sku'))
    ).toBe(false);
    expect(
      isMissingCashierEntrySchemaError(new Error('no such column: unrelated_column'))
    ).toBe(false);
    expect(isMissingCashierEntrySchemaError(null)).toBe(false);
  });
});
