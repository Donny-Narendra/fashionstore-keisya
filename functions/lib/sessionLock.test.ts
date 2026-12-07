import { describe, expect, it } from 'vitest';
import {
  isMissingSessionLockSchemaError,
  isSessionHeartbeatFresh,
  SESSION_HEARTBEAT_TTL_MS,
} from './sessionLock';

describe('sessionLock helpers', () => {
  it('returns true when login/session timestamp is within TTL (< 12 hours)', () => {
    const now = Date.parse('2026-12-07T14:00:00.000Z');
    const twoHoursAgo = new Date(now - 2 * 60 * 60 * 1000).toISOString();
    expect(isSessionHeartbeatFresh(twoHoursAgo, now)).toBe(true);
  });

  it('returns false when login/session timestamp is expired (>= 12 hours) or missing/invalid', () => {
    const now = Date.parse('2026-12-07T14:00:00.000Z');
    const twelveHoursAgo = new Date(now - SESSION_HEARTBEAT_TTL_MS).toISOString();
    const fifteenHoursAgo = new Date(now - 15 * 60 * 60 * 1000).toISOString();

    expect(isSessionHeartbeatFresh(twelveHoursAgo, now)).toBe(false);
    expect(isSessionHeartbeatFresh(fifteenHoursAgo, now)).toBe(false);
    expect(isSessionHeartbeatFresh(null, now)).toBe(false);
    expect(isSessionHeartbeatFresh(undefined, now)).toBe(false);
    expect(isSessionHeartbeatFresh('invalid-date', now)).toBe(false);
  });

  it('detects missing session lock columns in D1 error messages', () => {
    expect(
      isMissingSessionLockSchemaError(new Error('D1_ERROR: no such column: active_session_id'))
    ).toBe(true);
    expect(
      isMissingSessionLockSchemaError('no such column: last_heartbeat_at')
    ).toBe(true);
    expect(
      isMissingSessionLockSchemaError(new Error('no such column: other_col'))
    ).toBe(false);
  });
});
