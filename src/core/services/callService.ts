import { and, eq, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../../db/client';
import { staffCalls, tableSessions, users } from '../../db/schema';
import { DomainError } from '../errors';

export type CallType = 'waiter' | 'hookah_master';
export type CallStatus = 'pending' | 'acknowledged' | 'resolved';

export type CallView = {
  id: number;
  sessionId: number;
  tableNumber: number;
  callType: CallType;
  status: CallStatus;
  createdAt: Date;
  acknowledgedAt: Date | null;
  acknowledgedByName: string | null;
  resolvedAt: Date | null;
  resolvedByName: string | null;
};

const ackUser = alias(users, 'ack_user');
const resolvedUser = alias(users, 'resolved_user');

async function loadCall(exec: Db, callId: number): Promise<CallView | null> {
  const [row] = await exec
    .select({
      id: staffCalls.id,
      sessionId: staffCalls.sessionId,
      tableNumber: tableSessions.tableNumber,
      callType: staffCalls.callType,
      status: staffCalls.status,
      createdAt: staffCalls.createdAt,
      acknowledgedAt: staffCalls.acknowledgedAt,
      acknowledgedByName: ackUser.firstName,
      resolvedAt: staffCalls.resolvedAt,
      resolvedByName: resolvedUser.firstName,
    })
    .from(staffCalls)
    .innerJoin(tableSessions, eq(staffCalls.sessionId, tableSessions.id))
    .leftJoin(ackUser, eq(staffCalls.acknowledgedBy, ackUser.id))
    .leftJoin(resolvedUser, eq(staffCalls.resolvedBy, resolvedUser.id))
    .where(eq(staffCalls.id, callId))
    .limit(1);

  return row ?? null;
}

export async function getCallView(db: Db, callId: number): Promise<CallView | null> {
  return loadCall(db, callId);
}

/**
 * Вызов официанта/кальянщика (ТЗ 7.7). Уникальный индекс
 * `one_pending_call_per_type` превращает повторные нажатия в один вызов.
 */
export async function createCall(
  db: Db,
  sessionId: number,
  userId: number,
  callType: CallType,
): Promise<{ call: CallView; created: boolean }> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const [session] = await exec
      .select({ status: tableSessions.status })
      .from(tableSessions)
      .where(eq(tableSessions.id, sessionId))
      .limit(1);
    if (!session) {
      throw new DomainError('Стол не найден');
    }
    if (session.status !== 'open') {
      throw new DomainError('Стол уже закрыт');
    }

    const inserted = await exec.execute(sql`
      INSERT INTO staff_calls (session_id, call_type, created_by)
      VALUES (${sessionId}, ${callType}, ${userId})
      ON CONFLICT (session_id, call_type) WHERE status = 'pending' DO NOTHING
      RETURNING id
    `);
    const created = (inserted.rows?.[0] ?? null) as { id: number | string } | null;

    let callId: number;
    if (created) {
      callId = Number(created.id);
    } else {
      const [existing] = await exec
        .select({ id: staffCalls.id })
        .from(staffCalls)
        .where(
          and(
            eq(staffCalls.sessionId, sessionId),
            eq(staffCalls.callType, callType),
            eq(staffCalls.status, 'pending'),
          ),
        )
        .limit(1);
      if (!existing) {
        throw new DomainError('Не удалось создать вызов');
      }
      callId = existing.id;
    }

    const call = await loadCall(exec, callId);
    if (!call) {
      throw new Error('Вызов не найден после создания');
    }
    return { call, created: created !== null };
  });
}

/** «Принял»: pending → acknowledged, повторный тап — «Уже обработано» (D-14). */
export async function acknowledgeCall(
  db: Db,
  callId: number,
  staffUserId: number,
): Promise<CallView> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const [updated] = await exec
      .update(staffCalls)
      .set({ status: 'acknowledged', acknowledgedAt: new Date(), acknowledgedBy: staffUserId })
      .where(and(eq(staffCalls.id, callId), eq(staffCalls.status, 'pending')))
      .returning({ id: staffCalls.id });

    if (!updated) {
      throw new DomainError('Уже обработано');
    }

    const call = await loadCall(exec, callId);
    if (!call) {
      throw new Error('Вызов не найден после подтверждения');
    }
    return call;
  });
}

/** «Готово»: pending/acknowledged → resolved. */
export async function resolveCall(
  db: Db,
  callId: number,
  staffUserId: number,
): Promise<CallView> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const [updated] = await exec
      .update(staffCalls)
      .set({ status: 'resolved', resolvedAt: new Date(), resolvedBy: staffUserId })
      .where(and(eq(staffCalls.id, callId), ne(staffCalls.status, 'resolved')))
      .returning({ id: staffCalls.id });

    if (!updated) {
      throw new DomainError('Уже обработано');
    }

    const call = await loadCall(exec, callId);
    if (!call) {
      throw new Error('Вызов не найден после закрытия');
    }
    return call;
  });
}

/** Автозакрытие вызовов вместе с сессией (ТЗ 7.7). */
export async function closeSessionCalls(exec: Db, sessionId: number): Promise<number> {
  const rows = await exec
    .update(staffCalls)
    .set({ status: 'resolved', resolvedAt: new Date() })
    .where(and(eq(staffCalls.sessionId, sessionId), ne(staffCalls.status, 'resolved')))
    .returning({ id: staffCalls.id });
  return rows.length;
}

/** Вызовы для ночного джоба: завершает «принятые» старше 2 часов. */
export async function resolveStaleCalls(exec: Db, sessionIds: number[]): Promise<number> {
  const result = await exec.execute(sql`
    UPDATE staff_calls
    SET status = 'resolved', resolved_at = now()
    WHERE status <> 'resolved'
      AND (
        ${sessionIds.length > 0 ? sql`session_id IN (${sql.join(sessionIds.map((id) => sql`${id}`), sql`, `)})` : sql`FALSE`}
        OR (status = 'acknowledged' AND acknowledged_at < now() - interval '2 hours')
      )
    RETURNING id
  `);
  return result.rows?.length ?? 0;
}
