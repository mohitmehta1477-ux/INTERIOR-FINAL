import mysql from 'mysql2/promise';

/** Node-only. Never import this module into the Cloud SSR or browser graphs. */
export function createHostingerPool(env = process.env) {
  const value = (name) => env[`HOSTINGER_${name}`] ?? env[name];
  const required = ['MYSQL_HOST', 'MYSQL_USER', 'MYSQL_PASSWORD', 'MYSQL_DATABASE'];
  if (required.some((name) => !value(name))) throw new Error('hostinger-database-not-configured');
  const port = Number(value('MYSQL_PORT') ?? 3306);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('invalid-database-port');
  return configureUtcSessions(mysql.createPool({
    host: value('MYSQL_HOST'), user: value('MYSQL_USER'), password: value('MYSQL_PASSWORD'),
    database: value('MYSQL_DATABASE'), port,
    connectionLimit: 10, waitForConnections: true, queueLimit: 100,
    connectTimeout: 10000, timezone: 'Z', dateStrings: true,
    supportBigNumbers: true, bigNumberStrings: true, decimalNumbers: false,
    multipleStatements: false,
    ...(value('MYSQL_SSL') === 'true' ? { ssl: { rejectUnauthorized: true } } : {}),
  }));
}

// The JS date conversion option does not set MySQL's session time zone.
// Queue this before the first query so CURRENT_TIMESTAMP and UTC_TIMESTAMP agree.
export function configureUtcSessions(pool) {
  pool.on('connection', (connection) => {
    connection.query("SET SESSION time_zone = '+00:00'", (error) => {
      if (error) { console.error('hostinger database: UTC session unavailable'); connection.destroy(); }
    });
  });
  return pool;
}