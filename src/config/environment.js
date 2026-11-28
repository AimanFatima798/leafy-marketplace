import { z } from 'zod';

const optionalText = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().optional(),
);

const environmentSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    APP_ORIGIN: z.string().url().default('http://localhost:3000'),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    DATABASE_TLS: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    DATABASE_SSL_CA_BASE64: optionalText,
    DATABASE_DIAGNOSTIC_TOKEN: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().min(32).optional(),
    ),
    TEST_DATABASE_URL: optionalText,
    SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must contain at least 32 characters'),
    COOKIE_SECRET: z.string().min(32, 'COOKIE_SECRET must contain at least 32 characters'),
    SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(12),
    DATABASE_POOL_SIZE: z.coerce.number().int().min(1).max(30).default(10),
    TRUST_PROXY: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    SMTP_HOST: optionalText,
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_SECURE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    SMTP_USER: optionalText,
    SMTP_PASSWORD: optionalText,
    SMTP_FROM: optionalText,
    BLOB_READ_WRITE_TOKEN: optionalText,
    VAPID_PUBLIC_KEY: optionalText,
    VAPID_PRIVATE_KEY: optionalText,
    VAPID_SUBJECT: optionalText,
    PUSH_SUBSCRIPTION_ENCRYPTION_KEY: optionalText,
    REMINDER_WORKER_INTERVAL_SECONDS: z.coerce.number().int().min(10).max(300).default(30),
  })
  .superRefine((environment, context) => {
    if (environment.NODE_ENV === 'production' && !environment.DATABASE_TLS) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'DATABASE_TLS must be true in production',
        path: ['DATABASE_TLS'],
      });
    }

    if (environment.DATABASE_TLS && !environment.DATABASE_SSL_CA_BASE64) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'DATABASE_SSL_CA_BASE64 is required when DATABASE_TLS is true',
        path: ['DATABASE_SSL_CA_BASE64'],
      });
    }

    const smtpValues = [
      environment.SMTP_HOST,
      environment.SMTP_USER,
      environment.SMTP_PASSWORD,
      environment.SMTP_FROM,
    ];
    const configuredSmtpValues = smtpValues.filter(Boolean).length;
    if (configuredSmtpValues > 0 && configuredSmtpValues !== smtpValues.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'SMTP_HOST, SMTP_USER, SMTP_PASSWORD and SMTP_FROM must be configured together',
        path: ['SMTP_HOST'],
      });
    }

    const pushValues = [
      environment.VAPID_PUBLIC_KEY,
      environment.VAPID_PRIVATE_KEY,
      environment.VAPID_SUBJECT,
      environment.PUSH_SUBSCRIPTION_ENCRYPTION_KEY,
    ];
    const configuredPushValues = pushValues.filter(Boolean).length;
    if (configuredPushValues > 0 && configuredPushValues !== pushValues.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT and PUSH_SUBSCRIPTION_ENCRYPTION_KEY must be configured together',
        path: ['VAPID_PUBLIC_KEY'],
      });
    }
    if (environment.PUSH_SUBSCRIPTION_ENCRYPTION_KEY) {
      const keyText = environment.PUSH_SUBSCRIPTION_ENCRYPTION_KEY;
      const keyEncoding = /^[a-f0-9]{64}$/i.test(keyText) ? 'hex' : 'base64';
      if (Buffer.from(keyText, keyEncoding).length !== 32) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'PUSH_SUBSCRIPTION_ENCRYPTION_KEY must contain exactly 32 bytes',
          path: ['PUSH_SUBSCRIPTION_ENCRYPTION_KEY'],
        });
      }
    }
    if (
      environment.VAPID_SUBJECT &&
      !/^(mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/.test(environment.VAPID_SUBJECT)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'VAPID_SUBJECT must be a mailto address or HTTPS URL',
        path: ['VAPID_SUBJECT'],
      });
    }
  });

let cachedEnvironment;

export function getEnvironment(source = process.env) {
  if (source === process.env && cachedEnvironment) {
    return cachedEnvironment;
  }

  const result = environmentSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment configuration:\n${details.join('\n')}`);
  }

  if (source === process.env) {
    cachedEnvironment = result.data;
  }
  return result.data;
}

export function clearEnvironmentCache() {
  cachedEnvironment = undefined;
}
