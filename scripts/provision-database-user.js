import 'dotenv/config';
import mysql from 'mysql2/promise';
import { z } from 'zod';

const configurationSchema = z.object({
  DATABASE_ADMIN_URL: z.string().url().startsWith('mysql://'),
  DATABASE_APP_PASSWORD: z.string().min(32).max(256),
  DATABASE_SSL_CA_BASE64: z.string().min(1),
});

const applicationUser = 'leafy_app';

async function provisionDatabaseUser() {
  const configuration = configurationSchema.parse(process.env);
  const adminUrl = new URL(configuration.DATABASE_ADMIN_URL);
  const databaseName = decodeURIComponent(adminUrl.pathname.slice(1));
  if (!/^[a-zA-Z0-9_]+$/.test(databaseName)) {
    throw new Error('DATABASE_ADMIN_URL must select a database with a safe identifier');
  }

  const certificateAuthority = Buffer.from(configuration.DATABASE_SSL_CA_BASE64, 'base64').toString(
    'utf8',
  );
  if (!certificateAuthority.includes('-----BEGIN CERTIFICATE-----')) {
    throw new Error('DATABASE_SSL_CA_BASE64 must contain a base64-encoded PEM certificate');
  }

  const tlsOptions = {
    ca: certificateAuthority,
    rejectUnauthorized: true,
    checkServerIdentity: () => undefined,
  };
  const database = await mysql.createConnection({
    uri: configuration.DATABASE_ADMIN_URL,
    multipleStatements: false,
    ssl: tlsOptions,
  });

  try {
    const [tlsRows] = await database.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
    if (!tlsRows[0]?.Value) {
      throw new Error('The administrative database connection is not encrypted');
    }

    const escapedPassword = database.escape(configuration.DATABASE_APP_PASSWORD);
    await database.query(
      `CREATE USER IF NOT EXISTS '${applicationUser}'@'%' IDENTIFIED BY ${escapedPassword} REQUIRE SSL`,
    );
    await database.query(
      `ALTER USER '${applicationUser}'@'%' IDENTIFIED BY ${escapedPassword} REQUIRE SSL`,
    );
    await database.query(`REVOKE ALL PRIVILEGES, GRANT OPTION FROM '${applicationUser}'@'%'`);
    await database.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ${database.escapeId(databaseName)}.* TO '${applicationUser}'@'%'`,
    );

    const [userRows] = await database.execute(
      'SELECT ssl_type FROM mysql.user WHERE user = ? AND host = ?',
      [applicationUser, '%'],
    );
    if (userRows[0]?.ssl_type !== 'ANY') {
      throw new Error('The application database user is not configured to require TLS');
    }

    const [grantRows] = await database.query(`SHOW GRANTS FOR '${applicationUser}'@'%'`);
    const grants = grantRows.map((row) => Object.values(row)[0]).join('\n');
    if (!grants.includes('SELECT, INSERT, UPDATE, DELETE') || grants.includes('GRANT OPTION')) {
      throw new Error(
        'The application database user does not have the expected limited privileges',
      );
    }

    const applicationUrl = new URL(configuration.DATABASE_ADMIN_URL);
    applicationUrl.username = applicationUser;
    applicationUrl.password = configuration.DATABASE_APP_PASSWORD;
    const applicationDatabase = await mysql.createConnection({
      uri: applicationUrl.toString(),
      multipleStatements: false,
      ssl: tlsOptions,
    });

    try {
      const [applicationTlsRows] = await applicationDatabase.query(
        "SHOW SESSION STATUS LIKE 'Ssl_cipher'",
      );
      const [applicationIdentityRows] = await applicationDatabase.query(
        'SELECT CURRENT_USER() AS database_user, COUNT(*) AS user_count FROM users',
      );
      if (
        !applicationTlsRows[0]?.Value ||
        applicationIdentityRows[0]?.database_user !== `${applicationUser}@%`
      ) {
        throw new Error('The restricted application database connection could not be verified');
      }
    } finally {
      await applicationDatabase.end();
    }

    process.stdout.write(
      'Production database user configured and verified with encrypted, limited CRUD access.\n',
    );
  } finally {
    await database.end();
  }
}

provisionDatabaseUser().catch((error) => {
  process.stderr.write(`Database user provisioning failed: ${error.message}\n`);
  process.exitCode = 1;
});
