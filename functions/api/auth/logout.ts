import {
  buildClearSessionCookie,
  getSessionTokenFromRequest,
  jsonResponse,
  verifyJwt,
} from '../../lib/auth';
import { isMissingSessionLockSchemaError } from '../../lib/sessionLock';
import type { AppPagesFunction } from '../../lib/types';

export const onRequestPost: AppPagesFunction = async ({ request, env }) => {
  const token = getSessionTokenFromRequest(request);
  if (token && env.JWT_SECRET) {
    try {
      const payload = await verifyJwt(token, env.JWT_SECRET);
      if (payload?.sub) {
        const nowIso = new Date().toISOString();
        try {
          if (payload.sid) {
            await env.DB.prepare(
              `UPDATE users
               SET active_session_id = NULL, session_device_info = NULL, last_heartbeat_at = NULL, updated_at = ?
               WHERE id = ? AND active_session_id = ?`
            )
              .bind(nowIso, payload.sub, payload.sid)
              .run();
          } else {
            await env.DB.prepare(
              `UPDATE users
               SET active_session_id = NULL, session_device_info = NULL, last_heartbeat_at = NULL, updated_at = ?
               WHERE id = ?`
            )
              .bind(nowIso, payload.sub)
              .run();
          }
        } catch (err) {
          if (!isMissingSessionLockSchemaError(err)) {
            console.warn('[Logout Session Cleanup Warning]', err);
          }
        }
      }
    } catch {
      // Tetap lanjutkan penghapusan cookie sesi
    }
  }

  return jsonResponse({ ok: true }, 200, {
    'Set-Cookie': buildClearSessionCookie(request),
  });
};
