import 'dotenv/config';
import pino from 'pino';
import { getEnvironment } from '../src/config/environment.js';
import { createDatabasePool } from '../src/config/database.js';
import { createPushRepository } from '../src/repositories/push.repository.js';
import { createPushService } from '../src/services/push.service.js';

const environment = getEnvironment();
const logger = pino({ level: environment.LOG_LEVEL });
const database = createDatabasePool(environment);

try {
  const service = createPushService({
    repository: createPushRepository(database),
    environment,
    logger,
  });
  const result = await service.dispatch();
  logger.info(result, 'Reminder dispatch completed');
} finally {
  await database.end();
}
