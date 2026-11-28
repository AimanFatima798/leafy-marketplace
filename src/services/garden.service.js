import { ApplicationError } from '../lib/application-error.js';
import { nextLocalReminderOccurrence, reminderScheduleInput } from '../lib/reminder-schedule.js';

function serialize(value) {
  const result = { ...value };
  for (const key of ['id', 'plant_id', 'source_order_item_id', 'garden_plant_id']) {
    if (result[key] !== undefined && result[key] !== null) result[key] = String(result[key]);
  }
  if (result.reminder_count !== undefined) result.reminder_count = Number(result.reminder_count);
  if (result.remaining_days !== undefined) result.remaining_days = Number(result.remaining_days);
  if (result.duration_days !== undefined) result.duration_days = Number(result.duration_days);
  if (result.is_active !== undefined) result.is_active = Boolean(result.is_active);
  return result;
}

function notFound(entity) {
  return new ApplicationError({
    code: `${entity.toUpperCase()}_NOT_FOUND`,
    message: `${entity === 'garden_plant' ? 'Garden plant' : 'Reminder'} not found.`,
    status: 404,
  });
}

export function createGardenService(repository, clock = () => new Date()) {
  return {
    async eligiblePurchases(userId) {
      return (await repository.listEligiblePurchases(userId)).map(serialize);
    },
    async garden(userId) {
      return (await repository.listGarden(userId)).map(serialize);
    },
    async addGardenPlant(userId, input) {
      const result = await repository.createGardenPlant(userId, input);
      if (result.error === 'ineligible_purchase') {
        throw new ApplicationError({
          code: 'INELIGIBLE_GARDEN_PURCHASE',
          message: 'Only delivered items from your own orders can be added from a purchase.',
          status: 403,
        });
      }
      if (result.error === 'duplicate_purchase') {
        throw new ApplicationError({
          code: 'GARDEN_PLANT_EXISTS',
          message: 'This purchased item is already in your garden.',
          status: 409,
        });
      }
      if (result.error === 'plant_not_found') throw notFound('garden_plant');
      return serialize(result);
    },
    async updateGardenPlant(userId, id, updates) {
      if (!(await repository.updateGardenPlant(userId, id, updates)))
        throw notFound('garden_plant');
      return { id: String(id), ...updates };
    },
    async deleteGardenPlant(userId, id) {
      if (!(await repository.deleteGardenPlant(userId, id))) throw notFound('garden_plant');
      return { id: String(id), removed: true };
    },
    async reminders(userId, options) {
      return (await repository.listReminders(userId, options)).map(serialize);
    },
    async createReminder(userId, input) {
      let schedule;
      try {
        schedule = reminderScheduleInput(input, clock);
      } catch (error) {
        throw new ApplicationError({
          code: 'INVALID_REMINDER_SCHEDULE',
          message: error.message,
          status: 400,
        });
      }
      const result = await repository.createReminder(userId, { ...input, ...schedule });
      if (!result) throw notFound('garden_plant');
      return serialize(result);
    },
    async updateReminder(userId, id, updates) {
      let normalized = { ...updates };
      if (updates.startDate) {
        try {
          normalized = { ...updates, ...reminderScheduleInput(updates, clock), status: 'active' };
        } catch (error) {
          throw new ApplicationError({
            code: 'INVALID_REMINDER_SCHEDULE',
            message: error.message,
            status: 400,
          });
        }
      } else if (updates.isActive !== undefined) {
        const reminder = await repository.findReminder(userId, id);
        if (!reminder) throw notFound('reminder');
        if (['completed', 'cancelled'].includes(reminder.status)) {
          throw new ApplicationError({
            code: 'REMINDER_FINISHED',
            message: 'Completed or cancelled reminders cannot be resumed.',
            status: 409,
          });
        }
        normalized.status = updates.isActive ? 'active' : 'paused';
        if (updates.isActive) {
          normalized.nextDueAt = nextLocalReminderOccurrence(reminder.reminder_time, clock());
        }
      }
      delete normalized.isActive;
      if (!(await repository.updateReminder(userId, id, normalized))) throw notFound('reminder');
      return { id: String(id), ...normalized };
    },
    async deleteReminder(userId, id) {
      if (!(await repository.deleteReminder(userId, id))) throw notFound('reminder');
      return { id: String(id), removed: true };
    },
    async completeReminder(userId, id, expectedDueAt) {
      const completedAt = clock();
      const result = await repository.completeReminder({
        userId,
        reminderId: id,
        expectedDueAt,
        completedAt,
      });
      if (result.error === 'not_found') throw notFound('reminder');
      if (result.error === 'paused') {
        throw new ApplicationError({
          code: 'REMINDER_PAUSED',
          message: 'Resume this reminder before marking it complete.',
          status: 409,
        });
      }
      if (result.error === 'stale') {
        throw new ApplicationError({
          code: 'REMINDER_ALREADY_UPDATED',
          message: 'This reminder was already updated. Refresh and try again.',
          status: 409,
          details: { nextDueAt: result.nextDueAt },
        });
      }
      return serialize(result);
    },
  };
}
