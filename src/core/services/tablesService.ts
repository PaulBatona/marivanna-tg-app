import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { bills, orders, tableSessions } from '../../db/schema';
import type { BillStatus } from './billService';
import { getBillSummary } from './billService';
import type { OrderStatus } from './orderService';

export type TableOverviewRow = {
  tableNumber: number;
  sessionId: number | null;
  openedAt: Date | null;
  totalRub: number | null;
  billStatus: BillStatus | null;
};

/** Все 7 столов: открытые сессии с суммой и статусом счёта, пустые — прочерком. */
export async function getTablesOverview(db: Db): Promise<TableOverviewRow[]> {
  const rows = await db
    .select({
      sessionId: tableSessions.id,
      tableNumber: tableSessions.tableNumber,
      openedAt: tableSessions.openedAt,
      totalRub: bills.totalRub,
      billStatus: bills.status,
    })
    .from(tableSessions)
    .leftJoin(bills, eq(bills.sessionId, tableSessions.id))
    .where(eq(tableSessions.status, 'open'));

  const byTable = new Map(rows.map((row) => [row.tableNumber, row]));

  return Array.from({ length: 7 }, (_, index) => {
    const tableNumber = index + 1;
    const row = byTable.get(tableNumber);
    return {
      tableNumber,
      sessionId: row?.sessionId ?? null,
      openedAt: row?.openedAt ?? null,
      totalRub: row?.totalRub ?? null,
      billStatus: row?.billStatus ?? null,
    };
  });
}

export type SessionCard = {
  sessionId: number;
  tableNumber: number;
  openedAt: Date;
  orders: { id: number; status: OrderStatus; totalRub: number; createdAt: Date }[];
  totalRub: number;
  pendingRub: number;
  billId: number | null;
  billStatus: BillStatus | null;
};

/** Карточка сессии (`sv:<sessionId>`): заказы стола, сумма и счёт. */
export async function getSessionCard(db: Db, sessionId: number): Promise<SessionCard | null> {
  const [session] = await db
    .select({
      id: tableSessions.id,
      tableNumber: tableSessions.tableNumber,
      openedAt: tableSessions.openedAt,
    })
    .from(tableSessions)
    .where(and(eq(tableSessions.id, sessionId), eq(tableSessions.status, 'open')))
    .limit(1);

  if (!session) {
    return null;
  }

  const orderRows = await db
    .select({
      id: orders.id,
      status: orders.status,
      totalRub: orders.totalRub,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .where(eq(orders.sessionId, sessionId))
    .orderBy(orders.id);

  const summary = await getBillSummary(db, sessionId);

  return {
    sessionId,
    tableNumber: session.tableNumber,
    openedAt: session.openedAt,
    orders: orderRows,
    totalRub: summary.totalRub,
    pendingRub: summary.pendingRub,
    billId: summary.billId,
    billStatus: summary.status,
  };
}
