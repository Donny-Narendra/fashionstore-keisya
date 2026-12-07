export const SESSION_HEARTBEAT_TTL_MS = 5 * 60 * 1000;

export const SESSION_CONFLICT_MESSAGE =
  'Username ini sedang digunakan di perangkat lain. Logout dari perangkat sebelumnya terlebih dahulu.';

export const SESSION_REVOKED_MESSAGE =
  'Sesi Anda telah berakhir atau digunakan di perangkat lain. Silakan login kembali.';

/**
 * Returns true when `lastHeartbeatAt` parses to a valid timestamp and is younger than 5 minutes.
 */
export function isSessionHeartbeatFresh(
  lastHeartbeatAt: string | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!lastHeartbeatAt || typeof lastHeartbeatAt !== 'string') {
    return false;
  }
  const parsed = Date.parse(lastHeartbeatAt);
  if (Number.isNaN(parsed)) {
    return false;
  }
  const ageMs = nowMs - parsed;
  return ageMs >= 0 && ageMs < SESSION_HEARTBEAT_TTL_MS;
}

/**
 * Detects D1/SQLite errors when migration 0009 columns are not yet present.
 */
export function isMissingSessionLockSchemaError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '');
  return /no such column.*(active_session_id|session_device_info|last_heartbeat_at)/i.test(
    message
  );
}
