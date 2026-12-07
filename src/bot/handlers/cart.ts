import type { Bot } from 'grammy';
import type { Db } from '../../db/client';
import { changeQuantity, clearCart, getCart } from '../../core/services/cartService';
import type { SessionRef } from '../../core/services/sessionService';
import type { AppContext } from '../context';
import { cartKeyboard, clearCartKeyboard, tableKeyboard } from '../keyboards/client';
import { renderCart, texts } from '../texts';
import { categoriesScreen } from './menu';

export function registerCartHandlers(bot: Bot<AppContext>, db: Db): void {
  bot.hears(texts.menuButton, async (ctx) => {
    const session = ctx.appSession;
    if (!session) {
      await ctx.reply(texts.needTable, { reply_markup: tableKeyboard() });
      return;
    }
    const screen = await categoriesScreen(db, session.tableNumber);
    await ctx.reply(screen.text, { reply_markup: screen.keyboard });
  });

  bot.hears(texts.cartButton, async (ctx) => {
    const session = ctx.appSession;
    if (!session) {
      await ctx.reply(texts.needTable, { reply_markup: tableKeyboard() });
      return;
    }
    await ctx.reply(await cartText(db, session), { reply_markup: await cartInline(db, session) });
  });

  bot.callbackQuery(/^q:(\d+):([pm])$/, async (ctx) => {
    const user = ctx.appUser;
    const session = ctx.appSession;
    if (!user) {
      return;
    }
    if (!session) {
      await ctx.answerCallbackQuery({ text: texts.needTable });
      return;
    }

    const itemId = Number(ctx.match?.[1]);
    const direction = ctx.match?.[2];
    if (!Number.isInteger(itemId) || (direction !== 'p' && direction !== 'm')) {
      return;
    }

    const cart = await changeQuantity(db, session.id, user.id, itemId, direction === 'p' ? 1 : -1);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(renderCart(session.tableNumber, cart), {
      reply_markup: cartKeyboard(cart),
    });
  });

  bot.callbackQuery('cx', async (ctx) => {
    const session = ctx.appSession;
    if (!session) {
      await ctx.answerCallbackQuery({ text: texts.needTable });
      return;
    }
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(texts.clearConfirm, { reply_markup: clearCartKeyboard() });
  });

  bot.callbackQuery('cy', async (ctx) => {
    const user = ctx.appUser;
    const session = ctx.appSession;
    if (!user) {
      return;
    }
    if (!session) {
      await ctx.answerCallbackQuery({ text: texts.needTable });
      return;
    }

    await clearCart(db, session.id);
    await ctx.answerCallbackQuery({ text: texts.cartCleared });
    await ctx.editMessageText(await cartText(db, session), {
      reply_markup: await cartInline(db, session),
    });
  });

  bot.callbackQuery('cn', async (ctx) => {
    const session = ctx.appSession;
    if (!session) {
      await ctx.answerCallbackQuery({ text: texts.needTable });
      return;
    }
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(await cartText(db, session), {
      reply_markup: await cartInline(db, session),
    });
  });

}

async function cartText(db: Db, session: SessionRef): Promise<string> {
  return renderCart(session.tableNumber, await getCart(db, session.id));
}

async function cartInline(db: Db, session: SessionRef) {
  return cartKeyboard(await getCart(db, session.id));
}
