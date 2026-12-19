/** Node-only foundation. Not imported by the active Cloud application. */
export async function withTransaction(pool, operation) {
  for (let attempt = 0; ; attempt += 1) {
    try { return await runOnce(pool, operation); }
    catch (error) { if (attempt < 2 && ['ER_LOCK_DEADLOCK', 'ER_CHECKREAD'].includes(error?.code)) continue; throw error; }
  }
}

async function runOnce(pool, operation) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await operation(connection);
    await connection.commit();
    return result;
  } catch (error) {
    try { await connection.rollback(); } catch { /* Preserve the original failure. */ }
    throw error;
  } finally {
    connection.release();
  }
}