import type { Bot } from 'grammy';
import type { Db } from '../../db/client';
import type { AppContext } from '../context';
import { clientReplyKeyboard, tableKeyboard } from '../keyboards/client';
import { switchTable } from '../sessionSwitch';
import { texts } from '../texts';
import { categoriesScreen } from './menu';

const DEEP_LINK = /^t([1-7])$/;
const TABLE_CALLBACK = /^t:([1-7])$/;

export function registerStartHandlers(bot: Bot<AppContext>, db: Db): void {
  bot.command('start', async (ctx) => {
    const user = ctx.appUser;
    if (!user) {
      return;
    }

    const deepLink = DEEP_LINK.exec((ctx.match ?? '').trim());
    const deepTable = deepLink?.[1];

    if (deepTable) {
      const table = Number(deepTable);
      const current = ctx.appSession ?? null;
      const session = await switchTable(db, user.id, table, current);
      const alreadyMember = current?.id === session.id;
      await ctx.reply(
        alreadyMember ? texts.alreadyAtTable(table) : texts.tableSelected(table),
        { reply_markup: clientReplyKeyboard() },
      );
      const screen = await categoriesScreen(db, session.tableNumber);
      await ctx.reply(screen.text, { reply_markup: screen.keyboard });
      return;
    }

    await ctx.reply(texts.welcome, { reply_markup: clientReplyKeyboard() });

    if (ctx.appSession) {
      const screen = await categoriesScreen(db, ctx.appSession.tableNumber);
      await ctx.reply(screen.text, { reply_markup: screen.keyboard });
      return;
    }

    await ctx.reply(texts.chooseTable, { reply_markup: tableKeyboard() });
  });

  bot.callbackQuery(TABLE_CALLBACK, async (ctx) => {
    const user = ctx.appUser;
    if (!user) {
      return;
    }

    const rawTable = ctx.match?.[1];
    if (!rawTable) {
      return;
    }
    const table = Number(rawTable);

    const current = ctx.appSession ?? null;
    const session = await switchTable(db, user.id, table, current);
    const alreadyMember = current?.id === session.id;
    ctx.appSession = session;

    await ctx.answerCallbackQuery(
      alreadyMember ? texts.alreadyAtTable(table) : texts.tableSelected(table),
    );

    const screen = await categoriesScreen(db, session.tableNumber);
    await ctx.editMessageText(screen.text, { reply_markup: screen.keyboard });
  });
}
