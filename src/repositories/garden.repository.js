import { nextReminderDate } from '../lib/reminders.js';

export function createGardenRepository(database) {
  return {
    async listEligiblePurchases(userId) {
      const [rows] = await database.execute(
        `SELECT oi.id AS source_order_item_id, oi.plant_id,
                oi.product_name_snapshot AS plant_name, oi.quantity,
                oi.updated_at AS delivered_at,
                (
                  SELECT pi.image_url
                  FROM plant_images pi
                  WHERE pi.plant_id = oi.plant_id
                  ORDER BY pi.sort_order, pi.id
                  LIMIT 1
                ) AS image_url
         FROM order_items oi
         INNER JOIN orders o ON o.id = oi.order_id
         LEFT JOIN garden_plants gp
           ON gp.user_id = o.user_id AND gp.source_order_item_id = oi.id
         WHERE o.user_id = ? AND oi.status = 'delivered' AND gp.id IS NULL
         ORDER BY oi.updated_at DESC, oi.id DESC`,
        [userId],
      );
      return rows;
    },

    async listGarden(userId) {
      const [rows] = await database.execute(
        `SELECT gp.id, gp.plant_id, gp.source_order_item_id, gp.nickname, gp.acquired_at,
                gp.notes, gp.image_url, gp.created_at, p.name AS plant_name, p.slug AS plant_slug,
                COUNT(cr.id) AS reminder_count,
                MIN(CASE WHEN cr.is_active = TRUE THEN cr.next_due_at END) AS next_reminder_at
         FROM garden_plants gp
         LEFT JOIN plants p ON p.id = gp.plant_id
         LEFT JOIN care_reminders cr ON cr.garden_plant_id = gp.id
         WHERE gp.user_id = ?
         GROUP BY gp.id
         ORDER BY gp.created_at DESC`,
        [userId],
      );
      return rows;
    },

    async createGardenPlant(userId, input) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        let plantId = input.plantId ?? null;
        let nickname = input.nickname;
        if (input.sourceOrderItemId) {
          const [rows] = await connection.execute(
            `SELECT oi.plant_id, oi.product_name_snapshot
             FROM order_items oi
             INNER JOIN orders o ON o.id = oi.order_id
             WHERE oi.id = ? AND o.user_id = ? AND oi.status = 'delivered'
             LIMIT 1`,
            [input.sourceOrderItemId, userId],
          );
          if (!rows[0]) {
            await connection.rollback();
            return { error: 'ineligible_purchase' };
          }
          plantId = rows[0].plant_id;
          nickname ||= rows[0].product_name_snapshot;
        } else if (plantId) {
          const [rows] = await connection.execute('SELECT name FROM plants WHERE id = ? LIMIT 1', [
            plantId,
          ]);
          if (!rows[0]) {
            await connection.rollback();
            return { error: 'plant_not_found' };
          }
          nickname ||= rows[0].name;
        }
        const [result] = await connection.execute(
          `INSERT INTO garden_plants
             (user_id, plant_id, source_order_item_id, nickname, acquired_at, notes, image_url)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            userId,
            plantId,
            input.sourceOrderItemId ?? null,
            nickname,
            input.acquiredAt ?? null,
            input.notes ?? null,
            input.imageUrl ?? null,
          ],
        );
        await connection.commit();
        return { id: result.insertId, nickname, plantId };
      } catch (error) {
        await connection.rollback();
        if (error?.code === 'ER_DUP_ENTRY') return { error: 'duplicate_purchase' };
        throw error;
      } finally {
        connection.release();
      }
    },

    async updateGardenPlant(userId, gardenPlantId, updates) {
      const columns = {
        nickname: 'nickname',
        acquiredAt: 'acquired_at',
        notes: 'notes',
        imageUrl: 'image_url',
      };
      const entries = Object.entries(updates).filter(([key]) => columns[key]);
      const [result] = await database.execute(
        `UPDATE garden_plants
         SET ${entries.map(([key]) => `${columns[key]} = ?`).join(', ')}
         WHERE id = ? AND user_id = ?`,
        [...entries.map(([, value]) => value), gardenPlantId, userId],
      );
      return result.affectedRows > 0;
    },

    async deleteGardenPlant(userId, gardenPlantId) {
      const [result] = await database.execute(
        'DELETE FROM garden_plants WHERE id = ? AND user_id = ?',
        [gardenPlantId, userId],
      );
      return result.affectedRows > 0;
    },

    async listReminders(userId, { includeInactive }) {
      await database.execute(
        `UPDATE care_reminders cr
         INNER JOIN garden_plants gp ON gp.id = cr.garden_plant_id
         SET cr.next_due_at = DATE_SUB(cr.next_due_at, INTERVAL (cr.interval_days - 1) DAY),
             cr.interval_days = cr.interval_days - 1
         WHERE gp.user_id = ?
           AND cr.is_active = TRUE
           AND cr.last_completed_at IS NOT NULL
           AND cr.interval_days > 1
           AND cr.next_due_at > DATE_ADD(cr.last_completed_at, INTERVAL 1 DAY)`,
        [userId],
      );
      const [rows] = await database.execute(
        `SELECT cr.id, cr.garden_plant_id, cr.type, cr.title,
                cr.interval_days AS remaining_days,
                cr.next_due_at, cr.is_active, cr.last_completed_at, gp.nickname
         FROM care_reminders cr
         INNER JOIN garden_plants gp ON gp.id = cr.garden_plant_id
         WHERE gp.user_id = ? ${includeInactive ? '' : 'AND cr.is_active = TRUE'}
         ORDER BY cr.next_due_at, cr.id`,
        [userId],
      );
      return rows;
    },

    async createReminder(userId, input) {
      const [gardenRows] = await database.execute(
        'SELECT id FROM garden_plants WHERE id = ? AND user_id = ? LIMIT 1',
        [input.gardenPlantId, userId],
      );
      if (!gardenRows[0]) return null;
      const [result] = await database.execute(
        `INSERT INTO care_reminders
           (garden_plant_id, type, title, interval_days, next_due_at)
         VALUES (?, ?, ?, ?, ?)`,
        [input.gardenPlantId, input.type, input.title, input.durationDays, input.nextDueAt],
      );
      return { id: result.insertId, ...input, isActive: true };
    },

    async updateReminder(userId, reminderId, updates) {
      const columns = {
        type: 'type',
        title: 'title',
        durationDays: 'interval_days',
        nextDueAt: 'next_due_at',
        isActive: 'is_active',
      };
      const entries = Object.entries(updates).filter(([key]) => columns[key]);
      const [result] = await database.execute(
        `UPDATE care_reminders cr
         INNER JOIN garden_plants gp ON gp.id = cr.garden_plant_id
         SET ${entries.map(([key]) => `cr.${columns[key]} = ?`).join(', ')}
         WHERE cr.id = ? AND gp.user_id = ?`,
        [...entries.map(([, value]) => value), reminderId, userId],
      );
      return result.affectedRows > 0;
    },

    async deleteReminder(userId, reminderId) {
      const [result] = await database.execute(
        `DELETE cr FROM care_reminders cr
         INNER JOIN garden_plants gp ON gp.id = cr.garden_plant_id
         WHERE cr.id = ? AND gp.user_id = ?`,
        [reminderId, userId],
      );
      return result.affectedRows > 0;
    },

    async completeReminder({ userId, reminderId, expectedDueAt, completedAt }) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [rows] = await connection.execute(
          `SELECT cr.id, cr.next_due_at, cr.is_active,
                  cr.interval_days AS remaining_days
           FROM care_reminders cr
           INNER JOIN garden_plants gp ON gp.id = cr.garden_plant_id
           WHERE cr.id = ? AND gp.user_id = ?
           LIMIT 1
           FOR UPDATE`,
          [reminderId, userId],
        );
        const reminder = rows[0];
        if (!reminder) {
          await connection.rollback();
          return { error: 'not_found' };
        }
        if (!reminder.is_active) {
          await connection.rollback();
          return { error: 'paused' };
        }
        if (new Date(reminder.next_due_at).getTime() !== new Date(expectedDueAt).getTime()) {
          await connection.rollback();
          return { error: 'stale', nextDueAt: reminder.next_due_at };
        }
        const remainingDays = Number(reminder.remaining_days);
        if (remainingDays <= 1) {
          await connection.execute(
            `UPDATE care_reminders
             SET last_completed_at = ?, is_active = FALSE
             WHERE id = ?`,
            [completedAt, reminderId],
          );
          await connection.commit();
          return {
            id: reminderId,
            lastCompletedAt: completedAt,
            nextDueAt: null,
            remainingDays: 0,
            isActive: false,
          };
        }

        const nextDueAt = nextReminderDate(reminder.next_due_at, 1, completedAt);
        await connection.execute(
          `UPDATE care_reminders
           SET last_completed_at = ?, next_due_at = ?, interval_days = interval_days - 1
           WHERE id = ?`,
          [completedAt, nextDueAt, reminderId],
        );
        await connection.commit();
        return {
          id: reminderId,
          lastCompletedAt: completedAt,
          nextDueAt,
          remainingDays: remainingDays - 1,
          isActive: true,
        };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },
  };
}
