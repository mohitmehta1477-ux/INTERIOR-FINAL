import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import { preflightImport } from './import-preflight.mjs';
import { withTransaction } from '../../deploy/hostinger/mysql/transaction.mjs';

const args = process.argv.slice(2);
const apply = args.includes('--apply-empty-staging');
const file = args.find((x) => !x.startsWith('--'));
if (!file) { console.error('Provide a private JSON export path. Dry-run is the default.'); process.exit(1); }
const schema = JSON.parse(await readFile(new URL('../../deploy/hostinger/source-schema.json', import.meta.url), 'utf8'));
let exported;
try { exported = JSON.parse(await readFile(file, 'utf8')); }
catch { console.error('Unable to read a valid private JSON export.'); process.exit(1); }
const result = preflightImport(schema, exported);
if (!result.ok) {
  console.error(`Import blocked: ${result.errors.length} validation errors.`);
  for (const error of result.errors.slice(0, 50)) console.error(error);
  process.exit(1);
}
console.log(`Validated ${result.order.length} tables and ${Object.values(result.counts).reduce((sum, n) => sum + n, 0)} rows; no row values printed.`);
if (!apply) { console.log('Dry-run complete. No connection or data changes made.'); process.exit(0); }
if (process.env.HOSTINGER_MIGRATION_ENV !== 'staging') { console.error('Import requires HOSTINGER_MIGRATION_ENV=staging and an empty reviewed database.'); process.exit(1); }
for (const key of ['HOSTINGER_MYSQL_HOST', 'HOSTINGER_MYSQL_USER', 'HOSTINGER_MYSQL_PASSWORD', 'HOSTINGER_MYSQL_DATABASE']) {
  if (!process.env[key]) { console.error(`Missing private setting: ${key}`); process.exit(1); }
}
const pool = mysql.createPool({
  host: process.env.HOSTINGER_MYSQL_HOST,
  port: Number(process.env.HOSTINGER_MYSQL_PORT ?? 3306),
  user: process.env.HOSTINGER_MYSQL_USER,
  password: process.env.HOSTINGER_MYSQL_PASSWORD,
  database: process.env.HOSTINGER_MYSQL_DATABASE,
  connectionLimit: 1, timezone: 'Z', supportBigNumbers: true, bigNumberStrings: true,
  ...(process.env.HOSTINGER_MYSQL_SSL === 'true' ? { ssl: { rejectUnauthorized: true } } : {}),
});
try {
  await withTransaction(pool, async (connection) => {
    await connection.query("SET time_zone = '+00:00'");
    await connection.query("SET SESSION sql_mode = 'STRICT_ALL_TABLES,NO_ZERO_DATE,NO_ZERO_IN_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION'");
    const [server] = await connection.query('SELECT VERSION() AS version');
    const version = String(server[0]?.version ?? '');
    const parts = version.match(/^(\d+)\.(\d+)\.(\d+)/);
    if (/mariadb/i.test(version) || !parts || Number(parts[1]) < 8 || (Number(parts[1]) === 8 && Number(parts[2]) === 0 && Number(parts[3]) < 16)) throw new Error('unsupported-engine-version');
    for (const table of result.order) {
      const [engine] = await connection.execute('SELECT engine FROM information_schema.tables WHERE table_schema = ? AND table_name = ?', [process.env.HOSTINGER_MYSQL_DATABASE, table]);
      if (String(engine[0]?.ENGINE ?? engine[0]?.engine).toLowerCase() !== 'innodb') throw new Error('transactional-engine-required');
      const [existing] = await connection.query(`SELECT COUNT(*) AS count FROM \`${table}\``);
      if (Number(existing[0]?.count) !== 0) throw new Error('target-not-empty');
      const [metadata] = await connection.execute('SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = ? AND table_name = ?', [process.env.HOSTINGER_MYSQL_DATABASE, table]);
      const expected = schema.columns.filter((c) => c.table === table);
      if (expected.some((c) => !metadata.some((m) => m.COLUMN_NAME === c.name || m.column_name === c.name))) throw new Error('schema-mismatch');
    }
    for (const table of result.order) {
      const columns = schema.columns.filter((c) => c.table === table).map((c) => c.name);
      const sql = `INSERT INTO \`${table}\` (${columns.map((c) => `\`${c}\``).join(',')}) VALUES (${columns.map(() => '?').join(',')})`;
      for (const row of result.rows[table]) await connection.execute(sql, columns.map((c) => row[c]));
    }
    for (const table of result.order) {
      const [actual] = await connection.query(`SELECT COUNT(*) AS count FROM \`${table}\``);
      if (Number(actual[0]?.count) !== result.counts[table]) throw new Error('count-mismatch');
    }
  });
  console.log('Staging import committed; all source row counts match. Login, files, services and financial reconciliation still require verification.');
} catch {
  console.error('Staging import failed and was rolled back; inspect database/schema access privately. No row values logged.');
  process.exitCode = 1;
} finally { await pool.end(); }