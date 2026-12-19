import { describe, expect, it, vi } from 'vitest';
import { withTransaction } from '../../deploy/hostinger/mysql/transaction.mjs';

const setup = () => {
  const connection = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
  return { connection, pool: { getConnection: vi.fn().mockResolvedValue(connection) } };
};

describe('MySQL transactional foundation', () => {
  it('commits the complete operation before returning its child project ID', async () => {
    const { pool, connection } = setup();
    const result = await withTransaction(pool, async () => ({ projectId: 'execution-child' }));
    expect(result.projectId).toBe('execution-child');
    expect(connection.commit).toHaveBeenCalledOnce();
    expect(connection.rollback).not.toHaveBeenCalled();
    expect(connection.release).toHaveBeenCalledOnce();
  });
  it('rolls back initialization failure instead of committing a partial payment/project', async () => {
    const { pool, connection } = setup();
    const failure = new Error('stage-initialization-failed');
    await expect(withTransaction(pool, async () => { throw failure; })).rejects.toBe(failure);
    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.commit).not.toHaveBeenCalled();
    expect(connection.release).toHaveBeenCalledOnce();
  });
});