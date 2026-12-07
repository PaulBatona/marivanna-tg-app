import type { Bot } from 'grammy';
import type { Db } from '../../db/client';
import { addItem } from '../../core/services/cartService';
import { getVisibleCategories, getVisibleCategory, getVisibleItems } from '../../core/services/menuService';
import type { AppContext } from '../context';
import { categoriesKeyboard, itemsKeyboard } from '../keyboards/client';
import { texts } from '../texts';

export async function categoriesScreen(
  db: Db,
  tableNumber: number,
): Promise<{ text: string; keyboard: ReturnType<typeof categoriesKeyboard> }> {
  const categories = await getVisibleCategories(db);
  return { text: texts.menuTitle(tableNumber), keyboard: categoriesKeyboard(categories) };
}

export function registerMenuHandlers(bot: Bot<AppContext>, db: Db): void {
  bot.callbackQuery(/^m:(\d+)$/, async (ctx) => {
    const rawId = ctx.match?.[1];
    if (!rawId) {
      return;
    }

    const category = await getVisibleCategory(db, Number(rawId));
    if (!category) {
      await ctx.answerCallbackQuery({ text: texts.categoryUnavailable, show_alert: true });
      return;
    }

    const items = await getVisibleItems(db, category.id);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(texts.categoryTitle(category.name), {
      reply_markup: itemsKeyboard(items),
    });
  });

  bot.callbackQuery('mn', async (ctx) => {
    const session = ctx.appSession;
    if (!session) {
      await ctx.answerCallbackQuery({ text: texts.needTable });
      return;
    }

    const screen = await categoriesScreen(db, session.tableNumber);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(screen.text, { reply_markup: screen.keyboard });
  });

  bot.callbackQuery(/^a:(\d+)$/, async (ctx) => {
    const user = ctx.appUser;
    const session = ctx.appSession;
    if (!user) {
      return;
    }
    if (!session) {
      await ctx.answerCallbackQuery({ text: texts.needTable });
      return;
    }

    const rawId = ctx.match?.[1];
    if (!rawId) {
      return;
    }

    await addItem(db, session.id, user.id, Number(rawId));
    await ctx.answerCallbackQuery({ text: texts.added });
  });
}
