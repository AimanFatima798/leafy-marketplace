export function createAccountRepository(database) {
  return {
    async getProfile(userId) {
      const [rows] = await database.execute(
        `SELECT id, name, email, phone, address, role, status, created_at
         FROM users WHERE id = ? LIMIT 1`,
        [userId],
      );
      return rows[0] ?? null;
    },
    async updateProfile(userId, updates) {
      const columns = { name: 'name', phone: 'phone', address: 'address' };
      const entries = Object.entries(updates).filter(([key]) => columns[key]);
      const values = entries.map(([key, value]) =>
        key === 'address' ? JSON.stringify(value) : value,
      );
      const [result] = await database.execute(
        `UPDATE users SET ${entries.map(([key]) => `${columns[key]} = ?`).join(', ')} WHERE id = ?`,
        [...values, userId],
      );
      return result.affectedRows > 0;
    },
    async passwordCredentials(userId) {
      const [rows] = await database.execute(
        'SELECT id, password_hash FROM users WHERE id = ? LIMIT 1',
        [userId],
      );
      return rows[0] ?? null;
    },
    async changePassword({ userId, passwordHash, currentSessionHash }) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        await connection.execute('UPDATE users SET password_hash = ? WHERE id = ?', [
          passwordHash,
          userId,
        ]);
        await connection.execute(
          `UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP(3)
           WHERE user_id = ? AND token_hash <> ? AND revoked_at IS NULL`,
          [userId, currentSessionHash],
        );
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },
    async createContactMessage(input) {
      const [result] = await database.execute(
        `INSERT INTO contact_messages (name, email, subject, message)
         VALUES (?, ?, ?, ?)`,
        [input.name, input.email, input.subject, input.message],
      );
      return result.insertId;
    },
  };
}
