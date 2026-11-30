export function createAuthRepository(database) {
  return {
    async findUserByEmail(email, connection = database) {
      const [rows] = await connection.execute(
        `SELECT
           u.id,
           u.name,
           u.email,
           u.password_hash,
           u.role,
           u.status,
           u.email_verified_at,
           u.login_failed_attempts,
           u.login_locked_until,
           n.id AS nursery_id,
           n.approval_status AS nursery_status
         FROM users u
         LEFT JOIN nurseries n ON n.owner_user_id = u.id
         WHERE u.email = ?
         LIMIT 1`,
        [email],
      );
      return rows[0] ?? null;
    },

    async recordFailedLogin(userId) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [rows] = await connection.execute(
          `SELECT login_failed_attempts, login_locked_until,
                  CURRENT_TIMESTAMP(3) AS database_now
           FROM users
           WHERE id = ?
           LIMIT 1
           FOR UPDATE`,
          [userId],
        );
        const state = rows[0];
        if (!state) {
          await connection.rollback();
          return null;
        }

        const now = new Date(state.database_now);
        const currentLock = state.login_locked_until ? new Date(state.login_locked_until) : null;
        if (currentLock && currentLock > now) {
          await connection.commit();
          return {
            failedAttempts: Number(state.login_failed_attempts),
            remainingAttempts: 0,
            lockedUntil: currentLock,
            retryAfterSeconds: Math.max(1, Math.ceil((currentLock - now) / 1000)),
          };
        }

        const failedAttempts = (currentLock ? 0 : Number(state.login_failed_attempts)) + 1;
        const lockedUntil = failedAttempts >= 5 ? new Date(now.getTime() + 60 * 1000) : null;
        await connection.execute(
          `UPDATE users
           SET login_failed_attempts = ?, login_locked_until = ?
           WHERE id = ?`,
          [failedAttempts, lockedUntil, userId],
        );
        await connection.commit();
        return {
          failedAttempts,
          remainingAttempts: Math.max(0, 5 - failedAttempts),
          lockedUntil,
          retryAfterSeconds: lockedUntil ? 60 : 0,
        };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async resetLoginFailures(userId) {
      await database.execute(
        `UPDATE users
         SET login_failed_attempts = 0, login_locked_until = NULL
         WHERE id = ? AND (login_failed_attempts <> 0 OR login_locked_until IS NOT NULL)`,
        [userId],
      );
    },

    async findSessionIdentity(tokenHash) {
      const [rows] = await database.execute(
        `SELECT
           s.id AS session_id,
           s.expires_at,
           u.id,
           u.name,
           u.email,
           u.role,
           u.status,
           n.id AS nursery_id,
           n.approval_status AS nursery_status
         FROM sessions s
         INNER JOIN users u ON u.id = s.user_id
         LEFT JOIN nurseries n ON n.owner_user_id = u.id
         WHERE s.token_hash = ?
           AND s.revoked_at IS NULL
           AND s.expires_at > CURRENT_TIMESTAMP(3)
         LIMIT 1`,
        [tokenHash],
      );
      return rows[0] ?? null;
    },

    async createSession({ userId, tokenHash, expiresAt, ipAddress, userAgent }) {
      await database.execute(
        `INSERT INTO sessions (user_id, token_hash, expires_at, ip_address, user_agent)
         VALUES (?, ?, ?, ?, ?)`,
        [userId, tokenHash, expiresAt, ipAddress, userAgent],
      );
      await database.execute(
        `DELETE FROM sessions
         WHERE user_id = ?
           AND (expires_at <= CURRENT_TIMESTAMP(3) OR revoked_at IS NOT NULL)`,
        [userId],
      );
      await database.execute(
        `UPDATE sessions
         SET revoked_at = CURRENT_TIMESTAMP(3)
         WHERE user_id = ? AND revoked_at IS NULL
           AND id NOT IN (
             SELECT id FROM (
               SELECT id FROM sessions
               WHERE user_id = ? AND revoked_at IS NULL
               ORDER BY created_at DESC, id DESC
               LIMIT 10
             ) AS retained_sessions
           )`,
        [userId, userId],
      );
    },

    async revokeSession(tokenHash) {
      await database.execute(
        `UPDATE sessions
         SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP(3))
         WHERE token_hash = ?`,
        [tokenHash],
      );
    },

    async registerCustomer({ name, email, passwordHash }) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [result] = await connection.execute(
          `INSERT INTO users (name, email, password_hash, role)
           VALUES (?, ?, ?, 'customer')`,
          [name, email, passwordHash],
        );
        await connection.execute('INSERT INTO carts (user_id) VALUES (?)', [result.insertId]);
        await connection.commit();
        return { id: result.insertId, name, email, role: 'customer', status: 'active' };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async registerNurseryOwner({ user, nursery }) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [result] = await connection.execute(
          `INSERT INTO users (name, email, password_hash, role)
           VALUES (?, ?, ?, 'nursery_owner')`,
          [user.name, user.email, user.passwordHash],
        );
        const [nurseryResult] = await connection.execute(
          `INSERT INTO nurseries
             (owner_user_id, name, slug, description, contact_phone, service_area)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            result.insertId,
            nursery.name,
            nursery.slug,
            nursery.description,
            nursery.contactPhone,
            nursery.serviceArea,
          ],
        );
        await connection.commit();
        return {
          id: result.insertId,
          name: user.name,
          email: user.email,
          role: 'nursery_owner',
          status: 'active',
          nurseryId: nurseryResult.insertId,
          nurseryStatus: 'pending',
        };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async createPasswordResetToken({ userId, tokenHash, expiresAt }) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        await connection.execute(
          `UPDATE password_reset_tokens
           SET used_at = CURRENT_TIMESTAMP(3)
           WHERE user_id = ? AND used_at IS NULL`,
          [userId],
        );
        await connection.execute(
          `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
           VALUES (?, ?, ?)`,
          [userId, tokenHash, expiresAt],
        );
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async consumePasswordResetToken({ tokenHash, passwordHash }) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [rows] = await connection.execute(
          `SELECT id, user_id
           FROM password_reset_tokens
           WHERE token_hash = ?
             AND used_at IS NULL
             AND expires_at > CURRENT_TIMESTAMP(3)
           LIMIT 1
           FOR UPDATE`,
          [tokenHash],
        );
        const resetToken = rows[0];
        if (!resetToken) {
          await connection.rollback();
          return false;
        }

        await connection.execute(
          `UPDATE users
           SET password_hash = ?, login_failed_attempts = 0, login_locked_until = NULL
           WHERE id = ?`,
          [passwordHash, resetToken.user_id],
        );
        await connection.execute(
          'UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP(3) WHERE id = ?',
          [resetToken.id],
        );
        await connection.execute(
          `UPDATE sessions
           SET revoked_at = CURRENT_TIMESTAMP(3)
           WHERE user_id = ? AND revoked_at IS NULL`,
          [resetToken.user_id],
        );
        await connection.commit();
        return true;
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },
  };
}
