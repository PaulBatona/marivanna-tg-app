import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { DomainError } from '../src/core/errors';
import { addItem, changeQuantity, clearCart, getCart, moveCart } from '../src/core/services/cartService';
import { findActiveSession, joinTable } from '../src/core/services/sessionService';
import { ensureUser } from '../src/core/services/userService';
import { createDb } from '../src/db/client';
import {
  cancelOrder,
  confirmOrder,
  createOrderFromCart,
  createServiceOrder,
  removeOrderItem,
} from '../src/core/services/orderService';
import { getBillSummary, payBill, requestBill } from '../src/core/services/billService';
import { getVisibleCategories, getVisibleItems } from '../src/core/services/menuService';
import {
  acknowledgeCall,
  createCall,
  resolveCall,
} from '../src/core/services/callService';
import {
  createStaffInvite,
  forceCloseSession,
  listAuditLog,
  redeemStaffInvite,
  revokeStaffRole,
  setMenuItemActive,
  setMenuItemPrice,
} from '../src/core/services/staffService';
import { runCleanup } from '../src/jobs/cleanup';
import {
  auditLog,
  bills,
  carts,
  menuCategories,
  menuItems,
  orders,
  sessionMembers,
  staffCalls,
  tableSessions,
  users,
} from '../src/db/schema';

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)('сессии стола и корзина (PostgreSQL)', () => {
  const { pool, db } = createDb(databaseUrl ?? '');
  const runId = Date.now();
  let categoryId = 0;
  let teaId = 0;
  let hookahId = 0;
  let serviceId = 0;
  let ps5Id = 0;
  let telegramId = 900_000_000;

  beforeAll(async () => {
    const [category] = await db
      .insert(menuCategories)
      .values({ code: `test-${runId}`, name: 'Тест', sortOrder: 999 })
      .returning({ id: menuCategories.id });

    if (!category) {
      throw new Error('не удалось создать тестовую категорию');
    }
    categoryId = category.id;

    const items = await db
      .insert(menuItems)
      .values([
        { categoryId, name: 'Чай тест', priceRub: 400, sortOrder: 10 },
        { categoryId, name: 'Кальян тест', priceRub: 1450, kind: 'hookah', sortOrder: 20 },
        {
          categoryId,
          name: 'Бой тест',
          priceRub: 0,
          kind: 'service',
          priceType: 'manual',
          isVisibleToClient: false,
          sortOrder: 30,
        },
        {
          categoryId,
          name: 'PS5 тест (час)',
          priceRub: 300,
          kind: 'service',
          isVisibleToClient: false,
          sortOrder: 40,
        },
      ])
      .returning({ id: menuItems.id, name: menuItems.name });

    teaId = items.find((item) => item.name === 'Чай тест')?.id ?? 0;
    hookahId = items.find((item) => item.name === 'Кальян тест')?.id ?? 0;
    serviceId = items.find((item) => item.name === 'Бой тест')?.id ?? 0;
    ps5Id = items.find((item) => item.name === 'PS5 тест (час)')?.id ?? 0;
  });

  beforeEach(async () => {
    await db.execute(sql`
      TRUNCATE TABLE carts, session_members, orders, order_items, staff_calls,
        bills, table_sessions, user_states, users RESTART IDENTITY CASCADE
    `);
  });

  afterAll(async () => {
    await db.execute(sql`
      TRUNCATE TABLE carts, session_members, orders, order_items, staff_calls,
        bills, table_sessions, user_states, users RESTART IDENTITY CASCADE
    `);
    await db.delete(menuItems).where(eq(menuItems.categoryId, categoryId));
    await db.delete(menuCategories).where(eq(menuCategories.id, categoryId));
    await pool.end();
  });

  async function makeUser() {
    telegramId += 1;
    return ensureUser(db, {
      id: telegramId,
      username: `test${telegramId}`,
      first_name: 'Тест',
    });
  }

  it('два гостя выбирают один стол — одна открытая сессия', async () => {
    const guestA = await makeUser();
    const guestB = await makeUser();

    const first = await joinTable(db, guestA.id, 3);
    const second = await joinTable(db, guestB.id, 3);

    expect(second.session.id).toBe(first.session.id);
    expect(second.session.tableNumber).toBe(3);

    const members = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(sessionMembers)
      .where(and(eq(sessionMembers.sessionId, first.session.id), isNull(sessionMembers.leftAt)));

    expect(members[0]?.count).toBe(2);
  });

  it('повторный выбор того же стола не создаёт вторую сессию', async () => {
    const guest = await makeUser();

    const first = await joinTable(db, guest.id, 2);
    const again = await joinTable(db, guest.id, 2);

    expect(again.session.id).toBe(first.session.id);
    expect(again.alreadyMember).toBe(true);

    const sessions = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(sql`table_sessions`)
      .where(sql`table_number = 2 AND status = 'open'`);
    expect(sessions[0]?.count).toBe(1);
  });

  it('корзина общая на стол: второй гость видит позиции первого', async () => {
    const guestA = await makeUser();
    const guestB = await makeUser();

    const { session } = await joinTable(db, guestA.id, 4);
    await joinTable(db, guestB.id, 4);

    await addItem(db, session.id, guestA.id, teaId);
    await addItem(db, session.id, guestB.id, hookahId);

    const cart = await getCart(db, session.id);
    expect(cart.linesCount).toBe(2);
    expect(cart.totalRub).toBe(1850);
  });

  it('максимум 20 штук одной позиции', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 1);

    for (let i = 0; i < 20; i += 1) {
      await addItem(db, session.id, guest.id, teaId);
    }
    await expect(addItem(db, session.id, guest.id, teaId)).rejects.toBeInstanceOf(DomainError);

    const cart = await getCart(db, session.id);
    expect(cart.lines[0]?.quantity).toBe(20);
  });

  it('уменьшение количества с 1 удаляет строку', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 1);

    await addItem(db, session.id, guest.id, teaId);
    await addItem(db, session.id, guest.id, teaId);
    let cart = await changeQuantity(db, session.id, guest.id, teaId, -1);
    expect(cart.lines[0]?.quantity).toBe(1);

    cart = await changeQuantity(db, session.id, guest.id, teaId, -1);
    expect(cart.lines).toHaveLength(0);
    expect(cart.totalRub).toBe(0);
  });

  it('служебную позицию клиент добавить не может', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 1);

    await expect(addItem(db, session.id, guest.id, serviceId)).rejects.toBeInstanceOf(DomainError);
  });

  it('позиция из стоп-листа не добавляется', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 1);

    await db.update(menuItems).set({ isActive: false }).where(eq(menuItems.id, teaId));
    try {
      await expect(addItem(db, session.id, guest.id, teaId)).rejects.toBeInstanceOf(DomainError);
    } finally {
      await db.update(menuItems).set({ isActive: true }).where(eq(menuItems.id, teaId));
    }
  });

  it('смена стола запрещена, если в сессии есть заказы', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 5);

    await db.insert(orders).values({
      sessionId: session.id,
      createdBy: guest.id,
      status: 'pending',
      totalRub: 0,
    });

    await expect(joinTable(db, guest.id, 6)).rejects.toBeInstanceOf(DomainError);
    expect(await findActiveSession(db, guest.id)).toMatchObject({ tableNumber: 5 });
  });

  it('смена стола без заказов переносит гостя', async () => {
    const guest = await makeUser();
    const first = await joinTable(db, guest.id, 6);

    await joinTable(db, guest.id, 7);

    const active = await findActiveSession(db, guest.id);
    expect(active?.tableNumber).toBe(7);

    const leftovers = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(sessionMembers)
      .where(
        and(eq(sessionMembers.sessionId, first.session.id), isNull(sessionMembers.leftAt)),
      );
    expect(leftovers[0]?.count).toBe(0);
  });

  it('переносит корзину при смене стола', async () => {
    const guest = await makeUser();
    const first = await joinTable(db, guest.id, 1);
    await addItem(db, first.session.id, guest.id, teaId);

    const { session: second } = await joinTable(db, guest.id, 2);
    await moveCart(db, first.session.id, second.id);

    expect((await getCart(db, first.session.id)).linesCount).toBe(0);
    expect((await getCart(db, second.id)).totalRub).toBe(400);
  });

  it('подтверждение заказа создаёт счёт и идемпотентно', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 3);
    await addItem(db, session.id, guest.id, teaId);

    const { order } = await createOrderFromCart(db, session.id, guest.id);
    expect(order.totalRub).toBe(400);
    expect(order.items).toHaveLength(1);

    const confirmed = await confirmOrder(db, order.id, guest.id);
    expect(confirmed.status).toBe('confirmed');

    const [bill] = await db.select().from(bills);
    expect(bill?.totalRub).toBe(400);

    await expect(confirmOrder(db, order.id, guest.id)).rejects.toBeInstanceOf(DomainError);
  });

  it('правка заказа пересчитывает сумму, удаление последней позиции отменяет заказ', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 2);
    await addItem(db, session.id, guest.id, teaId);
    await addItem(db, session.id, guest.id, hookahId);

    const { order } = await createOrderFromCart(db, session.id, guest.id);
    expect(order.items).toHaveLength(2);

    const first = order.items[0];
    if (!first) {
      throw new Error('в заказе нет позиций');
    }

    const { order: edited, cancelled } = await removeOrderItem(db, first.id, guest.id);
    expect(cancelled).toBe(false);
    expect(edited.totalRub).toBe(1850 - first.totalRub);

    const last = edited.items[0];
    if (!last) {
      throw new Error('в заказе не осталось позиций');
    }

    const result = await removeOrderItem(db, last.id, guest.id);
    expect(result.cancelled).toBe(true);
    expect(result.order.status).toBe('cancelled');
  });

  it('отмена заказа фиксирует причину', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 4);
    await addItem(db, session.id, guest.id, hookahId);

    const { order } = await createOrderFromCart(db, session.id, guest.id);
    const cancelled = await cancelOrder(db, order.id, guest.id, 'нет в наличии');

    expect(cancelled.status).toBe('cancelled');
    expect(await db.select().from(orders)).toHaveLength(1);
  });

  it('очистка корзины удаляет все строки сессии', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 2);
    await addItem(db, session.id, guest.id, teaId);
    await addItem(db, session.id, guest.id, hookahId);

    await clearCart(db, session.id);

    const cart = await getCart(db, session.id);
    expect(cart.linesCount).toBe(0);
    expect(cart.totalRub).toBe(0);
  });

  it('запрос счёта: детализация, напоминание не чаще раза в 2 минуты', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 3);
    await addItem(db, session.id, guest.id, teaId);

    const { order } = await createOrderFromCart(db, session.id, guest.id);
    await confirmOrder(db, order.id, guest.id);

    const first = await requestBill(db, session.id, guest.id);
    expect(first.outcome).toBe('created');
    expect(first.summary.status).toBe('payment_requested');
    expect(first.summary.totalRub).toBe(400);
    expect(first.summary.lines).toHaveLength(1);

    const second = await requestBill(db, session.id, guest.id);
    expect(second.outcome).toBe('already_requested');

    await db.execute(sql`
      UPDATE bills SET requested_at = now() - interval '5 minutes' WHERE session_id = ${session.id}
    `);
    const third = await requestBill(db, session.id, guest.id);
    expect(third.outcome).toBe('reminder');
    expect(third.summary.billId).toBe(first.summary.billId);
  });

  it('пустой стол не выставляет счёт', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 1);

    await expect(requestBill(db, session.id, guest.id)).rejects.toBeInstanceOf(DomainError);
  });

  it('оплата счёта закрывает сессию, очищает корзину и отпускает гостей', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 5);
    await addItem(db, session.id, guest.id, teaId);

    const { order } = await createOrderFromCart(db, session.id, guest.id);
    await confirmOrder(db, order.id, guest.id);
    const { summary } = await requestBill(db, session.id, guest.id);
    if (summary.billId === null) {
      throw new Error('счёт не создан');
    }

    await addItem(db, session.id, guest.id, hookahId);

    const paid = await payBill(db, summary.billId, guest.id);
    expect(paid.summary.status).toBe('paid');
    expect(paid.guestTelegramIds).toEqual([guest.telegramId]);

    const [sessionRow] = await db
      .select()
      .from(tableSessions)
      .where(eq(tableSessions.id, session.id));
    expect(sessionRow?.status).toBe('closed');
    expect(sessionRow?.closeReason).toBe('paid');

    expect((await getCart(db, session.id)).linesCount).toBe(0);
    expect(await findActiveSession(db, guest.id)).toBeNull();

    await expect(payBill(db, summary.billId, guest.id)).rejects.toBeInstanceOf(DomainError);
  });

  it('после оплаты счёта заказ нельзя подтвердить', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 6);
    await addItem(db, session.id, guest.id, teaId);

    const first = await createOrderFromCart(db, session.id, guest.id);
    await confirmOrder(db, first.order.id, guest.id);

    await addItem(db, session.id, guest.id, hookahId);
    const second = await createOrderFromCart(db, session.id, guest.id);

    const { summary } = await requestBill(db, session.id, guest.id);
    if (summary.billId === null) {
      throw new Error('счёт не создан');
    }
    await payBill(db, summary.billId, guest.id);

    await expect(confirmOrder(db, second.order.id, guest.id)).rejects.toBeInstanceOf(DomainError);
  });

  it('AC-02: после оплаты новый гость получает новую сессию без старых позиций', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 6);
    await addItem(db, session.id, guest.id, teaId);
    const first = await createOrderFromCart(db, session.id, guest.id);
    await confirmOrder(db, first.order.id, guest.id);

    const { summary } = await requestBill(db, session.id, guest.id);
    if (summary.billId === null) {
      throw new Error('счёт не создан');
    }
    await payBill(db, summary.billId, guest.id);

    const nextGuest = await makeUser();
    const next = await joinTable(db, nextGuest.id, 6);
    expect(next.session.id).not.toBe(session.id);

    const fresh = await getBillSummary(db, next.session.id);
    expect(fresh.totalRub).toBe(0);
    expect(fresh.pendingCount).toBe(0);
    expect(fresh.lines).toHaveLength(0);
  });

  it('AC-03: клиенту не видны служебные и скрытые позиции', async () => {
    const hiddenName = `Скрытая ${runId}`;
    const [hidden] = await db
      .insert(menuItems)
      .values({
        categoryId,
        name: hiddenName,
        priceRub: 100,
        sortOrder: 5,
        isVisibleToClient: false,
      })
      .returning({ id: menuItems.id });

    const names = (await getVisibleItems(db, categoryId)).map((item) => item.name);
    expect(names).toContain('Чай тест');
    expect(names).not.toContain('Бой тест');
    expect(names).not.toContain('PS5 тест (час)');
    expect(names).not.toContain(hiddenName);

    const categories = await getVisibleCategories(db);
    expect(categories.find((category) => category.id === categoryId)?.itemsCount).toBe(
      names.length,
    );

    if (hidden) {
      await db.delete(menuItems).where(eq(menuItems.id, hidden.id));
    }
  });

  it('AC-08: счёт считает только подтверждённое, ожидающее — отдельной строкой', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 2);

    await addItem(db, session.id, guest.id, teaId);
    const confirmed = await createOrderFromCart(db, session.id, guest.id);
    await confirmOrder(db, confirmed.order.id, guest.id);

    await addItem(db, session.id, guest.id, hookahId);
    await createOrderFromCart(db, session.id, guest.id);

    const summary = await getBillSummary(db, session.id);
    expect(summary.totalRub).toBe(400);
    expect(summary.lines).toHaveLength(1);
    expect(summary.lines[0]).toMatchObject({ name: 'Чай тест', quantity: 1, totalRub: 400 });
    expect(summary.pendingCount).toBe(1);
    expect(summary.pendingRub).toBe(1450);
  });

  it('бой посуды создаёт подтверждённый служебный заказ и попадает в счёт', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 4);

    const order = await createServiceOrder(db, {
      sessionId: session.id,
      menuItemId: serviceId,
      staffUserId: guest.id,
      amountRub: 1500,
    });

    expect(order.origin).toBe('staff');
    expect(order.status).toBe('confirmed');
    expect(order.totalRub).toBe(1500);
    expect(order.items[0]?.source).toBe('staff');

    const summary = await getBillSummary(db, session.id);
    expect(summary.totalRub).toBe(1500);

    const audit = await db.select().from(auditLog);
    expect(audit).toHaveLength(1);
    expect(audit[0]?.action).toBe('service_item_added');
  });

  it('PS5 за 2 часа стоит 600 ₽', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 2);

    const order = await createServiceOrder(db, {
      sessionId: session.id,
      menuItemId: ps5Id,
      staffUserId: guest.id,
      quantity: 2,
    });

    expect(order.totalRub).toBe(600);
    expect(order.items[0]?.quantity).toBe(2);
  });

  it('ручная сумма боя посуды ограничена 20 000 ₽', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 7);

    await expect(
      createServiceOrder(db, {
        sessionId: session.id,
        menuItemId: serviceId,
        staffUserId: guest.id,
        amountRub: 20_001,
      }),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it('повторный вызов не создаёт дубль, «Принял» и «Готово» идемпотентны', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 1);

    const first = await createCall(db, session.id, guest.id, 'waiter');
    const second = await createCall(db, session.id, guest.id, 'waiter');

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.call.id).toBe(first.call.id);

    const accepted = await acknowledgeCall(db, first.call.id, guest.id);
    expect(accepted.status).toBe('acknowledged');
    await expect(acknowledgeCall(db, first.call.id, guest.id)).rejects.toBeInstanceOf(DomainError);

    const done = await resolveCall(db, first.call.id, guest.id);
    expect(done.status).toBe('resolved');
    await expect(resolveCall(db, first.call.id, guest.id)).rejects.toBeInstanceOf(DomainError);
  });

  it('вызов закрывается вместе с сессией при оплате счёта', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 2);
    await addItem(db, session.id, guest.id, teaId);
    await createOrderFromCart(db, session.id, guest.id);
    await db.update(orders).set({ status: 'confirmed' }).where(eq(orders.sessionId, session.id));
    await createCall(db, session.id, guest.id, 'hookah_master');

    const { summary } = await requestBill(db, session.id, guest.id);
    if (summary.billId === null) {
      throw new Error('счёт не создан');
    }
    await payBill(db, summary.billId, guest.id);

    const calls = await db.select().from(staffCalls).where(eq(staffCalls.sessionId, session.id));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.status).toBe('resolved');
  });

  it('инвайт одноразовый: роль выдаётся и код больше не работает', async () => {
    const guest = await makeUser();
    const invite = await createStaffInvite(db, {
      role: 'waiter',
      createdBy: guest.id,
      ttlMs: 60 * 60_000,
    });

    const updated = await redeemStaffInvite(db, invite.code, guest.id);
    expect(updated.role).toBe('waiter');

    const audit = await db.select().from(auditLog);
    expect(audit.map((row) => row.action)).toEqual(
      expect.arrayContaining(['staff_invite_created', 'role_granted']),
    );

    const another = await makeUser();
    await expect(redeemStaffInvite(db, invite.code, another.id)).rejects.toBeInstanceOf(
      DomainError,
    );
  });

  it('истёкший инвайт не выдаёт роль', async () => {
    const guest = await makeUser();
    const invite = await createStaffInvite(db, {
      role: 'hookah_master',
      createdBy: guest.id,
      ttlMs: -1000,
    });

    await expect(redeemStaffInvite(db, invite.code, guest.id)).rejects.toBeInstanceOf(DomainError);
  });

  it('/revoke возвращает клиента и не даёт снять роль с себя', async () => {
    const admin = await makeUser();
    const waiter = await makeUser();
    await db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.id));
    await db.update(users).set({ role: 'waiter' }).where(eq(users.id, waiter.id));

    const revoked = await revokeStaffRole(db, waiter.telegramId, admin.id);
    expect(revoked.role).toBe('client');

    await expect(revokeStaffRole(db, admin.telegramId, admin.id)).rejects.toBeInstanceOf(
      DomainError,
    );
  });

  it('стоп-лист скрывает позицию, цена меняется и оба действия в аудите', async () => {
    const guest = await makeUser();

    const hidden = await setMenuItemActive(db, teaId, false, guest.id);
    expect(hidden.isActive).toBe(false);

    const price = await setMenuItemPrice(db, teaId, 500, guest.id);
    expect(price.priceRub).toBe(500);

    const entries = await listAuditLog(db, 10);
    expect(entries.map((entry) => entry.action)).toEqual(
      expect.arrayContaining(['menu_item_activity', 'menu_item_price']),
    );

    await setMenuItemActive(db, teaId, true, guest.id);
    await setMenuItemPrice(db, teaId, 400, guest.id);
  });

  it('/close принудительно закрывает стол и помечает счёт оплаченным', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 3);
    await addItem(db, session.id, guest.id, hookahId);
    const order = await createOrderFromCart(db, session.id, guest.id);
    await confirmOrder(db, order.order.id, guest.id);

    const closed = await forceCloseSession(db, 3, guest.id);
    expect(closed.guestTelegramIds).toEqual([guest.telegramId]);

    const [sessionRow] = await db
      .select()
      .from(tableSessions)
      .where(eq(tableSessions.id, session.id));
    expect(sessionRow?.status).toBe('closed');
    expect(sessionRow?.closeReason).toBe('force');

    const [bill] = await db.select().from(bills).where(eq(bills.sessionId, session.id));
    expect(bill?.status).toBe('paid');
    expect(bill?.totalRub).toBe(1450);

    expect(await findActiveSession(db, guest.id)).toBeNull();
    await expect(forceCloseSession(db, 3, guest.id)).rejects.toBeInstanceOf(DomainError);
  });

  it('ночной джоб закрывает сессии старше 12 часов и чистит вызовы', async () => {
    const guest = await makeUser();
    const { session } = await joinTable(db, guest.id, 5);
    await addItem(db, session.id, guest.id, teaId);
    await createCall(db, session.id, guest.id, 'waiter');

    const old = new Date(Date.now() - 13 * 60 * 60_000);
    await db.update(tableSessions).set({ openedAt: old }).where(eq(tableSessions.id, session.id));

    const result = await runCleanup(db);
    expect(result.closedSessions).toBe(1);
    expect(result.resolvedCalls).toBe(1);

    const [sessionRow] = await db
      .select()
      .from(tableSessions)
      .where(eq(tableSessions.id, session.id));
    expect(sessionRow?.status).toBe('closed');
    expect(sessionRow?.closeReason).toBe('auto');
    expect(await findActiveSession(db, guest.id)).toBeNull();
    expect(await db.select().from(carts).where(eq(carts.sessionId, session.id))).toHaveLength(0);
  });

  it('аудит отдаёт последние записи первыми', async () => {
    const guest = await makeUser();

    await setMenuItemPrice(db, teaId, 410, guest.id);
    await setMenuItemPrice(db, teaId, 420, guest.id);

    const entries = await listAuditLog(db, 2);
    expect(entries).toHaveLength(2);
    expect(entries[0]?.id).toBeGreaterThan(entries[1]?.id ?? 0);

    await setMenuItemPrice(db, teaId, 400, guest.id);
  });
});
