import type { Bot } from 'grammy';
import type { Logger } from 'pino';
import { DomainError } from '../../core/errors';
import { getSessionCard, getTablesOverview } from '../../core/services/tablesService';
import type { Db } from '../../db/client';
import { denyStaff, isStaff } from '../access';
import type { AppContext } from '../context';
import { sessionCardKeyboard, tablesKeyboard } from '../keyboards/staff';
import { rememberTablesView } from '../tablesView';
import { renderSessionCard, renderTables, texts } from '../texts';

/** `/tables` и карточка сессии (ТЗ 7.8). */
export function registerTablesHandlers(bot: Bot<AppContext>, db: Db, logger: Logger): void {
  bot.command('tables', async (ctx) => {
    if (!isStaff(ctx)) {
      await ctx.reply(texts.noAccess);
      return;
    }

    const rows = await getTablesOverview(db);
    const message = await ctx.reply(renderTables(rows), { reply_markup: tablesKeyboard(rows) });
    if (ctx.chat) {
      rememberTablesView(ctx.chat.id, message.message_id);
    }
  });

  bot.callbackQuery('tl', async (ctx) => {
    if (!isStaff(ctx)) {
      return denyStaff(ctx, logger);
    }
    const rows = await getTablesOverview(db);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(renderTables(rows), { reply_markup: tablesKeyboard(rows) });
  });

  bot.callbackQuery(/^sv:(\d+)$/, async (ctx) => {
    if (!isStaff(ctx)) {
      return denyStaff(ctx, logger);
    }
    const sessionId = Number(ctx.match?.[1]);
    if (!Number.isInteger(sessionId)) {
      return;
    }

    const card = await getSessionCard(db, sessionId);
    if (!card) {
      throw new DomainError(texts.sessionClosed);
    }

    await ctx.answerCallbackQuery();
    await ctx.editMessageText(renderSessionCard(card), {
      reply_markup: sessionCardKeyboard(card),
    });
  });
}
