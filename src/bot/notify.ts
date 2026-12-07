import type { Api } from 'grammy';
import type { Logger } from 'pino';
import { and, eq, isNull } from 'drizzle-orm';
import type { Env } from '../config/env';
import { saveOrderCardMessage } from '../core/services/orderService';
import type { OrderView } from '../core/services/orderService';
import type { Db } from '../db/client';
import { sessionMembers, users } from '../db/schema';
import { orderCardKeyboard } from './keyboards/staff';
import { renderHookahCard, renderOrderCard } from './texts';

export function parseChatId(value: string | undefined): number | null {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    return null;
  }
  const id = Number(trimmed);
  return Number.isSafeInteger(id) ? id : null;
}

/** Карточка заказа в чат персонала и отдельная карточка кальянщику (ТЗ 7.8, 7.10). */
export async function sendOrderCards(options: {
  api: Api;
  db: Db;
  env: Env;
  logger: Logger;
  order: OrderView;
}): Promise<void> {
  const { api, db, env, logger, order } = options;

  const staffChatId = parseChatId(env.STAFF_CHAT_ID);
  if (staffChatId === null) {
    logger.warn({ orderId: order.id }, 'STAFF_CHAT_ID не задан — карточка заказа не отправлена');
  } else {
    try {
      const message = await api.sendMessage(staffChatId, renderOrderCard(order), {
        reply_markup: orderCardKeyboard(order),
      });
      await saveOrderCardMessage(db, order.id, staffChatId, message.message_id);
    } catch (error) {
      logger.error(
        { err: error, orderId: order.id },
        'Не удалось отправить карточку заказа в чат персонала',
      );
    }
  }

  // Чат у официантов и кальянщиков один (STAFF_CHAT_ID): отдельная карточка
  // кальянщику уходит в тот же чат, без второго сообщения официанту.
  const hookahItems = order.items.filter((item) => item.kind === 'hookah');
  if (hookahItems.length > 0 && staffChatId !== null) {
    try {
      await api.sendMessage(staffChatId, renderHookahCard(order));
    } catch (error) {
      logger.error(
        { err: error, orderId: order.id },
        'Не удалось отправить карточку кальянщику',
      );
    }
  }
}

/** Уведомляет гостей, которые сейчас за столом (D-12). */
export async function notifySessionMembers(
  api: Api,
  db: Db,
  sessionId: number,
  message: string,
  logger: Logger,
): Promise<void> {
  const guests = await db
    .select({ telegramId: users.telegramId })
    .from(sessionMembers)
    .innerJoin(users, eq(sessionMembers.userId, users.id))
    .where(and(eq(sessionMembers.sessionId, sessionId), isNull(sessionMembers.leftAt)));

  for (const guest of guests) {
    try {
      await api.sendMessage(guest.telegramId, message);
    } catch (error) {
      logger.warn(
        { err: error, telegramId: guest.telegramId },
        'Не удалось отправить уведомление гостю',
      );
    }
  }
}
