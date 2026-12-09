import { jsonResponse } from './auth';
import type { Env, PagesData } from './types';

export interface AdminGuardContext {
  data: PagesData;
}

export interface WriteAuditLogParams {
  userId?: string | null;
  userEmail?: string | null;
  performerName?: string | null;
  tableName: string;
  recordId?: string | null;
  entityName?: string | null;
  entityId?: string | null;
  action: string;
  oldData?: unknown;
  newData?: unknown;
  notes?: string | null;
}

export interface WriteAuditLogResult {
  written: boolean;
  id?: string;
}

/**
 * Guard helper ensuring the authenticated user has the 'admin' role.
 * Returns a 403 Forbidden Response if the user is not an admin, or null if authorized.
 */
export function requireAdmin(context: AdminGuardContext): Response | null {
  if (!context.data.user || context.data.user.role !== 'admin') {
    return jsonResponse(
      { error: 'Forbidden: Hanya admin yang diizinkan mengakses sumber daya ini.' },
      403
    );
  }
  return null;
}

/**
 * Global kill-switch for audit log writes across the application.
 * Set to `false` to bypass all `audit_logs` reads/writes at runtime.
 */
export const AUDIT_LOG_ENABLED = false;

function serializeAuditPayload(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value === 'string') {
    return value;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * Writes an entry into `audit_logs` only if `AUDIT_LOG_ENABLED` is true and
 * `cooperative_settings.audit_logging_enabled` is 1.
 * When `AUDIT_LOG_ENABLED` is false, all DB queries and writes are bypassed.
 */
export async function writeAuditLog(
  db: D1Database,
  params: WriteAuditLogParams
): Promise<WriteAuditLogResult> {
  if (!AUDIT_LOG_ENABLED) {
    return { written: false };
  }

  const settingRow = await db
    .prepare('SELECT audit_logging_enabled FROM cooperative_settings LIMIT 1')
    .first<{ audit_logging_enabled: number }>();

  if (settingRow && Number(settingRow.audit_logging_enabled) === 0) {
    return { written: false };
  }

  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const recordId = params.recordId ?? null;
  const entityName = params.entityName ?? params.tableName;
  const entityId = params.entityId ?? recordId;

  await db
    .prepare(
      `INSERT INTO audit_logs (
         id,
         user_id,
         user_email,
         table_name,
         record_id,
         entity_name,
         entity_id,
         action,
         old_data,
         new_data,
         performer_name,
         notes,
         created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      params.userId ?? null,
      params.userEmail ?? null,
      params.tableName,
      recordId,
      entityName,
      entityId,
      params.action,
      serializeAuditPayload(params.oldData),
      serializeAuditPayload(params.newData),
      params.performerName ?? null,
      params.notes ?? null,
      createdAt
    )
    .run();

  return { written: true, id };
}

export type AuditEnv = Env;
