import { InputFile } from 'grammy';
import type { Bot } from 'grammy';
import type { Logger } from 'pino';
import QRCode from 'qrcode';
import { MAX_ITEM_RUB, parseRub } from '../../core/money';
import { getAdminCategories, getAdminItems, getMenuItem } from '../../core/services/menuService';
import {
  createStaffInvite,
  forceCloseSession,
  isStaffRole,
  listAuditLog,
  parseTtl,
  redeemStaffInvite,
  revokeStaffRole,
  setMenuItemActive,
  setMenuItemPrice,
} from '../../core/services/staffService';
import type { Db } from '../../db/client';
import { isAdmin } from '../access';
import { tableDeepLink } from '../deepLink';
import type { AppContext } from '../context';
import { stoplistCategoriesKeyboard, stoplistItemsKeyboard } from '../keyboards/admin';
import { refreshTablesView } from '../tablesView';
import { renderAudit, texts } from '../texts';

function args(raw: string | undefined): string[] {
  return (raw ?? '').trim().split(/\s+/).filter(Boolean);
}

/** Админ-команды этапа 5 (ТЗ 7.13): инвайты, роли, стоп-лист, цены, /close, аудит. */
export function registerAdminHandlers(bot: Bot<AppContext>, db: Db, logger: Logger): void {
  bot.command('invite', async (ctx) => {
    if (!isAdmin(ctx)) {
      await ctx.reply(texts.adminOnly);
      return;
    }
    const [roleRaw, ttlRaw] = args(ctx.match);
    if (!roleRaw || !ttlRaw) {
      await ctx.reply(texts.inviteUsage);
      return;
    }
    if (!isStaffRole(roleRaw)) {
      await ctx.reply(texts.inviteBadRole);
      return;
    }
    const ttl = parseTtl(ttlRaw);
    if (ttl === null) {
      await ctx.reply(texts.inviteBadTtl);
      return;
    }

    const invite = await createStaffInvite(db, {
      role: roleRaw,
      createdBy: ctx.appUser?.id ?? null,
      ttlMs: ttl,
    });

    await ctx.reply(
      texts.inviteCreated(invite.code, texts.roleLabels[invite.role], invite.expiresAt),
    );
  });

  bot.command('staff', async (ctx) => {
    const user = ctx.appUser;
    if (!user) {
      return;
    }
    const code = (ctx.match ?? '').trim();
    if (!code) {
      await ctx.reply(texts.staffUsage);
      return;
    }

    const updated = await redeemStaffInvite(db, code, user.id);
    await ctx.reply(texts.roleGranted(texts.roleLabels[updated.role]));
  });

  bot.command('revoke', async (ctx) => {
    if (!isAdmin(ctx)) {
      await ctx.reply(texts.adminOnly);
      return;
    }
    const admin = ctx.appUser;
    const raw = (ctx.match ?? '').trim();
    if (!admin || !/^\d+$/.test(raw)) {
      await ctx.reply(texts.revokeUsage);
      return;
    }

    const revoked = await revokeStaffRole(db, Number(raw), admin.id);
    await ctx.reply(texts.roleRevoked(revoked.firstName));
  });

  bot.command('stoplist', async (ctx) => {
    if (!isAdmin(ctx)) {
      await ctx.reply(texts.adminOnly);
      return;
    }
    const categories = await getAdminCategories(db);
    await ctx.reply(texts.stoplistTitle, {
      reply_markup: stoplistCategoriesKeyboard(categories),
    });
  });

  bot.command('price', async (ctx) => {
    if (!isAdmin(ctx)) {
      await ctx.reply(texts.adminOnly);
      return;
    }
    const admin = ctx.appUser;
    const [idRaw, priceRaw] = args(ctx.match);
    if (!admin || !idRaw || !priceRaw || !/^\d+$/.test(idRaw)) {
      await ctx.reply(texts.priceUsage);
      return;
    }

    let price: number;
    try {
      price = parseRub(priceRaw);
    } catch (error) {
      await ctx.reply(error instanceof Error ? error.message : texts.priceUsage);
      return;
    }
    if (price > MAX_ITEM_RUB) {
      await ctx.reply(`Максимум ${MAX_ITEM_RUB} ₽`);
      return;
    }

    const item = await setMenuItemPrice(db, Number(idRaw), price, admin.id);
    await ctx.reply(texts.priceUpdated(item.name, item.priceRub));
  });

  bot.command('close', async (ctx) => {
    if (!isAdmin(ctx)) {
      await ctx.reply(texts.adminOnly);
      return;
    }
    const admin = ctx.appUser;
    const raw = (ctx.match ?? '').trim();
    if (!admin || !/^[1-7]$/.test(raw)) {
      await ctx.reply(texts.closeUsage);
      return;
    }

    const result = await forceCloseSession(db, Number(raw), admin.id);

    for (const telegramId of result.guestTelegramIds) {
      try {
        await ctx.api.sendMessage(telegramId, texts.closeGuestNotice(result.tableNumber));
      } catch (error) {
        logger.warn({ err: error, telegramId }, 'Не удалось уведомить гостя о закрытии стола');
      }
    }

    await ctx.reply(texts.closeDone(result.tableNumber));
    await refreshTablesView(ctx.api, db, logger, ctx.chat?.id);
  });

  // QR-код стола для печати: ведёт на deep-link `?start=tN` (D-22).
  bot.command('qr', async (ctx) => {
    if (!isAdmin(ctx)) {
      await ctx.reply(texts.adminOnly);
      return;
    }
    const raw = (ctx.match ?? '').trim();
    if (!/^[1-7]$/.test(raw)) {
      await ctx.reply(texts.qrUsage);
      return;
    }
    const username = ctx.me.username;
    if (!username) {
      await ctx.reply(texts.qrNoUsername);
      return;
    }

    const table = Number(raw);
    const link = tableDeepLink(username, table);
    const png = await QRCode.toBuffer(link, { type: 'png', width: 640, margin: 2 });

    await ctx.replyWithPhoto(new InputFile(png, `table-${table}.png`), {
      caption: texts.qrCaption(table, link),
    });
  });

  bot.command('audit', async (ctx) => {
    if (!isAdmin(ctx)) {
      await ctx.reply(texts.adminOnly);
      return;
    }
    const raw = (ctx.match ?? '').trim();
    const limit = raw === '' ? 10 : Number(raw);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      await ctx.reply(texts.auditUsage);
      return;
    }

    const entries = await listAuditLog(db, limit);
    await ctx.reply(renderAudit(entries));
  });

  bot.callbackQuery(/^sl:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) {
      return;
    }
    const categoryId = Number(ctx.match?.[1]);
    if (!Number.isInteger(categoryId)) {
      return;
    }

    const items = await getAdminItems(db, categoryId);
    const categories = await getAdminCategories(db);
    const category = categories.find((row) => row.id === categoryId);
    if (!category) {
      await ctx.answerCallbackQuery({ text: texts.staleButton });
      return;
    }

    await ctx.answerCallbackQuery();
    await ctx.editMessageText(texts.stoplistCategoryTitle(category.name), {
      reply_markup: stoplistItemsKeyboard(items),
    });
  });

  bot.callbackQuery(/^sti:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) {
      return;
    }
    const admin = ctx.appUser;
    const itemId = Number(ctx.match?.[1]);
    if (!admin || !Number.isInteger(itemId)) {
      return;
    }

    const item = await getMenuItem(db, itemId);
    if (!item) {
      await ctx.answerCallbackQuery({ text: texts.staleButton });
      return;
    }

    const updated = await setMenuItemActive(db, itemId, !item.isActive, admin.id);
    const items = await getAdminItems(db, item.categoryId);
    const categories = await getAdminCategories(db);
    const category = categories.find((row) => row.id === item.categoryId);

    await ctx.answerCallbackQuery({
      text: updated.isActive ? texts.stoplistShown(updated.name) : texts.stoplistHidden(updated.name),
    });
    if (category) {
      await ctx.editMessageText(texts.stoplistCategoryTitle(category.name), {
        reply_markup: stoplistItemsKeyboard(items),
      });
    }
  });

  bot.callbackQuery('slb', async (ctx) => {
    if (!isAdmin(ctx)) {
      return;
    }
    const categories = await getAdminCategories(db);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(texts.stoplistTitle, {
      reply_markup: stoplistCategoriesKeyboard(categories),
    });
  });
}
