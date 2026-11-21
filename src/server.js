import app from './index.js';
import { closeDatabasePool } from './config/database.js';
import { getEnvironment } from './config/environment.js';

const environment = getEnvironment();
const server = app.listen(environment.PORT, () => {
  app.log?.info?.({ port: environment.PORT }, 'Leafy server started');
});

async function shutDown(signal) {
  server.close(async () => {
    await closeDatabasePool();
    process.exit(0);
  });

  setTimeout(() => process.exit(1), 10_000).unref();
  app.log?.warn?.({ signal }, 'Shutting down Leafy server');
}

process.on('SIGTERM', () => shutDown('SIGTERM'));
process.on('SIGINT', () => shutDown('SIGINT'));
