import { describe, expect, it, vi } from 'vitest';
import { writeAuditLog } from './audit';

describe('writeAuditLog', () => {
  it('bypasses database reads and writes and returns { written: false }', async () => {
    const prepareSpy = vi.fn();
    const mockDb = {
      prepare: prepareSpy,
    } as unknown as D1Database;

    const result = await writeAuditLog(mockDb, {
      userId: 'user-1',
      userEmail: 'admin@koperasi.local',
      performerName: 'Admin',
      tableName: 'sales',
      recordId: 'sale-1',
      action: 'INSERT',
      newData: { total: 10000 },
      notes: 'Test bypass',
    });

    expect(result).toEqual({ written: false });
    expect(prepareSpy).not.toHaveBeenCalled();
  });
});
