import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { createHealthRouter } from './routes/health.routes.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const publicDirectory = path.resolve(currentDirectory, '../public');
const bootstrapDirectory = path.resolve(currentDirectory, '../node_modules/bootstrap/dist');

export function createApp({ environment, database, logger }) {
  const app = express();
  app.log = logger;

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
          connectSrc: ["'self'"],
          fontSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'none'"],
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
  app.use(cookieParser(environment.COOKIE_SECRET));

  app.use(
    '/vendor/bootstrap',
    express.static(bootstrapDirectory, { maxAge: '1y', immutable: true }),
  );
  app.use(
    express.static(publicDirectory, { maxAge: environment.NODE_ENV === 'production' ? '1h' : 0 }),
  );

  app.use('/api/v1/health', createHealthRouter({ database }));

  app.use('/api', notFoundHandler);
  app.get('/{*splat}', (_request, response) => {
    response.sendFile(path.join(publicDirectory, 'index.html'));
  });
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
