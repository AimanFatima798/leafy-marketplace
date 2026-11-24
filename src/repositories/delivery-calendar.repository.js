export function createDeliveryCalendarRepository(database) {
  return {
    async listActive() {
      const [rows] = await database.execute(
        `SELECT id, name, holiday_date, recurring_month, recurring_day
         FROM delivery_holidays
         WHERE is_active = TRUE
         ORDER BY COALESCE(holiday_date, '9999-12-31'), recurring_month, recurring_day, id`,
      );
      return rows;
    },

    async listAll() {
      const [rows] = await database.execute(
        `SELECT id, name, holiday_date, recurring_month, recurring_day, is_active,
                created_at, updated_at
         FROM delivery_holidays
         ORDER BY holiday_date IS NOT NULL, recurring_month, recurring_day, holiday_date, id`,
      );
      return rows;
    },

    async create(input) {
      const [result] = await database.execute(
        `INSERT INTO delivery_holidays
           (name, holiday_date, recurring_month, recurring_day, created_by)
         VALUES (?, ?, ?, ?, ?)`,
        [
          input.name,
          input.holidayDate ?? null,
          input.recurringMonth ?? null,
          input.recurringDay ?? null,
          input.createdBy,
        ],
      );
      return { id: result.insertId, ...input, is_active: true };
    },

    async setActive(id, isActive) {
      const [result] = await database.execute(
        'UPDATE delivery_holidays SET is_active = ? WHERE id = ?',
        [isActive, id],
      );
      return result.affectedRows > 0;
    },
  };
}
