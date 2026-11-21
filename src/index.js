import 'dotenv/config';
import pino from 'pino';
import { createApp } from './app.js';
import { getDatabasePool } from './config/database.js';
import { getEnvironment } from './config/environment.js';

const environment = getEnvironment();
const database = getDatabasePool(environment);
const logger = pino({ level: environment.LOG_LEVEL });

const app = createApp({ environment, database, logger });

export default app;
