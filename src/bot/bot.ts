import { Bot } from 'grammy';
import type { Logger } from 'pino';
import { parseAdminIds } from '../config/env';
import type { Env } from '../config/env';
import { DomainError } from '../core/errors';
import type { Db } from '../db/client';
import type { AppContext } from './context';
import { registerAdminHandlers } from './handlers/admin';
import { registerBillHandlers } from './handlers/bill';
import { registerCallHandlers } from './handlers/call';
import { registerCartHandlers } from './handlers/cart';
import { registerMenuHandlers } from './handlers/menu';
import { registerOrderHandlers } from './handlers/order';
import { registerServiceHandlers } from './handlers/service';
import { registerStaffHandlers } from './handlers/staff';
import { registerStartHandlers } from './handlers/start';
import { registerTablesHandlers } from './handlers/tables';
import { clientReplyKeyboard } from './keyboards/client';
import { rateLimitMiddleware } from './middlewares/rateLimit';
import { userMiddleware } from './middlewares/user';
import { texts } from './texts';

export function createBot(env: Env, db: Db, logger: Logger): Bot<AppContext> {
  const bot = new Bot<AppContext>(env.BOT_TOKEN);

  bot.catch(async (botError) => {
    const { ctx, error } = botError;

    if (error instanceof DomainError) {
      try {
        if (ctx.callbackQuery) {
          await ctx.answerCallbackQuery({ text: error.userMessage, show_alert: true });
        } else {
          await ctx.reply(error.userMessage);
        }
      } catch {
        // пользователь мог закрыть чат или кнопка уже отвечена
      }
      return;
    }

    logger.error(
      { err: error, updateId: ctx.update.update_id, userId: ctx.from?.id },
      'Ошибка обработки апдейта',
    );

    try {
      if (ctx.callbackQuery) {
        await ctx.answerCallbackQuery({ text: texts.error });
      } else {
        await ctx.reply(texts.error);
      }
    } catch {
      // игнорируем ошибки отправки
    }
  });

  bot.use(userMiddleware(db, new Set(parseAdminIds(env.ADMIN_TELEGRAM_IDS))));
  bot.use(rateLimitMiddleware());

  registerStartHandlers(bot, db);
  registerMenuHandlers(bot, db);
  registerCartHandlers(bot, db);
  registerOrderHandlers(bot, db, env, logger);
  registerStaffHandlers(bot, db, logger);
  registerBillHandlers(bot, db, env, logger);
  registerServiceHandlers(bot, db, logger);
  registerTablesHandlers(bot, db, logger);
  registerCallHandlers(bot, db, env, logger);
  registerAdminHandlers(bot, db, logger);

  // Любой callback обязан получить answerCallbackQuery (ТЗ 7.1, 7.12).
  bot.on('callback_query:data', async (ctx) => {
    try {
      await ctx.answerCallbackQuery({ text: texts.staleButton });
    } catch {
      // кнопка могла быть уже отвечена
    }
  });

  // Подсказку отправляем только в личке: в группе персонала переписка не должна
  // вызывать автоответы бота.
  bot.on('message:text', async (ctx) => {
    if (ctx.chat.type !== 'private') {
      return;
    }
    await ctx.reply(texts.hint, { reply_markup: clientReplyKeyboard() });
  });

  return bot;
}
