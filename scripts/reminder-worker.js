import 'dotenv/config';
import pino from 'pino';
import { setTimeout as delay } from 'node:timers/promises';
import { getEnvironment } from '../src/config/environment.js';
import { createDatabasePool } from '../src/config/database.js';
import { createPushRepository } from '../src/repositories/push.repository.js';
import { createPushService } from '../src/services/push.service.js';

const environment = getEnvironment();
const logger = pino({ level: environment.LOG_LEVEL });
const database = createDatabasePool(environment);
const service = createPushService({
  repository: createPushRepository(database),
  environment,
  logger,
});
let stopping = false;

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    stopping = true;
  });
}

logger.info(
  { intervalSeconds: environment.REMINDER_WORKER_INTERVAL_SECONDS },
  'Reminder worker started',
);
while (!stopping) {
  try {
    const result = await service.dispatch();
    if (result.reminders || result.claimed) logger.info(result, 'Reminder dispatch completed');
  } catch (error) {
    logger.error({ err: error }, 'Reminder dispatch cycle failed');
  }
  await delay(environment.REMINDER_WORKER_INTERVAL_SECONDS * 1000);
}
await database.end();
logger.info('Reminder worker stopped');
