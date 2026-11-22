import mysql from 'mysql2/promise';

export function buildDatabaseTlsOptions(environment) {
  return environment.DATABASE_TLS
    ? {
        ssl: {
          ca: Buffer.from(environment.DATABASE_SSL_CA_BASE64, 'base64').toString('utf8'),
          rejectUnauthorized: true,
          // Railway's private CA pins the server even though its certificate name differs from the proxy host.
          checkServerIdentity: () => undefined,
        },
      }
    : {};
}

export function buildDatabasePoolOptions(environment) {
  return {
    uri: environment.DATABASE_URL,
    connectionLimit: environment.DATABASE_POOL_SIZE,
    waitForConnections: true,
    queueLimit: 100,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0,
    multipleStatements: false,
    timezone: 'Z',
    charset: 'utf8mb4',
    decimalNumbers: false,
    ...buildDatabaseTlsOptions(environment),
  };
}

export function createDatabasePool(environment) {
  return mysql.createPool(buildDatabasePoolOptions(environment));
}

let sharedPool;

export function getDatabasePool(environment) {
  if (!sharedPool) {
    sharedPool = createDatabasePool(environment);
  }
  return sharedPool;
}

export async function closeDatabasePool() {
  if (sharedPool) {
    await sharedPool.end();
    sharedPool = undefined;
  }
}
