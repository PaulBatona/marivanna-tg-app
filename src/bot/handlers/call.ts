import type { Bot } from 'grammy';
import type { Logger } from 'pino';
import type { Env } from '../../config/env';
import type { CallType } from '../../core/services/callService';
import { acknowledgeCall, createCall, resolveCall } from '../../core/services/callService';
import type { Db } from '../../db/client';
import { denyStaff, isStaff } from '../access';
import type { AppContext } from '../context';
import { tableKeyboard } from '../keyboards/client';
import { callKeyboard } from '../keyboards/staff';
import { parseChatId } from '../notify';
import { renderCall, texts } from '../texts';

/** Клиент вызывает официанта/кальянщика (ТЗ 7.7): один вызов на тип. */
async function requestCall(
  ctx: AppContext,
  db: Db,
  env: Env,
  logger: Logger,
  callType: CallType,
): Promise<void> {
  const user = ctx.appUser;
  if (!user) {
    return;
  }
  const session = ctx.appSession;
  if (!session) {
    await ctx.reply(texts.needTable, { reply_markup: tableKeyboard() });
    return;
  }

  const { call, created } = await createCall(db, session.id, user.id, callType);

  if (!created) {
    await ctx.reply(texts.callAlreadySent);
    return;
  }

  await ctx.reply(callType === 'waiter' ? texts.callWaiterSent : texts.callHookahSent);

  const staffChatId = parseChatId(env.STAFF_CHAT_ID);
  if (staffChatId === null) {
    logger.warn({ sessionId: session.id }, 'STAFF_CHAT_ID не задан — вызов не отправлен персоналу');
    return;
  }

  try {
    await ctx.api.sendMessage(staffChatId, renderCall(call), {
      reply_markup: callKeyboard(call),
    });
  } catch (error) {
    logger.error({ err: error, callId: call.id }, 'Не удалось отправить вызов персоналу');
  }
}

export function registerCallHandlers(
  bot: Bot<AppContext>,
  db: Db,
  env: Env,
  logger: Logger,
): void {
  bot.hears(texts.waiterCallButton, async (ctx) => {
    await requestCall(ctx, db, env, logger, 'waiter');
  });

  bot.hears(texts.hookahCallButton, async (ctx) => {
    await requestCall(ctx, db, env, logger, 'hookah_master');
  });

  bot.callbackQuery(/^ack:(\d+)$/, async (ctx) => {
    if (!isStaff(ctx)) {
      return denyStaff(ctx, logger);
    }
    const staff = ctx.appUser;
    const callId = Number(ctx.match?.[1]);
    if (!staff || !Number.isInteger(callId)) {
      return;
    }

    const call = await acknowledgeCall(db, callId, staff.id);

    await ctx.answerCallbackQuery({ text: texts.callAcceptedToast });
    try {
      await ctx.editMessageText(renderCall(call), { reply_markup: callKeyboard(call) });
    } catch (error) {
      logger.warn({ err: error, callId }, 'Не удалось обновить карточку вызова');
    }
  });

  bot.callbackQuery(/^res:(\d+)$/, async (ctx) => {
    if (!isStaff(ctx)) {
      return denyStaff(ctx, logger);
    }
    const staff = ctx.appUser;
    const callId = Number(ctx.match?.[1]);
    if (!staff || !Number.isInteger(callId)) {
      return;
    }

    const call = await resolveCall(db, callId, staff.id);

    await ctx.answerCallbackQuery({ text: texts.callDoneToast });
    try {
      await ctx.editMessageText(renderCall(call), { reply_markup: callKeyboard(call) });
    } catch (error) {
      logger.warn({ err: error, callId }, 'Не удалось обновить карточку вызова');
    }
  });
}
