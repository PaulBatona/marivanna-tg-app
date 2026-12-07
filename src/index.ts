import { webhookCallback } from 'grammy';
import pino from 'pino';
import { createBot } from './bot/bot';
import { loadEnv } from './config/env';
import { createDb } from './db/client';
import { createAppServer } from './http/server';
import type { WebhookHandler } from './http/server';

const env = loadEnv();
const logger = pino({ level: env.LOG_LEVEL });
const { pool, db } = createDb(env.DATABASE_URL);

pool.on('error', (error) => {
  logger.error({ err: error }, 'Ошибка простаивающего соединения БД');
});

const bot = createBot(env, db, logger);

let webhookPath: string | null = null;
let webhookHandler: WebhookHandler | null = null;

if (env.BOT_MODE === 'webhook') {
  if (!env.WEBHOOK_URL || !env.WEBHOOK_SECRET) {
    throw new Error('WEBHOOK_URL и WEBHOOK_SECRET обязательны при BOT_MODE=webhook');
  }
  webhookPath = new URL(env.WEBHOOK_URL).pathname;
  webhookHandler = webhookCallback(bot, 'http', { secretToken: env.WEBHOOK_SECRET });
}

const server = createAppServer({ pool, logger, webhookPath, webhookHandler });

server.listen(env.PORT, '0.0.0.0', () => {
  logger.info({ port: env.PORT, tz: env.TZ, mode: env.BOT_MODE }, 'Сервис запущен: GET /health');
});

if (env.BOT_MODE === 'webhook') {
  await bot.api.setWebhook(env.WEBHOOK_URL ?? '', { secret_token: env.WEBHOOK_SECRET });
  logger.info({ path: webhookPath }, 'Webhook установлен');
} else {
  void bot.start({
    onStart: (info) => logger.info({ username: info.username }, 'Бот запущен (polling)'),
  });
}

let shuttingDown = false;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  logger.info({ signal }, 'Остановка сервиса');

  try {
    await bot.stop();
  } catch {
    // бот мог не успеть запуститься в polling — это не ошибка остановки
  }

  const closed = new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  server.closeAllConnections();
  await closed;

  await pool.end();
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    shutdown(signal)
      .then(() => process.exit(0))
      .catch((error: unknown) => {
        logger.error({ err: error }, 'Ошибка при остановке');
        process.exit(1);
      });
  });
}
