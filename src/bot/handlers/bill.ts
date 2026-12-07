import type { Bot } from 'grammy';
import type { Logger } from 'pino';
import type { Env } from '../../config/env';
import { payBill, requestBill } from '../../core/services/billService';
import type { Db } from '../../db/client';
import { denyStaff, isStaff } from '../access';
import type { AppContext } from '../context';
import { billKeyboard, emptyKeyboard, tableKeyboard } from '../keyboards/client';
import { billStaffKeyboard } from '../keyboards/staff';
import { parseChatId } from '../notify';
import { refreshTablesView } from '../tablesView';
import { renderBill, texts } from '../texts';

/** Запрос счёта клиентом (ТЗ 7.6): детализация, карточка персоналу, напоминания. */
async function requestClientBill(
  ctx: AppContext,
  db: Db,
  env: Env,
  logger: Logger,
  fromMessage: boolean,
): Promise<void> {
  const user = ctx.appUser;
  if (!user) {
    return;
  }
  const session = ctx.appSession;
  if (!session) {
    if (fromMessage) {
      await ctx.reply(texts.needTable, { reply_markup: tableKeyboard() });
    } else {
      await ctx.answerCallbackQuery({ text: texts.needTable });
    }
    return;
  }

  const { summary, outcome } = await requestBill(db, session.id, user.id);

  if (fromMessage) {
    await ctx.reply(renderBill(summary), { reply_markup: billKeyboard() });
  } else {
    await ctx.answerCallbackQuery({
      text:
        outcome === 'already_requested'
          ? texts.billAlreadyRequestedToast
          : texts.billRequestedToast,
    });
    await ctx.editMessageText(renderBill(summary), { reply_markup: billKeyboard() });
  }

  if (outcome === 'already_requested') {
    return;
  }

  const staffChatId = parseChatId(env.STAFF_CHAT_ID);
  if (staffChatId === null || summary.billId === null) {
    logger.warn(
      { sessionId: session.id },
      'STAFF_CHAT_ID не задан — запрос счёта не отправлен персоналу',
    );
    return;
  }

  try {
    await ctx.api.sendMessage(
      staffChatId,
      texts.staffBillCard(summary.tableNumber, summary.totalRub),
      { reply_markup: billStaffKeyboard(summary.billId) },
    );
    await refreshTablesView(ctx.api, db, logger, staffChatId);
  } catch (error) {
    logger.error({ err: error, sessionId: session.id }, 'Не удалось отправить счёт персоналу');
  }
}

export function registerBillHandlers(
  bot: Bot<AppContext>,
  db: Db,
  env: Env,
  logger: Logger,
): void {
  bot.hears(texts.billButton, async (ctx) => {
    await requestClientBill(ctx, db, env, logger, true);
  });

  bot.callbackQuery('b', async (ctx) => {
    await requestClientBill(ctx, db, env, logger, false);
  });

  bot.callbackQuery(/^bp:(\d+)$/, async (ctx) => {
    if (!isStaff(ctx)) {
      return denyStaff(ctx, logger);
    }
    const staff = ctx.appUser;
    const billId = Number(ctx.match?.[1]);
    if (!staff || !Number.isInteger(billId)) {
      return;
    }

    const { summary, guestTelegramIds } = await payBill(db, billId, staff.id);

    await ctx.answerCallbackQuery({ text: texts.billPaidToast });
    try {
      await ctx.editMessageText(texts.staffBillPaid(summary.tableNumber), {
        reply_markup: emptyKeyboard(),
      });
    } catch (error) {
      logger.warn({ err: error, billId }, 'Не удалось обновить карточку счёта');
    }

    for (const telegramId of guestTelegramIds) {
      try {
        await ctx.api.sendMessage(telegramId, texts.billClosedClient);
      } catch (error) {
        logger.warn({ err: error, telegramId }, 'Не удалось уведомить гостя о закрытии счёта');
      }
    }

    await refreshTablesView(ctx.api, db, logger, ctx.chat?.id);
  });
}
