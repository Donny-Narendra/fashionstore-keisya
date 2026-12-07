import { jsonResponse } from '../../lib/auth';
import type { AppPagesFunction } from '../../lib/types';

const handleSessionReadCheck: AppPagesFunction = async ({ data }) => {
  if (!data.user) {
    return jsonResponse({ error: 'Unauthorized: Sesi tidak ditemukan.' }, 401);
  }

  // Read-only session verification: active_session_id already validated via SELECT
  // inside _middleware.ts without issuing any D1 row writes on polling.
  return jsonResponse(
    {
      ok: true,
      session_id: data.user.active_session_id ?? null,
    },
    200
  );
};

export const onRequestPost = handleSessionReadCheck;
export const onRequestGet = handleSessionReadCheck;
