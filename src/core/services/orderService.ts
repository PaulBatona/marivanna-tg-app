import { and, eq, ne, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import {
  auditLog,
  carts,
  menuItems,
  orderItems,
  orders,
  tableSessions,
  users,
} from '../../db/schema';
import { DomainError } from '../errors';
import { MAX_MANUAL_RUB, MAX_ORDER_RUB, formatRub } from '../money';

export type OrderStatus = 'pending' | 'confirmed' | 'cancelled';
export type OrderOrigin = 'client' | 'staff';
export type MenuKind = 'regular' | 'hookah' | 'service';

export type OrderItemView = {
  id: number;
  menuItemId: number;
  name: string;
  kind: MenuKind;
  quantity: number;
  priceRub: number;
  totalRub: number;
  source: OrderOrigin;
};

export type OrderView = {
  id: number;
  sessionId: number;
  tableNumber: number;
  status: OrderStatus;
  origin: OrderOrigin;
  totalRub: number;
  createdAt: Date;
  createdBy: number | null;
  creatorUsername: string | null;
  items: OrderItemView[];
};

export const CANCEL_REASONS = {
  stock: 'нет в наличии',
  guest: 'ошибка гостя',
  removed: 'все позиции удалены',
} as const;

export type CancelReasonCode = keyof typeof CANCEL_REASONS;

async function getOrder(exec: Db, orderId: number): Promise<OrderView | null> {
  const [row] = await exec
    .select({
      id: orders.id,
      sessionId: orders.sessionId,
      tableNumber: tableSessions.tableNumber,
      status: orders.status,
      origin: orders.origin,
      totalRub: orders.totalRub,
      createdAt: orders.createdAt,
      createdBy: orders.createdBy,
      creatorUsername: users.username,
    })
    .from(orders)
    .innerJoin(tableSessions, eq(orders.sessionId, tableSessions.id))
    .leftJoin(users, eq(orders.createdBy, users.id))
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!row) {
    return null;
  }

  const itemRows = await exec
    .select({
      id: orderItems.id,
      menuItemId: orderItems.menuItemId,
      name: orderItems.nameSnapshot,
      kind: menuItems.kind,
      quantity: orderItems.quantity,
      priceRub: orderItems.priceRub,
      source: orderItems.source,
    })
    .from(orderItems)
    .innerJoin(menuItems, eq(orderItems.menuItemId, menuItems.id))
    .where(eq(orderItems.orderId, orderId))
    .orderBy(orderItems.id);

  return {
    ...row,
    items: itemRows.map((item) => ({ ...item, totalRub: item.quantity * item.priceRub })),
  };
}

export async function getOrderView(db: Db, orderId: number): Promise<OrderView | null> {
  return getOrder(db, orderId);
}

export type SessionOrdersView = {
  orders: OrderView[];
  confirmedRub: number;
  pendingCount: number;
  pendingRub: number;
};

/** Заказы сессии для клиента: отменённые не показываем (ТЗ 7.6, D-21). */
export async function getSessionOrders(db: Db, sessionId: number): Promise<SessionOrdersView> {
  const rows = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.sessionId, sessionId), ne(orders.status, 'cancelled')))
    .orderBy(orders.id);

  const views: OrderView[] = [];
  for (const row of rows) {
    const view = await getOrder(db, row.id);
    if (view) {
      views.push(view);
    }
  }

  let confirmedRub = 0;
  let pendingRub = 0;
  let pendingCount = 0;
  for (const view of views) {
    if (view.status === 'confirmed') {
      confirmedRub += view.totalRub;
    } else if (view.status === 'pending') {
      pendingRub += view.totalRub;
      pendingCount += 1;
    }
  }

  return { orders: views, confirmedRub, pendingCount, pendingRub };
}

async function recalcOrderTotal(exec: Db, orderId: number): Promise<number> {
  const result = await exec.execute(sql`
    UPDATE orders
    SET total_rub = COALESCE(
      (SELECT SUM(quantity * price_rub) FROM order_items WHERE order_id = ${orderId}),
      0
    )
    WHERE id = ${orderId}
    RETURNING total_rub
  `);

  const row = result.rows?.[0] as { total_rub: number | string } | undefined;
  return Number(row?.total_rub ?? 0);
}

/** Кэш счёта: сумма только подтверждённых заказов сессии (ТЗ 6.2). */
async function refreshBillTotal(exec: Db, sessionId: number): Promise<void> {
  const result = await exec.execute(sql`
    SELECT COALESCE(SUM(total_rub), 0) AS total
    FROM orders
    WHERE session_id = ${sessionId} AND status = 'confirmed'
  `);
  const row = result.rows?.[0] as { total: number | string } | undefined;
  const total = Number(row?.total ?? 0);

  await exec.execute(sql`
    INSERT INTO bills (session_id, status, total_rub)
    VALUES (${sessionId}, 'open', ${total})
    ON CONFLICT (session_id) DO UPDATE SET total_rub = EXCLUDED.total_rub
    WHERE bills.status <> 'paid'
  `);
}

async function lockSession(exec: Db, sessionId: number): Promise<{ status: 'open' | 'closed' }> {
  const result = await exec.execute(sql`
    SELECT status FROM table_sessions WHERE id = ${sessionId} FOR UPDATE
  `);
  const row = result.rows?.[0] as { status: 'open' | 'closed' } | undefined;
  if (!row) {
    throw new DomainError('Стол не найден');
  }
  return row;
}

async function lockOrder(
  exec: Db,
  orderId: number,
): Promise<{ status: OrderStatus; sessionId: number }> {
  const result = await exec.execute(sql`
    SELECT status, session_id FROM orders WHERE id = ${orderId} FOR UPDATE
  `);
  const row = result.rows?.[0] as
    | { status: OrderStatus; session_id: number | string }
    | undefined;
  if (!row) {
    throw new DomainError('Заказ не найден');
  }
  return { status: row.status, sessionId: Number(row.session_id) };
}

async function getOrderSessionId(exec: Db, orderId: number): Promise<number> {
  const [row] = await exec
    .select({ sessionId: orders.sessionId })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  if (!row) {
    throw new DomainError('Заказ не найден');
  }
  return row.sessionId;
}

/** Мутаций заказа/счёта вне открытой сессии нет (ТЗ 4.2). */
async function ensureSessionOpen(exec: Db, sessionId: number): Promise<void> {
  const session = await lockSession(exec, sessionId);
  if (session.status !== 'open') {
    throw new DomainError('Стол уже закрыт');
  }
}

/**
 * Оформление заказа из корзины сессии (ТЗ 7.5, шаг 3).
 * Неактивные позиции исключаются, цены фиксируются на момент заказа.
 */
export async function createOrderFromCart(
  db: Db,
  sessionId: number,
  userId: number,
): Promise<{ order: OrderView; excluded: string[] }> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const session = await lockSession(exec, sessionId);
    if (session.status !== 'open') {
      throw new DomainError('Стол уже закрыт');
    }

    const rows = await exec
      .select({
        menuItemId: menuItems.id,
        name: menuItems.name,
        quantity: carts.quantity,
        priceRub: menuItems.priceRub,
        kind: menuItems.kind,
        priceType: menuItems.priceType,
        isActive: menuItems.isActive,
        isVisibleToClient: menuItems.isVisibleToClient,
      })
      .from(carts)
      .innerJoin(menuItems, eq(carts.menuItemId, menuItems.id))
      .where(eq(carts.sessionId, sessionId));

    if (rows.length === 0) {
      throw new DomainError('Корзина пуста');
    }

    const usable = rows.filter(
      (row) =>
        row.isActive &&
        row.isVisibleToClient &&
        row.priceType === 'fixed' &&
        row.kind !== 'service',
    );
    const excluded = rows.filter((row) => !usable.includes(row)).map((row) => row.name);

    if (usable.length === 0) {
      throw new DomainError('Все позиции закончились — обновите корзину');
    }

    const totalRub = usable.reduce((sum, row) => sum + row.priceRub * row.quantity, 0);
    if (totalRub > MAX_ORDER_RUB) {
      throw new DomainError(`Сумма заказа не может превышать ${formatRub(MAX_ORDER_RUB)}`);
    }

    const [created] = await exec
      .insert(orders)
      .values({
        sessionId,
        createdBy: userId,
        origin: 'client',
        status: 'pending',
        totalRub,
      })
      .returning({ id: orders.id });

    if (!created) {
      throw new Error('Не удалось создать заказ');
    }

    await exec.insert(orderItems).values(
      usable.map((row) => ({
        orderId: created.id,
        menuItemId: row.menuItemId,
        nameSnapshot: row.name,
        quantity: row.quantity,
        priceRub: row.priceRub,
        source: 'client' as const,
      })),
    );

    await exec.delete(carts).where(eq(carts.sessionId, sessionId));

    const order = await getOrder(exec, created.id);
    if (!order) {
      throw new Error('Заказ не найден после создания');
    }

    return { order, excluded };
  });
}

/** Подтверждение заказа: идемпотентно, при первом подтверждении создаётся счёт. */
export async function confirmOrder(
  db: Db,
  orderId: number,
  staffUserId: number,
): Promise<OrderView> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const sessionId = await getOrderSessionId(exec, orderId);
    await ensureSessionOpen(exec, sessionId);
    await lockOrder(exec, orderId);

    const [updated] = await exec
      .update(orders)
      .set({ status: 'confirmed', confirmedAt: new Date(), confirmedBy: staffUserId })
      .where(and(eq(orders.id, orderId), eq(orders.status, 'pending')))
      .returning({ id: orders.id, sessionId: orders.sessionId });

    if (!updated) {
      throw new DomainError('Уже обработано');
    }

    await recalcOrderTotal(exec, orderId);
    await refreshBillTotal(exec, updated.sessionId);

    const order = await getOrder(exec, orderId);
    if (!order) {
      throw new Error('Заказ не найден после подтверждения');
    }
    return order;
  });
}

/** Отклонение заказа с причиной (только pending). */
export async function cancelOrder(
  db: Db,
  orderId: number,
  staffUserId: number,
  reason: string,
): Promise<OrderView> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const sessionId = await getOrderSessionId(exec, orderId);
    await ensureSessionOpen(exec, sessionId);
    await lockOrder(exec, orderId);

    const [updated] = await exec
      .update(orders)
      .set({
        status: 'cancelled',
        cancelledAt: new Date(),
        cancelledBy: staffUserId,
        cancelReason: reason,
      })
      .where(and(eq(orders.id, orderId), eq(orders.status, 'pending')))
      .returning({ id: orders.id, sessionId: orders.sessionId });

    if (!updated) {
      throw new DomainError('Уже обработано');
    }

    await recalcOrderTotal(exec, orderId);
    await refreshBillTotal(exec, updated.sessionId);

    const order = await getOrder(exec, orderId);
    if (!order) {
      throw new Error('Заказ не найден после отмены');
    }
    return order;
  });
}

/** Удаление позиции заказа официантом; удаление последней позиции отменяет заказ. */
export async function removeOrderItem(
  db: Db,
  orderItemId: number,
  staffUserId: number,
): Promise<{ order: OrderView; cancelled: boolean }> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const [item] = await exec
      .select({ id: orderItems.id, orderId: orderItems.orderId })
      .from(orderItems)
      .where(eq(orderItems.id, orderItemId))
      .limit(1);

    if (!item) {
      throw new DomainError('Позиция уже удалена');
    }

    const sessionId = await getOrderSessionId(exec, item.orderId);
    await ensureSessionOpen(exec, sessionId);

    const locked = await lockOrder(exec, item.orderId);
    if (locked.status !== 'pending') {
      throw new DomainError('Заказ уже обработан');
    }

    await exec.delete(orderItems).where(eq(orderItems.id, orderItemId));
    await recalcOrderTotal(exec, item.orderId);

    const [stats] = await exec
      .select({ count: sql<number>`count(*)::int` })
      .from(orderItems)
      .where(eq(orderItems.orderId, item.orderId));

    let cancelled = false;
    if ((stats?.count ?? 0) === 0) {
      cancelled = true;
      await exec
        .update(orders)
        .set({
          status: 'cancelled',
          cancelledAt: new Date(),
          cancelledBy: staffUserId,
          cancelReason: CANCEL_REASONS.removed,
        })
        .where(and(eq(orders.id, item.orderId), eq(orders.status, 'pending')));
    }

    const order = await getOrder(exec, item.orderId);
    if (!order) {
      throw new Error('Заказ не найден после правки');
    }
    return { order, cancelled };
  });
}

/** Добавление позиции из каталога официантом (служебные — через 7.9). */
export async function addOrderItem(
  db: Db,
  orderId: number,
  menuItemId: number,
  staffUserId: number,
): Promise<OrderView> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const sessionId = await getOrderSessionId(exec, orderId);
    await ensureSessionOpen(exec, sessionId);

    const locked = await lockOrder(exec, orderId);
    if (locked.status !== 'pending') {
      throw new DomainError('Заказ уже обработан');
    }

    const [item] = await exec
      .select()
      .from(menuItems)
      .where(eq(menuItems.id, menuItemId))
      .limit(1);

    if (
      !item ||
      !item.isActive ||
      item.kind === 'service' ||
      item.priceType === 'manual'
    ) {
      throw new DomainError('Позиция недоступна');
    }

    await exec.insert(orderItems).values({
      orderId,
      menuItemId,
      nameSnapshot: item.name,
      quantity: 1,
      priceRub: item.priceRub,
      source: 'staff',
    });

    await recalcOrderTotal(exec, orderId);

    const order = await getOrder(exec, orderId);
    if (!order) {
      throw new Error('Заказ не найден после правки');
    }
    return order;
  });
}

export type ServiceOrderInput = {
  sessionId: number;
  menuItemId: number;
  staffUserId: number;
  /** Для price_type='fixed': количество (часы PS5). */
  quantity?: number;
  /** Для price_type='manual': сумма в рублях (бой посуды). */
  amountRub?: number;
};

/**
 * Служебная позиция: заказ `origin='staff'` сразу `confirmed` (D-6, ТЗ 7.9).
 * Ручная сумма ограничена 20 000 ₽, часы PS5 — 1…12.
 */
export async function createServiceOrder(
  db: Db,
  input: ServiceOrderInput,
): Promise<OrderView> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const session = await lockSession(exec, input.sessionId);
    if (session.status !== 'open') {
      throw new DomainError('Стол уже закрыт');
    }

    const [item] = await exec
      .select()
      .from(menuItems)
      .where(eq(menuItems.id, input.menuItemId))
      .limit(1);

    if (!item || !item.isActive || item.kind !== 'service') {
      throw new DomainError('Позиция недоступна');
    }

    let priceRub: number;
    let quantity: number;

    if (item.priceType === 'manual') {
      const amount = input.amountRub;
      if (amount === undefined || !Number.isSafeInteger(amount)) {
        throw new DomainError('Введите сумму в рублях');
      }
      if (amount < item.minPriceRub) {
        throw new DomainError(`Сумма не может быть меньше ${formatRub(item.minPriceRub)}`);
      }
      if (amount > MAX_MANUAL_RUB) {
        throw new DomainError(`Сумма не может превышать ${formatRub(MAX_MANUAL_RUB)}`);
      }
      priceRub = amount;
      quantity = 1;
    } else {
      const hours = input.quantity ?? 1;
      if (!Number.isInteger(hours) || hours < 1 || hours > 12) {
        throw new DomainError('Количество часов — от 1 до 12');
      }
      priceRub = item.priceRub;
      quantity = hours;
    }

    const totalRub = priceRub * quantity;
    if (totalRub > MAX_ORDER_RUB) {
      throw new DomainError(`Сумма заказа не может превышать ${formatRub(MAX_ORDER_RUB)}`);
    }

    const now = new Date();
    const [created] = await exec
      .insert(orders)
      .values({
        sessionId: input.sessionId,
        createdBy: input.staffUserId,
        origin: 'staff',
        status: 'confirmed',
        totalRub,
        confirmedAt: now,
        confirmedBy: input.staffUserId,
      })
      .returning({ id: orders.id });

    if (!created) {
      throw new Error('Не удалось создать служебный заказ');
    }

    await exec.insert(orderItems).values({
      orderId: created.id,
      menuItemId: item.id,
      nameSnapshot: item.name,
      quantity,
      priceRub,
      source: 'staff',
    });

    await recalcOrderTotal(exec, created.id);
    await refreshBillTotal(exec, input.sessionId);

    await exec.insert(auditLog).values({
      actorId: input.staffUserId,
      action: 'service_item_added',
      entity: 'order',
      entityId: created.id,
      payload: {
        session: input.sessionId,
        item: item.name,
        menu_item_id: item.id,
        quantity,
        amount: totalRub,
      },
    });

    const order = await getOrder(exec, created.id);
    if (!order) {
      throw new Error('Служебный заказ не найден после создания');
    }
    return order;
  });
}

/** Сохраняет ссылку на карточку заказа в чате персонала (ТЗ 7.8). */
export async function saveOrderCardMessage(
  db: Db,
  orderId: number,
  chatId: number,
  messageId: number,
): Promise<void> {
  await db
    .update(orders)
    .set({ staffChatId: chatId, staffMessageId: messageId })
    .where(eq(orders.id, orderId));
}
