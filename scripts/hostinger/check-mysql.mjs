import mysql from 'mysql2/promise';

const required = ['HOSTINGER_MYSQL_HOST', 'HOSTINGER_MYSQL_USER', 'HOSTINGER_MYSQL_PASSWORD', 'HOSTINGER_MYSQL_DATABASE'];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  console.error(`MySQL check blocked: configure ${missing.join(', ')} in private environment settings.`);
  process.exit(1);
}
let connection;
try {
  const ssl = process.env.HOSTINGER_MYSQL_SSL === 'true';
  connection = await mysql.createConnection({
    host: process.env.HOSTINGER_MYSQL_HOST,
    port: Number(process.env.HOSTINGER_MYSQL_PORT ?? 3306),
    user: process.env.HOSTINGER_MYSQL_USER,
    password: process.env.HOSTINGER_MYSQL_PASSWORD,
    database: process.env.HOSTINGER_MYSQL_DATABASE,
    connectTimeout: 10000,
    ...(ssl ? { ssl: { rejectUnauthorized: true } } : {}),
  });
  const [rows] = await connection.query('SELECT VERSION() AS version');
  const version = rows[0]?.version ?? '';
  if (/mariadb/i.test(version)) throw new Error('unsupported-engine');
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match || Number(match[1]) < 8 || (Number(match[1]) === 8 && Number(match[2]) === 0 && Number(match[3]) < 16)) throw new Error('unsupported-version');
  const [tables] = await connection.execute('SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema = ? AND table_type = ?', [process.env.HOSTINGER_MYSQL_DATABASE, 'BASE TABLE']);
  console.log(`MySQL connection verified. Existing application tables: ${Number(tables[0]?.count ?? 0)}.`);
  console.log('This check did not create tables, import records or change the active CRM.');
} catch (error) {
  // Provider errors can include connection details; report only a safe classification.
  const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
  const reason = error instanceof Error ? error.message : '';
  const safeReasons = {
    ER_ACCESS_DENIED_ERROR: 'Database access was refused. Check the private username/password and grants.',
    ENOTFOUND: 'Database host could not be resolved.',
    ECONNREFUSED: 'Database connection was refused. Check host, port and network access.',
    ETIMEDOUT: 'Database connection timed out. Check network access.',
  };
  console.error(reason === 'unsupported-engine' || reason === 'unsupported-version'
    ? 'The structural baseline requires MySQL 8.0.16+; this engine/version needs a separate compatibility review.'
    : safeReasons[code] ?? 'MySQL verification failed. Check private connection settings and TLS/network requirements.');
  process.exitCode = 1;
} finally {
  await connection?.end();
}