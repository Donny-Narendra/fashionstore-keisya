import { jsonResponse } from '../../lib/auth';
import { isMissingSessionLockSchemaError } from '../../lib/sessionLock';
import type { AppPagesFunction } from '../../lib/types';

export const onRequestPost: AppPagesFunction = async ({ env, data }) => {
  if (!data.user) {
    return jsonResponse({ error: 'Unauthorized: Sesi tidak ditemukan.' }, 401);
  }

  const nowIso = new Date().toISOString();
  const activeSessionId = data.user.active_session_id ?? null;

  try {
    if (activeSessionId) {
      await env.DB.prepare(
        `UPDATE users
         SET last_heartbeat_at = ?, updated_at = ?
         WHERE id = ? AND active_session_id = ?`
      )
        .bind(nowIso, nowIso, data.user.id, activeSessionId)
        .run();
    } else {
      await env.DB.prepare(
        `UPDATE users
         SET last_heartbeat_at = ?, updated_at = ?
         WHERE id = ?`
      )
        .bind(nowIso, nowIso, data.user.id)
        .run();
    }
  } catch (err) {
    if (!isMissingSessionLockSchemaError(err)) {
      console.warn('[Auth Heartbeat Non-Fatal Warning]', err);
    }
  }

  return jsonResponse(
    {
      ok: true,
      session_id: activeSessionId,
      last_heartbeat_at: nowIso,
    },
    200
  );
};
