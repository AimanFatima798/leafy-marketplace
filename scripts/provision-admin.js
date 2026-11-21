import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getDatabasePool, closeDatabasePool } from '../src/config/database.js';
import { getEnvironment } from '../src/config/environment.js';

const adminSchema = z.object({
  ADMIN_NAME: z.string().trim().min(2).max(120),
  ADMIN_EMAIL: z.string().trim().toLowerCase().email().max(254),
  ADMIN_PASSWORD: z.string().min(12).max(128).regex(/[a-z]/).regex(/[A-Z]/).regex(/[0-9]/),
});

async function provisionAdmin() {
  const environment = getEnvironment();
  const admin = adminSchema.parse(process.env);
  const database = getDatabasePool(environment);
  const passwordHash = await bcrypt.hash(admin.ADMIN_PASSWORD, 12);

  try {
    await database.execute(
      `INSERT INTO users (name, email, password_hash, role, email_verified_at)
       VALUES (?, ?, ?, 'admin', CURRENT_TIMESTAMP(3))`,
      [admin.ADMIN_NAME, admin.ADMIN_EMAIL, passwordHash],
    );
    process.stdout.write('Admin account provisioned successfully.\n');
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') {
      throw new Error('An account with that email already exists.', { cause: error });
    }
    throw error;
  } finally {
    await closeDatabasePool();
  }
}

provisionAdmin().catch((error) => {
  process.stderr.write(`Admin provisioning failed: ${error.message}\n`);
  process.exitCode = 1;
});
