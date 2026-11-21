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
    OBJECT_STORAGE_ENDPOINT: optionalText,
    OBJECT_STORAGE_BUCKET: optionalText,
    OBJECT_STORAGE_REGION: optionalText,
    OBJECT_STORAGE_ACCESS_KEY_ID: optionalText,
    OBJECT_STORAGE_SECRET_ACCESS_KEY: optionalText,
    OBJECT_STORAGE_PUBLIC_URL: optionalText,
  })
  .superRefine((environment, context) => {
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

    const storageValues = [
      environment.OBJECT_STORAGE_ENDPOINT,
      environment.OBJECT_STORAGE_BUCKET,
      environment.OBJECT_STORAGE_REGION,
      environment.OBJECT_STORAGE_ACCESS_KEY_ID,
      environment.OBJECT_STORAGE_SECRET_ACCESS_KEY,
      environment.OBJECT_STORAGE_PUBLIC_URL,
    ];
    const configuredStorageValues = storageValues.filter(Boolean).length;
    if (configuredStorageValues > 0 && configuredStorageValues !== storageValues.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'All object-storage settings must be configured together',
        path: ['OBJECT_STORAGE_ENDPOINT'],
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
