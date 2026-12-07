import { z } from 'zod';

const databaseSchema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL обязателен'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  TZ: z.string().min(1).default('Europe/Moscow'),
});

/** Пустая строка в .env считается незаполненным значением. */
function optionalEnvString(schema: z.ZodType<string, string>) {
  return z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    schema.optional(),
  );
}

const optionalUrl = optionalEnvString(z.url());
const optionalNonEmptyString = optionalEnvString(z.string().min(1));

const botSchema = databaseSchema
  .extend({
    BOT_TOKEN: z.string().min(1, 'BOT_TOKEN обязателен (создайте бота у @BotFather)'),
    BOT_MODE: z.enum(['webhook', 'polling']).default('webhook'),
    WEBHOOK_URL: optionalUrl,
    WEBHOOK_SECRET: optionalNonEmptyString,
    STAFF_CHAT_ID: optionalNonEmptyString,
    HOOKAH_CHAT_ID: optionalNonEmptyString,
    ADMIN_TELEGRAM_IDS: z.string().default(''),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  })
  .superRefine((env, ctx) => {
    if (env.BOT_MODE !== 'webhook') {
      return;
    }
    if (!env.WEBHOOK_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['WEBHOOK_URL'],
        message: 'WEBHOOK_URL обязателен при BOT_MODE=webhook',
      });
    }
    if (!env.WEBHOOK_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['WEBHOOK_SECRET'],
        message: 'WEBHOOK_SECRET обязателен при BOT_MODE=webhook',
      });
    }
  });

export type Env = z.infer<typeof botSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = botSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Некорректное окружение — ${details}`);
  }

  process.env.TZ = parsed.data.TZ;
  return parsed.data;
}

/** Минимальное окружение для скриптов миграций и сида. */
export function loadDatabaseUrl(source: NodeJS.ProcessEnv = process.env): string {
  const parsed = databaseSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Некорректное окружение — ${details}`);
  }
  return parsed.data.DATABASE_URL;
}

export function parseAdminIds(value: string): number[] {
  return value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .map((part) => {
      const id = Number(part);
      if (!Number.isSafeInteger(id) || id <= 0) {
        throw new Error(`ADMIN_TELEGRAM_IDS: некорректный telegram_id «${part}»`);
      }
      return id;
    });
}
