import {
  buildClearSessionCookie,
  getSessionTokenFromRequest,
  jsonResponse,
  loadUserRestrictions,
  verifyJwt,
} from '../lib/auth';
import {
  isMissingSessionLockSchemaError,
  SESSION_REVOKED_MESSAGE,
} from '../lib/sessionLock';
import type { AppPagesFunction, UserRole } from '../lib/types';

const PUBLIC_API_PATHS = new Set<string>([
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/setup',
]);

function normalizePath(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

export const onRequest: AppPagesFunction = async (context) => {
  const { request, env } = context;

  try {
    if (request.method === 'OPTIONS') {
      const origin = request.headers.get('Origin');
      const headers = new Headers({
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      });
      if (origin) {
        headers.set('Access-Control-Allow-Origin', origin);
        headers.set('Access-Control-Allow-Credentials', 'true');
        headers.set('Vary', 'Origin');
      }
      return new Response(null, { status: 204, headers });
    }

    const pathname = normalizePath(new URL(request.url).pathname);
    if (
      PUBLIC_API_PATHS.has(pathname) ||
      (pathname === '/api/settings' && request.method === 'GET')
    ) {
      return await context.next();
    }

    if (!env.JWT_SECRET) {
      return jsonResponse(
        { error: 'Konfigurasi server belum lengkap (JWT_SECRET belum disetel).' },
        500
      );
    }

    const token = getSessionTokenFromRequest(request);
    if (!token) {
      return jsonResponse({ error: 'Unauthorized: Sesi tidak ditemukan.' }, 401);
    }

    const payload = await verifyJwt(token, env.JWT_SECRET);
    if (!payload) {
      return jsonResponse({ error: 'Unauthorized: Token sesi tidak valid atau kedaluwarsa.' }, 401);
    }

    interface MiddlewareUserRow {
      id: string;
      email: string;
      full_name: string;
      role: UserRole;
      is_active: number;
      can_access_pos: number;
      can_access_opname: number;
      opname_only_login: number;
      active_session_id?: string | null;
      last_heartbeat_at?: string | null;
    }

    let hasSessionLockColumns = true;
    let userRow: MiddlewareUserRow | null = null;
    try {
      userRow = await env.DB.prepare(
        `SELECT id, email, full_name, role, is_active, can_access_pos, can_access_opname, opname_only_login,
                active_session_id, last_heartbeat_at
         FROM users
         WHERE id = ? AND is_active = 1
         LIMIT 1`
      )
        .bind(payload.sub)
        .first<MiddlewareUserRow>();
    } catch (err) {
      if (!isMissingSessionLockSchemaError(err)) {
        throw err;
      }
      hasSessionLockColumns = false;
      userRow = await env.DB.prepare(
        `SELECT id, email, full_name, role, is_active, can_access_pos, can_access_opname, opname_only_login
         FROM users
         WHERE id = ? AND is_active = 1
         LIMIT 1`
      )
        .bind(payload.sub)
        .first<MiddlewareUserRow>();
    }

    if (!userRow) {
      return jsonResponse({ error: 'Unauthorized: Akun tidak ditemukan atau nonaktif.' }, 401);
    }

    if (
      hasSessionLockColumns &&
      payload.sid &&
      userRow.active_session_id !== payload.sid
    ) {
      return jsonResponse(
        { error: SESSION_REVOKED_MESSAGE, code: 'SESSION_MISMATCH' },
        401,
        {
          'Set-Cookie': buildClearSessionCookie(request),
        }
      );
    }

    const restrictions = await loadUserRestrictions(env.DB, userRow.id);

    context.data.user = {
      id: userRow.id,
      email: userRow.email,
      full_name: userRow.full_name,
      role: userRow.role,
      is_active: userRow.is_active === 1,
      can_access_pos: userRow.can_access_pos === 1,
      can_access_opname: userRow.can_access_opname === 1,
      opname_only: userRow.opname_only_login === 1,
      restrictions,
      active_session_id: hasSessionLockColumns ? (userRow.active_session_id ?? null) : null,
    };

    return await context.next();
  } catch (err) {
    const pathname = normalizePath(new URL(request.url).pathname);
    const detail = err instanceof Error ? err.message : String(err ?? '');
    console.error(`[API Middleware Error] ${request.method} ${pathname}:`, err);
    return jsonResponse(
      {
        error: detail
          ? `Terjadi kesalahan internal pada server: ${detail}`
          : 'Terjadi kesalahan internal pada server.',
        detail: detail || undefined,
      },
      500
    );
  }
};
