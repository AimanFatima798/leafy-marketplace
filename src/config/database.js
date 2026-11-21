import mysql from 'mysql2/promise';

export function createDatabasePool(environment) {
  return mysql.createPool({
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
  });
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
