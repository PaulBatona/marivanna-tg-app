import type { Bot } from 'grammy';
import type { Logger } from 'pino';
import { DomainError } from '../../core/errors';
import { getActiveCategories, getActiveItems } from '../../core/services/menuService';
import {
  CANCEL_REASONS,
  addOrderItem,
  cancelOrder,
  confirmOrder,
  getOrderView,
  removeOrderItem,
} from '../../core/services/orderService';
import type { Db } from '../../db/client';
import type { AppContext } from '../context';
import { emptyKeyboard } from '../keyboards/client';
import {
  editOrderKeyboard,
  orderCardKeyboard,
  rejectReasonsKeyboard,
  staffCategoriesKeyboard,
  staffItemsKeyboard,
} from '../keyboards/staff';
import { notifySessionMembers } from '../notify';
import { renderEditOrder, renderOrderCard, texts } from '../texts';

const STAFF_ROLES = new Set(['waiter', 'admin']);

function isStaff(ctx: AppContext): boolean {
  const role = ctx.appUser?.role;
  return role !== undefined && STAFF_ROLES.has(role);
}

async function deny(ctx: AppContext, logger: Logger): Promise<void> {
  logger.warn(
    { userId: ctx.from?.id, data: ctx.callbackQuery?.data },
    'Действие персонала отклонено: нет роли',
  );
  try {
    await ctx.answerCallbackQuery();
  } catch {
    // кнопка могла быть уже отвечена
  }
}

export function registerStaffHandlers(bot: Bot<AppContext>, db: Db, logger: Logger): void {
  bot.callbackQuery(/^oc:(\d+)$/, async (ctx) => {
    if (!isStaff(ctx)) {
      return deny(ctx, logger);
    }
    const staff = ctx.appUser;
    const orderId = Number(ctx.match?.[1]);
    if (!staff || !Number.isInteger(orderId)) {
      return;
    }

    const order = await confirmOrder(db, orderId, staff.id);

    await ctx.answerCallbackQuery({ text: texts.staffConfirmedToast });
    try {
      await ctx.editMessageText(
        texts.staffCardConfirmed(order.id, order.tableNumber, staff.firstName, new Date()),
        { reply_markup: emptyKeyboard() },
      );
    } catch (error) {
      logger.warn({ err: error, orderId: order.id }, 'Не удалось обновить карточку заказа');
    }
    await notifySessionMembers(
      ctx.api,
      db,
      order.sessionId,
      texts.orderConfirmedClient(order.id),
      logger,
    );
  });

  bot.callbackQuery(/^or:(\d+)$/, async (ctx) => {
    if (!isStaff(ctx)) {
      return deny(ctx, logger);
    }
    const orderId = Number(ctx.match?.[1]);
    if (!Number.isInteger(orderId)) {
      return;
    }

    const order = await getOrderView(db, orderId);
    if (!order) {
      throw new DomainError('Заказ не найден');
    }
    if (order.status !== 'pending') {
      throw new DomainError('Уже обработано');
    }

    await ctx.answerCallbackQuery();
    await ctx.editMessageText(`${renderOrderCard(order)}\n\n${texts.rejectPrompt}`, {
      reply_markup: rejectReasonsKeyboard(orderId),
    });
  });

  bot.callbackQuery(/^orr:(\d+):(stock|guest)$/, async (ctx) => {
    if (!isStaff(ctx)) {
      return deny(ctx, logger);
    }
    const staff = ctx.appUser;
    const orderId = Number(ctx.match?.[1]);
    const code = ctx.match?.[2];
    if (!staff || !Number.isInteger(orderId) || (code !== 'stock' && code !== 'guest')) {
      return;
    }

    const reason = CANCEL_REASONS[code];
    const order = await cancelOrder(db, orderId, staff.id, reason);

    await ctx.answerCallbackQuery({ text: texts.staffCancelledToast });
    try {
      await ctx.editMessageText(texts.staffCardCancelled(order.id, order.tableNumber, reason), {
        reply_markup: emptyKeyboard(),
      });
    } catch (error) {
      logger.warn({ err: error, orderId: order.id }, 'Не удалось обновить карточку заказа');
    }
    await notifySessionMembers(
      ctx.api,
      db,
      order.sessionId,
      texts.orderCancelledClient(order.id, reason),
      logger,
    );
  });

  bot.callbackQuery(/^orm:(\d+)$/, async (ctx) => {
    if (!isStaff(ctx)) {
      return deny(ctx, logger);
    }
    const orderId = Number(ctx.match?.[1]);
    if (!Number.isInteger(orderId)) {
      return;
    }

    const order = await getOrderView(db, orderId);
    if (!order) {
      throw new DomainError('Заказ не найден');
    }

    await ctx.answerCallbackQuery();
    await ctx.editMessageText(renderOrderCard(order), {
      reply_markup: orderCardKeyboard(order),
    });
  });

  bot.callbackQuery(/^oe:(\d+)$/, async (ctx) => {
    if (!isStaff(ctx)) {
      return deny(ctx, logger);
    }
    const orderId = Number(ctx.match?.[1]);
    if (!Number.isInteger(orderId)) {
      return;
    }

    const order = await getOrderView(db, orderId);
    if (!order) {
      throw new DomainError('Заказ не найден');
    }
    if (order.status !== 'pending') {
      throw new DomainError('Заказ уже обработан');
    }

    await ctx.answerCallbackQuery();
    await ctx.editMessageText(renderEditOrder(order), {
      reply_markup: editOrderKeyboard(order),
    });
  });

  bot.callbackQuery(/^ox:(\d+)$/, async (ctx) => {
    if (!isStaff(ctx)) {
      return deny(ctx, logger);
    }
    const staff = ctx.appUser;
    const orderItemId = Number(ctx.match?.[1]);
    if (!staff || !Number.isInteger(orderItemId)) {
      return;
    }

    const { order, cancelled } = await removeOrderItem(db, orderItemId, staff.id);

    await ctx.answerCallbackQuery();
    if (cancelled) {
      try {
        await ctx.editMessageText(
          texts.staffCardCancelled(order.id, order.tableNumber, CANCEL_REASONS.removed),
          { reply_markup: emptyKeyboard() },
        );
      } catch (error) {
        logger.warn({ err: error, orderId: order.id }, 'Не удалось обновить карточку заказа');
      }
      await notifySessionMembers(
        ctx.api,
        db,
        order.sessionId,
        texts.orderCancelledClient(order.id, CANCEL_REASONS.removed),
        logger,
      );
      return;
    }

    await ctx.editMessageText(renderEditOrder(order), {
      reply_markup: editOrderKeyboard(order),
    });
  });

  bot.callbackQuery(/^oa:(\d+)$/, async (ctx) => {
    if (!isStaff(ctx)) {
      return deny(ctx, logger);
    }
    const orderId = Number(ctx.match?.[1]);
    if (!Number.isInteger(orderId)) {
      return;
    }

    const categories = await getActiveCategories(db);

    await ctx.answerCallbackQuery();
    await ctx.editMessageText(texts.addItemTitle, {
      reply_markup: staffCategoriesKeyboard(orderId, categories),
    });
  });

  bot.callbackQuery(/^oca:(\d+):(\d+)$/, async (ctx) => {
    if (!isStaff(ctx)) {
      return deny(ctx, logger);
    }
    const orderId = Number(ctx.match?.[1]);
    const categoryId = Number(ctx.match?.[2]);
    if (!Number.isInteger(orderId) || !Number.isInteger(categoryId)) {
      return;
    }

    const items = await getActiveItems(db, categoryId);

    await ctx.answerCallbackQuery();
    await ctx.editMessageText(texts.addItemTitle, {
      reply_markup: staffItemsKeyboard(orderId, items),
    });
  });

  bot.callbackQuery(/^oai:(\d+):(\d+)$/, async (ctx) => {
    if (!isStaff(ctx)) {
      return deny(ctx, logger);
    }
    const staff = ctx.appUser;
    const orderId = Number(ctx.match?.[1]);
    const menuItemId = Number(ctx.match?.[2]);
    if (!staff || !Number.isInteger(orderId) || !Number.isInteger(menuItemId)) {
      return;
    }

    const order = await addOrderItem(db, orderId, menuItemId, staff.id);

    await ctx.answerCallbackQuery({ text: texts.added });
    await ctx.editMessageText(renderEditOrder(order), {
      reply_markup: editOrderKeyboard(order),
    });
  });
}
