import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { orders, sessionMembers, tableSessions } from '../../db/schema';
import { DomainError } from '../errors';

export type SessionRef = { id: number; tableNumber: number };

/** Открытая сессия, в которой гость состоит прямо сейчас. */
export async function findActiveSession(db: Db, userId: number): Promise<SessionRef | null> {
  const [row] = await db
    .select({ id: tableSessions.id, tableNumber: tableSessions.tableNumber })
    .from(sessionMembers)
    .innerJoin(tableSessions, eq(sessionMembers.sessionId, tableSessions.id))
    .where(
      and(
        eq(sessionMembers.userId, userId),
        isNull(sessionMembers.leftAt),
        eq(tableSessions.status, 'open'),
      ),
    )
    .limit(1);

  return row ?? null;
}

/**
 * Вступление гостя в сессию стола (ТЗ 7.2, шаг 4).
 * Одна открытая сессия на стол, гость активен только в одной сессии.
 */
export async function joinTable(
  db: Db,
  userId: number,
  tableNumber: number,
): Promise<{ session: SessionRef; alreadyMember: boolean }> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const current = await findActiveSession(exec, userId);
    if (current && current.tableNumber === tableNumber) {
      return { session: current, alreadyMember: true };
    }

    if (current) {
      const [orderStats] = await exec
        .select({ count: sql<number>`count(*)::int` })
        .from(orders)
        .where(eq(orders.sessionId, current.id));
      if ((orderStats?.count ?? 0) > 0) {
        throw new DomainError('За столом уже есть заказы — смену стола делает официант');
      }

      const [guestStats] = await exec
        .select({ count: sql<number>`count(*)::int` })
        .from(sessionMembers)
        .where(
          and(
            eq(sessionMembers.sessionId, current.id),
            isNull(sessionMembers.leftAt),
            ne(sessionMembers.userId, userId),
          ),
        );
      if ((guestStats?.count ?? 0) > 0) {
        throw new DomainError('За столом есть другие гости — позовите официанта');
      }

      await exec
        .update(sessionMembers)
        .set({ leftAt: new Date() })
        .where(and(eq(sessionMembers.userId, userId), isNull(sessionMembers.leftAt)));
    }

    // Открываем сессию, если её нет: частичный уникальный индекс не даст создать вторую.
    const inserted = await exec.execute(sql`
      INSERT INTO table_sessions (table_number, opened_by)
      VALUES (${tableNumber}, ${userId})
      ON CONFLICT (table_number) WHERE status = 'open' DO NOTHING
      RETURNING id, table_number
    `);

    const created = (inserted.rows?.[0] ?? null) as
      | { id: number | string; table_number: number | string }
      | null;

    let session: SessionRef;

    if (created) {
      session = { id: Number(created.id), tableNumber: Number(created.table_number) };
    } else {
      const [open] = await exec
        .select({ id: tableSessions.id, tableNumber: tableSessions.tableNumber })
        .from(tableSessions)
        .where(
          and(eq(tableSessions.tableNumber, tableNumber), eq(tableSessions.status, 'open')),
        )
        .limit(1);

      if (!open) {
        throw new DomainError('Не удалось открыть стол, попробуйте ещё раз');
      }
      session = open;
    }

    await exec
      .insert(sessionMembers)
      .values({ sessionId: session.id, userId })
      .onConflictDoUpdate({
        target: [sessionMembers.sessionId, sessionMembers.userId],
        set: { leftAt: null },
      });

    return { session, alreadyMember: false };
  });
}
