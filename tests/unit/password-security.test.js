import bcrypt from 'bcryptjs';
import { describe, expect, it } from 'vitest';

describe('password security adapter', () => {
  it('creates hashes that bcrypt can verify without retaining the raw password', async () => {
    const password = 'StrongPassword123';
    const passwordHash = await bcrypt.hash(password, 4);

    expect(passwordHash).not.toContain(password);
    await expect(bcrypt.compare(password, passwordHash)).resolves.toBe(true);
    await expect(bcrypt.compare('WrongPassword1', passwordHash)).resolves.toBe(false);
  });
});
