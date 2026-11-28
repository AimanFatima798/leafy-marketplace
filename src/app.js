import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { createAuthRepository } from './repositories/auth.repository.js';
import { createCatalogueRepository } from './repositories/catalogue.repository.js';
import { createNurseryRepository } from './repositories/nursery.repository.js';
import { createAdminRepository } from './repositories/admin.repository.js';
import { createCommerceRepository } from './repositories/commerce.repository.js';
import { createDeliveryCalendarRepository } from './repositories/delivery-calendar.repository.js';
import { createGardenRepository } from './repositories/garden.repository.js';
import { createOperationsRepository } from './repositories/operations.repository.js';
import { createAccountRepository } from './repositories/account.repository.js';
import { createPushRepository } from './repositories/push.repository.js';
import { createAuthService } from './services/auth.service.js';
import { createCatalogueService } from './services/catalogue.service.js';
import { createNurseryService } from './services/nursery.service.js';
import { createAdminService } from './services/admin.service.js';
import { createCommerceService } from './services/commerce.service.js';
import { createGardenService } from './services/garden.service.js';
import { createOperationsService } from './services/operations.service.js';
import { createAccountService } from './services/account.service.js';
import { createMailService } from './services/mail.service.js';
import { createPlantImageStorage } from './services/plant-image-storage.service.js';
import { createPushService } from './services/push.service.js';
import { createAuthenticationMiddleware } from './middleware/authentication.js';
import { createSignedCookieParser } from './middleware/signed-cookies.js';
import { csrfProtection } from './middleware/csrf.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createCatalogueRouter } from './routes/catalogue.routes.js';
import { createNurseryRouter } from './routes/nursery.routes.js';
import { createAdminRouter } from './routes/admin.routes.js';
import { createCommerceRouter } from './routes/commerce.routes.js';
import { createGardenRouter } from './routes/garden.routes.js';
import { createOperationsRouter } from './routes/operations.routes.js';
import { createAccountRouter } from './routes/account.routes.js';
import { createHealthRouter } from './routes/health.routes.js';
import { createPushRouter } from './routes/push.routes.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const publicDirectory = path.resolve(currentDirectory, '../public');
const bootstrapDirectory = path.resolve(currentDirectory, '../node_modules/bootstrap/dist');
const REVALIDATED_ASSET_EXTENSIONS = new Set(['.css', '.html', '.js']);

function setPublicCacheHeaders(response, filePath) {
  if (REVALIDATED_ASSET_EXTENSIONS.has(path.extname(filePath).toLowerCase())) {
    response.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  }
}

export function createApp({ environment, database, logger, overrides = {} }) {
  const app = express();
  app.log = logger;
  app.locals.environment = environment;

  const authRepository = overrides.authRepository ?? createAuthRepository(database);
  const deliveryCalendarRepository =
    overrides.deliveryCalendarRepository ?? createDeliveryCalendarRepository(database);
  const mailService = overrides.mailService ?? createMailService(environment);
  const authService =
    overrides.authService ??
    createAuthService({ repository: authRepository, mailService, environment });
  const catalogueService =
    overrides.catalogueService ??
    createCatalogueService(createCatalogueRepository(database), { deliveryCalendarRepository });
  const imageStorage = overrides.imageStorage ?? createPlantImageStorage({ environment, logger });
  const nurseryService =
    overrides.nurseryService ??
    createNurseryService(createNurseryRepository(database), { imageStorage, logger });
  const adminService =
    overrides.adminService ??
    createAdminService(createAdminRepository(database), { deliveryCalendarRepository });
  const commerceService =
    overrides.commerceService ??
    createCommerceService(createCommerceRepository(database), { deliveryCalendarRepository });
  const gardenService =
    overrides.gardenService ?? createGardenService(createGardenRepository(database));
  const operationsService =
    overrides.operationsService ?? createOperationsService(createOperationsRepository(database));
  const accountService =
    overrides.accountService ?? createAccountService(createAccountRepository(database));
  const pushService =
    overrides.pushService ??
    createPushService({
      repository: createPushRepository(database),
      environment,
      logger,
    });

  if (environment.TRUST_PROXY) {
    app.set('trust proxy', 1);
  }

  app.disable('x-powered-by');
  app.use(
    pinoHttp({
      logger,
      genReqId(request, response) {
        const providedId = request.headers['x-request-id'];
        const requestId =
          typeof providedId === 'string' && /^[A-Za-z0-9._-]{1,100}$/.test(providedId)
            ? providedId
            : crypto.randomUUID();
        response.setHeader('x-request-id', requestId);
        return requestId;
      },
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.body.password',
          'req.body.currentPassword',
          'req.body.newPassword',
          'res.headers["set-cookie"]',
        ],
        censor: '[REDACTED]',
      },
    }),
  );
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'https:'],
          styleSrc: ["'self'"],
          scriptSrc: ["'self'"],
          connectSrc: ["'self'", 'https://*.blob.vercel-storage.com'],
          fontSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'none'"],
          formAction: ["'self'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use(
    cors({
      origin: environment.APP_ORIGIN,
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'X-Request-ID'],
      maxAge: 600,
    }),
  );
  app.use(compression());
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(createSignedCookieParser(environment.COOKIE_SECRET));

  app.use('/api/v1', createAuthenticationMiddleware({ repository: authRepository }));
  app.use('/api/v1', csrfProtection);

  app.use(
    '/vendor/bootstrap',
    express.static(bootstrapDirectory, { maxAge: '1y', immutable: true }),
  );
  app.use(
    express.static(publicDirectory, {
      maxAge: environment.NODE_ENV === 'production' ? '1h' : 0,
      setHeaders: setPublicCacheHeaders,
    }),
  );

  app.use(
    '/api/v1/health',
    createHealthRouter({ database, diagnosticToken: environment.DATABASE_DIAGNOSTIC_TOKEN }),
  );
  app.use('/api/v1/auth', createAuthRouter({ authService }));
  app.use('/api/v1/plants', createCatalogueRouter({ service: catalogueService }));
  app.use(
    '/api/v1/nursery',
    createNurseryRouter({
      service: nurseryService,
      commerceService,
      operationsService,
      imageStorage,
    }),
  );
  app.use('/api/v1/admin', createAdminRouter({ service: adminService }));
  app.use('/api/v1', createCommerceRouter({ service: commerceService }));
  app.use('/api/v1', createGardenRouter({ service: gardenService }));
  app.use('/api/v1', createPushRouter({ service: pushService }));
  app.use('/api/v1', createOperationsRouter({ service: operationsService }));
  app.use('/api/v1', createAccountRouter({ service: accountService }));

  app.use('/api', notFoundHandler);
  app.get('/{*splat}', (_request, response) => {
    response.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    response.sendFile(path.join(publicDirectory, 'index.html'));
  });
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

let applicationPromise;

function getApplication() {
  applicationPromise ??= import('./index.js').then(({ default: application }) => application);
  return applicationPromise;
}

// Vercel auto-detects this module as the serverless entry point.
export default async function handler(request, response) {
  const application = await getApplication();
  return application(request, response);
}
