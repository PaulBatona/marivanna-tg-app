import type { Bot } from 'grammy';
import type { Logger } from 'pino';
import type { Env } from '../../config/env';
import { getCart } from '../../core/services/cartService';
import { createOrderFromCart, getSessionOrders } from '../../core/services/orderService';
import type { Db } from '../../db/client';
import type { AppContext } from '../context';
import {
  changeTableKeyboard,
  checkoutKeyboard,
  emptyKeyboard,
  tableKeyboard,
} from '../keyboards/client';
import { sendOrderCards } from '../notify';
import { switchTable } from '../sessionSwitch';
import { renderCheckout, renderMyOrders, texts } from '../texts';

export function registerOrderHandlers(
  bot: Bot<AppContext>,
  db: Db,
  env: Env,
  logger: Logger,
): void {
  bot.callbackQuery('co', async (ctx) => {
    const session = ctx.appSession;
    if (!session) {
      await ctx.answerCallbackQuery({ text: texts.needTable });
      return;
    }

    const cart = await getCart(db, session.id);
    if (cart.lines.length === 0) {
      await ctx.answerCallbackQuery({ text: texts.cartEmpty, show_alert: true });
      return;
    }

    await ctx.answerCallbackQuery();
    await ctx.editMessageText(renderCheckout(session.tableNumber, cart), {
      reply_markup: checkoutKeyboard(),
    });
  });

  bot.callbackQuery('ct', async (ctx) => {
    const session = ctx.appSession;
    if (!session) {
      await ctx.answerCallbackQuery({ text: texts.needTable });
      return;
    }

    await ctx.answerCallbackQuery();
    await ctx.editMessageText(texts.chooseTable, { reply_markup: changeTableKeyboard() });
  });

  bot.callbackQuery(/^ctt:([1-7])$/, async (ctx) => {
    const user = ctx.appUser;
    const session = ctx.appSession;
    if (!user) {
      return;
    }
    if (!session) {
      await ctx.answerCallbackQuery({ text: texts.needTable });
      return;
    }

    const rawTable = ctx.match?.[1];
    if (!rawTable) {
      return;
    }
    const table = Number(rawTable);

    const next = await switchTable(db, user.id, table, session);
    ctx.appSession = next;

    await ctx.answerCallbackQuery({ text: texts.tableSelected(table) });

    const cart = await getCart(db, next.id);
    if (cart.lines.length === 0) {
      await ctx.editMessageText(texts.cartEmpty, { reply_markup: emptyKeyboard() });
      return;
    }
    await ctx.editMessageText(renderCheckout(next.tableNumber, cart), {
      reply_markup: checkoutKeyboard(),
    });
  });

  bot.callbackQuery('cf', async (ctx) => {
    const user = ctx.appUser;
    const session = ctx.appSession;
    if (!user) {
      return;
    }
    if (!session) {
      await ctx.answerCallbackQuery({ text: texts.needTable });
      return;
    }

    const { order, excluded } = await createOrderFromCart(db, session.id, user.id);

    await ctx.answerCallbackQuery({ text: `Заказ #${order.id}` });

    let message = texts.orderSent(order.id);
    if (excluded.length > 0) {
      message += `\n\n${texts.orderExcluded(excluded)}`;
    }
    await ctx.editMessageText(message, { reply_markup: emptyKeyboard() });

    await sendOrderCards({ api: ctx.api, db, env, logger, order });
  });

  // Просмотр заказанного без запроса счёта и без уведомления персонала (D-21).
  bot.hears(texts.ordersButton, async (ctx) => {
    const session = ctx.appSession;
    if (!session) {
      await ctx.reply(texts.needTable, { reply_markup: tableKeyboard() });
      return;
    }

    const view = await getSessionOrders(db, session.id);
    await ctx.reply(renderMyOrders(session.tableNumber, view));
  });
}
