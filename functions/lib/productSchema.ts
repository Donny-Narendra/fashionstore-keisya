/**
 * Detects SQLite/D1 schema errors caused by migration 0008 (cashier entry columns or
 * notification table) not yet being applied on a target database instance.
 */
export function isMissingCashierEntrySchemaError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '');
  return (
    /no such column.*(is_cashier_entry|cashier_initial_stock|cashier_entry_note|cashier_entered_by|cashier_entered_at)/i.test(
      message
    ) || /no such table.*cashier_product_notifications/i.test(message)
  );
}
