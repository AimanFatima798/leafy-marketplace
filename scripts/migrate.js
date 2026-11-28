import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { buildDatabaseTlsOptions } from '../src/config/database.js';
import { getEnvironment } from '../src/config/environment.js';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const migrationsDirectory = path.resolve(scriptDirectory, '../database/migrations');

async function migrate() {
  const environment = getEnvironment();
  const database = await mysql.createConnection({
    uri: process.env.DATABASE_ADMIN_URL || environment.DATABASE_URL,
    multipleStatements: true,
    timezone: 'Z',
    charset: 'utf8mb4',
    ...buildDatabaseTlsOptions(environment),
  });

  try {
    await database.execute(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        name VARCHAR(255) NOT NULL,
        checksum CHAR(64) NOT NULL,
        applied_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (id),
        UNIQUE KEY uq_schema_migrations_name (name)
      ) ENGINE=InnoDB
    `);

    const migrationNames = (await fs.readdir(migrationsDirectory))
      .filter((name) => /^\d+_.+\.sql$/.test(name))
      .sort();
    const [appliedRows] = await database.execute('SELECT name, checksum FROM schema_migrations');
    const applied = new Map(appliedRows.map((row) => [row.name, row.checksum]));

    for (const name of migrationNames) {
      const sql = await fs.readFile(path.join(migrationsDirectory, name), 'utf8');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');
      if (applied.has(name)) {
        if (applied.get(name) !== checksum) {
          throw new Error(`Applied migration ${name} has been modified`);
        }
        continue;
      }

      await database.query(sql);
      await database.execute('INSERT INTO schema_migrations (name, checksum) VALUES (?, ?)', [
        name,
        checksum,
      ]);
      process.stdout.write(`Applied ${name}\n`);
    }
  } finally {
    await database.end();
  }
}

migrate().catch((error) => {
  process.stderr.write(`Migration failed: ${error.message}\n`);
  process.exitCode = 1;
});
