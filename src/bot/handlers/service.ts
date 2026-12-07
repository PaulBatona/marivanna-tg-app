import type { Bot } from 'grammy';
import type { Logger } from 'pino';
import { DomainError } from '../../core/errors';
import { MAX_MANUAL_RUB, MoneyError, formatRub, parseRub } from '../../core/money';
import { getMenuItem, getServiceItems } from '../../core/services/menuService';
import { createServiceOrder } from '../../core/services/orderService';
import { clearUserState, getUserState, setUserState } from '../../core/services/stateService';
import { getSessionCard } from '../../core/services/tablesService';
import type { Db } from '../../db/client';
import { denyStaff, isStaff } from '../access';
import type { AppContext } from '../context';
import { clientReplyKeyboard, emptyKeyboard } from '../keyboards/client';
import { serviceConfirmKeyboard, serviceItemsKeyboard } from '../keyboards/staff';
import { refreshTablesView } from '../tablesView';
import { texts } from '../texts';

const AWAITING_MANUAL_PRICE = 'awaiting_manual_price';
const AWAITING_SERVICE_HOURS = 'awaiting_service_hours';
const SERVICE_CONFIRM = 'service_confirm';

type ServiceDraft = {
  sessionId: number;
  itemId: number;
  quantity: number;
  amountRub: number;
  mode: 'manual' | 'hours';
};

function readInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
}

function readDraft(payload: Record<string, unknown>): ServiceDraft | null {
  const sessionId = readInt(payload.sessionId);
  const itemId = readInt(payload.itemId);
  const quantity = readInt(payload.quantity);
  const amountRub = readInt(payload.amountRub);
  const mode = payload.mode === 'manual' || payload.mode === 'hours' ? payload.mode : null;
  if (sessionId === null || itemId === null || quantity === null || amountRub === null || mode === null) {
    return null;
  }
  return { sessionId, itemId, quantity, amountRub, mode };
}

function blockerMessage(error: unknown): string | null {
  if (error instanceof MoneyError) {
    return error.message;
  }
  return null;
}

export function registerServiceHandlers(bot: Bot<AppContext>, db: Db, logger: Logger): void {
  bot.callbackQuery(/^sp:(\d+)$/, async (ctx) => {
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

    const items = await getServiceItems(db);
    await ctx.answerCallbackQuery();
    if (items.length === 0) {
      await ctx.editMessageText(texts.serviceEmpty, { reply_markup: emptyKeyboard() });
      return;
    }
    await ctx.editMessageText(texts.serviceTitle(card.tableNumber), {
      reply_markup: serviceItemsKeyboard(sessionId, items),
    });
  });

  bot.callbackQuery(/^spi:(\d+):(\d+)$/, async (ctx) => {
    if (!isStaff(ctx)) {
      return denyStaff(ctx, logger);
    }
    const staff = ctx.appUser;
    const sessionId = Number(ctx.match?.[1]);
    const itemId = Number(ctx.match?.[2]);
    if (!staff || !Number.isInteger(sessionId) || !Number.isInteger(itemId)) {
      return;
    }

    const card = await getSessionCard(db, sessionId);
    if (!card) {
      throw new DomainError(texts.sessionClosed);
    }

    const item = await getMenuItem(db, itemId);
    if (!item || !item.isActive || item.kind !== 'service') {
      throw new DomainError('Позиция недоступна');
    }

    if (item.priceType === 'manual') {
      await setUserState(db, staff.id, AWAITING_MANUAL_PRICE, { sessionId, itemId });
      await ctx.answerCallbackQuery();
      await ctx.editMessageText(texts.serviceManualPrompt(item.name, MAX_MANUAL_RUB), {
        reply_markup: emptyKeyboard(),
      });
      return;
    }

    await setUserState(db, staff.id, AWAITING_SERVICE_HOURS, { sessionId, itemId });
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(texts.serviceHoursPrompt(item.name, item.priceRub), {
      reply_markup: emptyKeyboard(),
    });
  });

  bot.callbackQuery('spc', async (ctx) => {
    if (!isStaff(ctx)) {
      return denyStaff(ctx, logger);
    }
    const staff = ctx.appUser;
    if (!staff) {
      return;
    }

    const state = await getUserState(db, staff.id);
    if (!state || state.state !== SERVICE_CONFIRM) {
      throw new DomainError(texts.serviceExpired);
    }
    const draft = readDraft(state.payload);
    if (!draft) {
      await clearUserState(db, staff.id);
      throw new DomainError(texts.serviceExpired);
    }

    const order = await createServiceOrder(db, {
      sessionId: draft.sessionId,
      menuItemId: draft.itemId,
      staffUserId: staff.id,
      ...(draft.mode === 'manual'
        ? { amountRub: draft.amountRub }
        : { quantity: draft.quantity }),
    });

    await clearUserState(db, staff.id);
    await ctx.answerCallbackQuery({ text: texts.serviceAdded });
    await ctx.editMessageText(`${texts.serviceAdded} · ${formatRub(order.totalRub)}`, {
      reply_markup: emptyKeyboard(),
    });
    await refreshTablesView(ctx.api, db, logger, ctx.chat?.id);
  });

  bot.callbackQuery('spn', async (ctx) => {
    if (!isStaff(ctx)) {
      return denyStaff(ctx, logger);
    }
    if (ctx.appUser) {
      await clearUserState(db, ctx.appUser.id);
    }
    await ctx.answerCallbackQuery({ text: texts.serviceCancelled });
    await ctx.editMessageText(texts.serviceCancelled, { reply_markup: emptyKeyboard() });
  });

  bot.command('cancel', async (ctx, next) => {
    if (!ctx.appUser) {
      return next();
    }
    const state = await getUserState(db, ctx.appUser.id);
    if (!state) {
      return next();
    }
    await clearUserState(db, ctx.appUser.id);
    await ctx.reply(texts.cancelCommandDone);
  });

  // Текстовый ввод в состоянии awaiting_* (ТЗ 7.9, AC-13).
  bot.on('message:text', async (ctx, next) => {
    const user = ctx.appUser;
    if (!user) {
      return next();
    }

    const state = await getUserState(db, user.id);
    if (!state) {
      return next();
    }

    if (!isStaff(ctx)) {
      await clearUserState(db, user.id);
      await ctx.reply(texts.hint, { reply_markup: clientReplyKeyboard() });
      return;
    }

    if (state.state === AWAITING_MANUAL_PRICE) {
      const sessionId = readInt(state.payload.sessionId);
      const itemId = readInt(state.payload.itemId);
      if (sessionId === null || itemId === null) {
        await clearUserState(db, user.id);
        return next();
      }

      let amount: number;
      try {
        amount = parseRub(ctx.message.text);
      } catch (error) {
        const message = blockerMessage(error);
        if (message) {
          await ctx.reply(message);
          return;
        }
        throw error;
      }

      if (amount > MAX_MANUAL_RUB) {
        await ctx.reply(`Сумма не может превышать ${formatRub(MAX_MANUAL_RUB)}`);
        return;
      }

      const item = await getMenuItem(db, itemId);
      const card = await getSessionCard(db, sessionId);
      if (!item || item.kind !== 'service' || !item.isActive || !card) {
        await clearUserState(db, user.id);
        await ctx.reply(texts.sessionClosed);
        return;
      }

      const draft: ServiceDraft = {
        sessionId,
        itemId,
        quantity: 1,
        amountRub: amount,
        mode: 'manual',
      };
      await setUserState(db, user.id, SERVICE_CONFIRM, { ...draft });
      await ctx.reply(texts.serviceManualConfirm(item.name, amount), {
        reply_markup: serviceConfirmKeyboard(),
      });
      return;
    }

    if (state.state === AWAITING_SERVICE_HOURS) {
      const sessionId = readInt(state.payload.sessionId);
      const itemId = readInt(state.payload.itemId);
      if (sessionId === null || itemId === null) {
        await clearUserState(db, user.id);
        return next();
      }

      const raw = ctx.message.text.trim();
      if (!/^\d+$/.test(raw)) {
        await ctx.reply('Введите целое число часов от 1 до 12');
        return;
      }
      const hours = Number(raw);
      if (hours < 1 || hours > 12) {
        await ctx.reply('Количество часов — от 1 до 12');
        return;
      }

      const item = await getMenuItem(db, itemId);
      const card = await getSessionCard(db, sessionId);
      if (!item || item.kind !== 'service' || !item.isActive || !card) {
        await clearUserState(db, user.id);
        await ctx.reply(texts.sessionClosed);
        return;
      }

      const draft: ServiceDraft = {
        sessionId,
        itemId,
        quantity: hours,
        amountRub: item.priceRub,
        mode: 'hours',
      };
      await setUserState(db, user.id, SERVICE_CONFIRM, { ...draft });
      await ctx.reply(texts.serviceHoursConfirm(item.name, hours, hours * item.priceRub), {
        reply_markup: serviceConfirmKeyboard(),
      });
      return;
    }

    return next();
  });
}
