import {
  buildSessionCookie,
  jsonResponse,
  loadUserRestrictions,
  signJwt,
  verifyPassword,
} from '../../lib/auth';
import {
  isMissingSessionLockSchemaError,
  isSessionHeartbeatFresh,
  SESSION_CONFLICT_MESSAGE,
} from '../../lib/sessionLock';
import type { AppPagesFunction, AuthUser, UserRole } from '../../lib/types';

interface LoginBody {
  email?: unknown;
  password?: unknown;
  device_info?: unknown;
}

interface LoginUserRow {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  role: UserRole;
  is_active: number;
  can_access_pos: number;
  can_access_opname: number;
  opname_only_login: number;
  active_session_id?: string | null;
  session_device_info?: string | null;
  last_heartbeat_at?: string | null;
}

export const onRequestPost: AppPagesFunction = async ({ request, env }) => {
  if (!env.JWT_SECRET) {
    return jsonResponse(
      { error: 'Konfigurasi server belum lengkap (JWT_SECRET belum disetel).' },
      500
    );
  }

  let body: LoginBody;
  try {
    body = (await request.json()) as LoginBody;
  } catch {
    return jsonResponse({ error: 'Format body JSON tidak valid.' }, 400);
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!email || !password) {
    return jsonResponse({ error: 'Email dan password wajib diisi.' }, 400);
  }

  let hasSessionLockColumns = true;
  let userRow: LoginUserRow | null = null;
  try {
    userRow = await env.DB.prepare(
      `SELECT id, email, password_hash, full_name, role, is_active,
              can_access_pos, can_access_opname, opname_only_login,
              active_session_id, session_device_info, last_heartbeat_at
       FROM users
       WHERE LOWER(email) = ?
       LIMIT 1`
    )
      .bind(email)
      .first<LoginUserRow>();
  } catch (err) {
    if (!isMissingSessionLockSchemaError(err)) {
      throw err;
    }
    hasSessionLockColumns = false;
    userRow = await env.DB.prepare(
      `SELECT id, email, password_hash, full_name, role, is_active,
              can_access_pos, can_access_opname, opname_only_login
       FROM users
       WHERE LOWER(email) = ?
       LIMIT 1`
    )
      .bind(email)
      .first<LoginUserRow>();
  }

  if (!userRow || userRow.is_active !== 1) {
    return jsonResponse({ error: 'Email atau password salah, atau akun tidak aktif.' }, 401);
  }

  const validPassword = await verifyPassword(password, userRow.password_hash);
  if (!validPassword) {
    return jsonResponse({ error: 'Email atau password salah, atau akun tidak aktif.' }, 401);
  }

  if (
    hasSessionLockColumns &&
    userRow.active_session_id &&
    isSessionHeartbeatFresh(userRow.last_heartbeat_at)
  ) {
    return jsonResponse(
      {
        error: SESSION_CONFLICT_MESSAGE,
        code: 'SESSION_ACTIVE_ELSEWHERE',
      },
      409
    );
  }

  const nowIso = new Date().toISOString();
  const sessionId = crypto.randomUUID();
  const rawDeviceInfo =
    typeof body.device_info === 'string' && body.device_info.trim()
      ? body.device_info.trim()
      : request.headers.get('User-Agent') || 'Unknown Device';
  const deviceInfo = rawDeviceInfo.slice(0, 200);

  if (hasSessionLockColumns) {
    await env.DB.prepare(
      `UPDATE users
       SET active_session_id = ?, session_device_info = ?, last_heartbeat_at = ?,
           last_login_at = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(sessionId, deviceInfo, nowIso, nowIso, nowIso, userRow.id)
      .run();
  } else {
    await env.DB.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?')
      .bind(nowIso, nowIso, userRow.id)
      .run();
  }

  const restrictions = await loadUserRestrictions(env.DB, userRow.id);

  const user: AuthUser = {
    id: userRow.id,
    email: userRow.email,
    full_name: userRow.full_name,
    role: userRow.role,
    is_active: userRow.is_active === 1,
    can_access_pos: userRow.can_access_pos === 1,
    can_access_opname: userRow.can_access_opname === 1,
    opname_only: userRow.opname_only_login === 1,
    restrictions,
    active_session_id: hasSessionLockColumns ? sessionId : null,
  };

  const token = await signJwt(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      ...(hasSessionLockColumns ? { sid: sessionId } : {}),
    },
    env.JWT_SECRET
  );

  return jsonResponse({ user, session_id: hasSessionLockColumns ? sessionId : null }, 200, {
    'Set-Cookie': buildSessionCookie(token, request),
  });
};
