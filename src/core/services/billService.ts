import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import {
  bills,
  carts,
  orderItems,
  orders,
  sessionMembers,
  tableSessions,
  users,
} from '../../db/schema';
import { DomainError } from '../errors';
import { closeSessionCalls } from './callService';

export type BillStatus = 'open' | 'payment_requested' | 'paid';

export type BillLine = { name: string; quantity: number; totalRub: number };

export type BillSummary = {
  sessionId: number;
  tableNumber: number;
  billId: number | null;
  status: BillStatus | null;
  totalRub: number;
  pendingCount: number;
  pendingRub: number;
  lines: BillLine[];
};

export type RequestBillOutcome = 'created' | 'reminder' | 'already_requested';

/** Напоминание персоналу о счёте — не чаще одного раза в 2 минуты (ТЗ 7.6). */
const REMINDER_INTERVAL_MS = 2 * 60_000;

/** Сумма счёта считается по подтверждённым позициям, а не по кэшу (ТЗ 6.2). */
async function loadSummary(exec: Db, sessionId: number): Promise<BillSummary> {
  const [session] = await exec
    .select({ tableNumber: tableSessions.tableNumber })
    .from(tableSessions)
    .where(eq(tableSessions.id, sessionId))
    .limit(1);

  if (!session) {
    throw new DomainError('Стол не найден');
  }

  const confirmedRows = await exec
    .select({
      name: orderItems.nameSnapshot,
      quantity: orderItems.quantity,
      priceRub: orderItems.priceRub,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .where(and(eq(orders.sessionId, sessionId), eq(orders.status, 'confirmed')))
    .orderBy(orders.id, orderItems.id);

  const [pending] = await exec
    .select({
      count: sql<number>`count(*)::int`,
      sum: sql<string>`COALESCE(SUM(${orderItems.quantity} * ${orderItems.priceRub}), 0)`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .where(and(eq(orders.sessionId, sessionId), eq(orders.status, 'pending')));

  const [bill] = await exec
    .select({ id: bills.id, status: bills.status })
    .from(bills)
    .where(eq(bills.sessionId, sessionId))
    .limit(1);

  const lines: BillLine[] = confirmedRows.map((row) => ({
    name: row.name,
    quantity: row.quantity,
    totalRub: row.quantity * row.priceRub,
  }));

  return {
    sessionId,
    tableNumber: session.tableNumber,
    billId: bill?.id ?? null,
    status: bill?.status ?? null,
    totalRub: lines.reduce((sum, line) => sum + line.totalRub, 0),
    pendingCount: pending?.count ?? 0,
    pendingRub: Number(pending?.sum ?? 0),
    lines,
  };
}

export async function getBillSummary(db: Db, sessionId: number): Promise<BillSummary> {
  return loadSummary(db, sessionId);
}

/**
 * Запрос счёта клиентом (ТЗ 7.6).
 * Открытый счёт переводится в `payment_requested`, повторный запрос — напоминание.
 */
export async function requestBill(
  db: Db,
  sessionId: number,
  userId: number,
): Promise<{ summary: BillSummary; outcome: RequestBillOutcome }> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const locked = await exec.execute(sql`
      SELECT status FROM table_sessions WHERE id = ${sessionId} FOR UPDATE
    `);
    const session = locked.rows?.[0] as { status: 'open' | 'closed' } | undefined;
    if (!session) {
      throw new DomainError('Стол не найден');
    }
    if (session.status !== 'open') {
      throw new DomainError('Стол уже закрыт');
    }

    const summary = await loadSummary(exec, sessionId);
    if (summary.totalRub === 0 && summary.pendingCount === 0) {
      throw new DomainError('Пока нечего оплачивать');
    }

    const now = new Date();
    let outcome: RequestBillOutcome;

    if (summary.billId === null) {
      const [created] = await exec
        .insert(bills)
        .values({
          sessionId,
          status: 'payment_requested',
          totalRub: summary.totalRub,
          requestedAt: now,
          requestedBy: userId,
        })
        .returning({ id: bills.id });
      if (!created) {
        throw new Error('Не удалось создать счёт');
      }
      summary.billId = created.id;
      summary.status = 'payment_requested';
      outcome = 'created';
    } else if (summary.status === 'paid') {
      throw new DomainError('Счёт уже оплачен');
    } else if (summary.status === 'open') {
      await exec
        .update(bills)
        .set({
          status: 'payment_requested',
          totalRub: summary.totalRub,
          requestedAt: now,
          requestedBy: userId,
        })
        .where(eq(bills.id, summary.billId));
      summary.status = 'payment_requested';
      outcome = 'created';
    } else {
      const [bill] = await exec
        .select({ requestedAt: bills.requestedAt })
        .from(bills)
        .where(eq(bills.id, summary.billId))
        .limit(1);
      const lastRequest = bill?.requestedAt?.getTime() ?? 0;

      if (now.getTime() - lastRequest < REMINDER_INTERVAL_MS) {
        outcome = 'already_requested';
      } else {
        await exec
          .update(bills)
          .set({ requestedAt: now, requestedBy: userId, totalRub: summary.totalRub })
          .where(eq(bills.id, summary.billId));
        outcome = 'reminder';
      }
      summary.status = 'payment_requested';
    }

    return { summary, outcome };
  });
}

/**
 * Оплата счёта официантом (ТЗ 7.8, 4.2): счёт → paid, сессия закрыта,
 * участники отпущены, корзины удалены. Повторный тап — «Уже обработано».
 */
export async function payBill(
  db: Db,
  billId: number,
  staffUserId: number,
): Promise<{ summary: BillSummary; guestTelegramIds: number[] }> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const [bill] = await exec
      .select({ sessionId: bills.sessionId, status: bills.status })
      .from(bills)
      .where(eq(bills.id, billId))
      .limit(1);
    if (!bill) {
      throw new DomainError('Счёт не найден');
    }
    // Повторный тап по уже оплаченному счёту — «Уже обработано» (D-14).
    if (bill.status === 'paid') {
      throw new DomainError('Уже обработано');
    }

    const locked = await exec.execute(sql`
      SELECT status FROM table_sessions WHERE id = ${bill.sessionId} FOR UPDATE
    `);
    const session = locked.rows?.[0] as { status: 'open' | 'closed' } | undefined;
    if (!session) {
      throw new DomainError('Стол не найден');
    }
    if (session.status !== 'open') {
      throw new DomainError('Стол уже закрыт');
    }

    const [updated] = await exec
      .update(bills)
      .set({ status: 'paid', paidAt: new Date(), paidBy: staffUserId })
      .where(and(eq(bills.id, billId), ne(bills.status, 'paid')))
      .returning({ id: bills.id });

    if (!updated) {
      throw new DomainError('Уже обработано');
    }

    const guests = await exec
      .select({ telegramId: users.telegramId })
      .from(sessionMembers)
      .innerJoin(users, eq(sessionMembers.userId, users.id))
      .where(and(eq(sessionMembers.sessionId, bill.sessionId), isNull(sessionMembers.leftAt)));

    const now = new Date();
    await exec
      .update(tableSessions)
      .set({ status: 'closed', closedAt: now, closedBy: staffUserId, closeReason: 'paid' })
      .where(and(eq(tableSessions.id, bill.sessionId), eq(tableSessions.status, 'open')));

    await exec
      .update(sessionMembers)
      .set({ leftAt: now })
      .where(and(eq(sessionMembers.sessionId, bill.sessionId), isNull(sessionMembers.leftAt)));

    await exec.delete(carts).where(eq(carts.sessionId, bill.sessionId));

    // Вызовы закрываются вместе с сессией (ТЗ 7.7).
    await closeSessionCalls(exec, bill.sessionId);

    await exec.execute(sql`
      UPDATE bills SET total_rub = (
        SELECT COALESCE(SUM(oi.quantity * oi.price_rub), 0)
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        WHERE o.session_id = ${bill.sessionId} AND o.status = 'confirmed'
      ) WHERE id = ${billId}
    `);

    const summary = await loadSummary(exec, bill.sessionId);
    return { summary, guestTelegramIds: guests.map((guest) => guest.telegramId) };
  });
}
