import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { carts, menuItems } from '../../db/schema';
import { DomainError } from '../errors';
import { MAX_ORDER_RUB, formatRub } from '../money';
import { getMenuItem } from './menuService';

export const CART_LIMITS = {
  maxLines: 30,
  maxQtyPerItem: 20,
  maxTotalRub: MAX_ORDER_RUB,
} as const;

export type CartLine = {
  itemId: number;
  name: string;
  priceRub: number;
  quantity: number;
  totalRub: number;
};

export type Cart = { lines: CartLine[]; totalRub: number; linesCount: number };

/** Корзина одна на сессию стола (D-3), а не на пользователя. */
export async function getCart(db: Db, sessionId: number): Promise<Cart> {
  const rows = await db
    .select({
      itemId: menuItems.id,
      name: menuItems.name,
      priceRub: menuItems.priceRub,
      quantity: carts.quantity,
    })
    .from(carts)
    .innerJoin(menuItems, eq(carts.menuItemId, menuItems.id))
    .where(eq(carts.sessionId, sessionId))
    // Стабильный порядок добавления: строки корзины не должны перескакивать,
    // иначе кнопки ➖/➕ под списком меняют адресата после каждого нажатия.
    .orderBy(carts.id);

  const lines = rows.map((row) => ({
    ...row,
    totalRub: row.priceRub * row.quantity,
  }));

  return {
    lines,
    totalRub: lines.reduce((sum, line) => sum + line.totalRub, 0),
    linesCount: lines.length,
  };
}

export async function addItem(
  db: Db,
  sessionId: number,
  userId: number,
  itemId: number,
): Promise<Cart> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const item = await getMenuItem(exec, itemId);
    if (!item || !item.isActive || !item.isVisibleToClient) {
      throw new DomainError('Позиция недоступна');
    }
    if (item.priceType === 'manual') {
      throw new DomainError('Эту позицию добавляет официант');
    }

    const [existing] = await exec
      .select({ id: carts.id, quantity: carts.quantity })
      .from(carts)
      .where(and(eq(carts.sessionId, sessionId), eq(carts.menuItemId, itemId)))
      .limit(1);

    if (existing) {
      const quantity = existing.quantity + 1;
      if (quantity > CART_LIMITS.maxQtyPerItem) {
        throw new DomainError(`Максимум ${CART_LIMITS.maxQtyPerItem} шт. одной позиции`);
      }
      await exec
        .update(carts)
        .set({ quantity, updatedBy: userId, updatedAt: new Date() })
        .where(eq(carts.id, existing.id));
    } else {
      const [stats] = await exec
        .select({ count: sql<number>`count(*)::int` })
        .from(carts)
        .where(eq(carts.sessionId, sessionId));

      if ((stats?.count ?? 0) >= CART_LIMITS.maxLines) {
        throw new DomainError(`В корзине не может быть больше ${CART_LIMITS.maxLines} позиций`);
      }

      await exec.insert(carts).values({
        sessionId,
        menuItemId: itemId,
        quantity: 1,
        updatedBy: userId,
      });
    }

    const cart = await getCart(exec, sessionId);
    if (cart.totalRub > CART_LIMITS.maxTotalRub) {
      throw new DomainError(
        `Сумма заказа не может превышать ${formatRub(CART_LIMITS.maxTotalRub)}`,
      );
    }
    return cart;
  });
}

/** Изменяет количество на строку корзины. Уменьшение с 1 удаляет строку. */
export async function changeQuantity(
  db: Db,
  sessionId: number,
  userId: number,
  itemId: number,
  delta: 1 | -1,
): Promise<Cart> {
  if (delta === 1) {
    return addItem(db, sessionId, userId, itemId);
  }

  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const [existing] = await exec
      .select({ id: carts.id, quantity: carts.quantity })
      .from(carts)
      .where(and(eq(carts.sessionId, sessionId), eq(carts.menuItemId, itemId)))
      .limit(1);

    if (!existing) {
      return getCart(exec, sessionId);
    }

    if (existing.quantity <= 1) {
      await exec.delete(carts).where(eq(carts.id, existing.id));
    } else {
      await exec
        .update(carts)
        .set({ quantity: existing.quantity - 1, updatedBy: userId, updatedAt: new Date() })
        .where(eq(carts.id, existing.id));
    }

    return getCart(exec, sessionId);
  });
}

export async function clearCart(db: Db, sessionId: number): Promise<void> {
  await db.delete(carts).where(eq(carts.sessionId, sessionId));
}

/** Переносит корзину при смене стола (ТЗ 4.1, 7.5). */
export async function moveCart(
  db: Db,
  fromSessionId: number,
  toSessionId: number,
): Promise<void> {
  if (fromSessionId === toSessionId) {
    return;
  }

  await db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const rows = await exec
      .select()
      .from(carts)
      .where(eq(carts.sessionId, fromSessionId));

    for (const row of rows) {
      await exec
        .insert(carts)
        .values({
          sessionId: toSessionId,
          menuItemId: row.menuItemId,
          quantity: row.quantity,
          updatedBy: row.updatedBy,
        })
        .onConflictDoUpdate({
          target: [carts.sessionId, carts.menuItemId],
          set: {
            quantity: sql`LEAST(${carts.quantity} + ${row.quantity}, ${CART_LIMITS.maxQtyPerItem})`,
            updatedAt: new Date(),
          },
        });
    }

    await exec.delete(carts).where(eq(carts.sessionId, fromSessionId));
  });
}
