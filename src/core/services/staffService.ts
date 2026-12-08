import { randomBytes } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import {
  auditLog,
  menuItems,
  sessionMembers,
  staffInvites,
  tableSessions,
  users,
} from '../../db/schema';
import type { UserRow } from '../types';
import { DomainError } from '../errors';
import { closeSessionCalls } from './callService';

export const STAFF_ROLES = ['waiter', 'hookah_master', 'admin'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export function isStaffRole(value: string): value is StaffRole {
  return (STAFF_ROLES as readonly string[]).includes(value);
}

/** Срок жизни инвайта: `30m`, `24h`, `7d` (ТЗ 7.13). Не больше 30 дней. */
export function parseTtl(raw: string): number | null {
  const match = /^(\d{1,3})([mhd])$/.exec(raw.trim().toLowerCase());
  if (!match) {
    return null;
  }
  const value = Number(match[1]);
  if (!Number.isSafeInteger(value) || value <= 0) {
    return null;
  }
  const factor = match[2] === 'm' ? 60_000 : match[2] === 'h' ? 3_600_000 : 86_400_000;
  const ttl = value * factor;
  return ttl <= 30 * 86_400_000 ? ttl : null;
}

function generateCode(): string {
  return randomBytes(6).toString('base64url');
}

/** Одноразовый инвайт с TTL (ТЗ 7.13). */
export async function createStaffInvite(
  db: Db,
  options: { role: StaffRole; createdBy: number | null; ttlMs: number },
): Promise<{ code: string; role: StaffRole; expiresAt: Date }> {
  const expiresAt = new Date(Date.now() + options.ttlMs);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const code = generateCode();
    try {
      await db.transaction(async (tx) => {
        const exec = tx as unknown as Db;
        await exec.insert(staffInvites).values({
          code,
          role: options.role,
          createdBy: options.createdBy,
          expiresAt,
        });
        await exec.insert(auditLog).values({
          actorId: options.createdBy,
          action: 'staff_invite_created',
          entity: 'staff_invite',
          payload: { role: options.role, expiresAt: expiresAt.toISOString() },
        });
      });
      return { code, role: options.role, expiresAt };
    } catch (error) {
      if (attempt === 2) {
        throw error;
      }
    }
  }

  throw new Error('Не удалось создать инвайт');
}

/** Активация инвайта: код одноразовый, проверяется срок (ТЗ 7.13). */
export async function redeemStaffInvite(
  db: Db,
  rawCode: string,
  userId: number,
): Promise<UserRow> {
  const code = rawCode.trim();

  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const locked = await exec.execute(sql`
      SELECT role, expires_at, used_at FROM staff_invites WHERE code = ${code} FOR UPDATE
    `);
    const invite = locked.rows?.[0] as
      | { role: StaffRole; expires_at: string | Date; used_at: string | Date | null }
      | undefined;

    if (!invite) {
      throw new DomainError('Приглашение не найдено');
    }
    if (invite.used_at) {
      throw new DomainError('Приглашение уже использовано');
    }
    if (new Date(invite.expires_at).getTime() <= Date.now()) {
      throw new DomainError('Приглашение истекло');
    }

    const [user] = await exec.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) {
      throw new DomainError('Пользователь не найден');
    }

    await exec
      .update(staffInvites)
      .set({ usedBy: userId, usedAt: new Date() })
      .where(eq(staffInvites.code, code));

    // Админа инвайт не понижает: роль только повышается.
    const nextRole: StaffRole = user.role === 'admin' ? 'admin' : invite.role;
    const [updated] = await exec
      .update(users)
      .set({ role: nextRole, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();

    if (!updated) {
      throw new Error('Не удалось выдать роль');
    }

    await exec.insert(auditLog).values({
      actorId: userId,
      action: 'role_granted',
      entity: 'user',
      entityId: userId,
      payload: { role: nextRole, previousRole: user.role, invite: code },
    });

    return updated;
  });
}

/** Снятие роли (ТЗ 7.13): пользователь снова клиент, действие в аудите. */
export async function revokeStaffRole(
  db: Db,
  telegramId: number,
  actorId: number,
): Promise<UserRow> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const [user] = await exec
      .select()
      .from(users)
      .where(eq(users.telegramId, telegramId))
      .limit(1);
    if (!user) {
      throw new DomainError('Пользователь не найден: он ещё не писал боту');
    }
    if (user.id === actorId) {
      throw new DomainError('Нельзя снять роль с себя');
    }
    if (user.role === 'client') {
      throw new DomainError('У пользователя уже нет роли');
    }

    const [updated] = await exec
      .update(users)
      .set({ role: 'client', updatedAt: new Date() })
      .where(eq(users.id, user.id))
      .returning();

    if (!updated) {
      throw new Error('Не удалось снять роль');
    }

    await exec.insert(auditLog).values({
      actorId,
      action: 'role_revoked',
      entity: 'user',
      entityId: user.id,
      payload: { previousRole: user.role, telegramId },
    });

    return updated;
  });
}

/** Стоп-лист: включение/выключение позиции (ТЗ 7.13). */
export async function setMenuItemActive(
  db: Db,
  itemId: number,
  isActive: boolean,
  actorId: number,
): Promise<{ id: number; name: string; isActive: boolean }> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const [updated] = await exec
      .update(menuItems)
      .set({ isActive, updatedAt: new Date() })
      .where(eq(menuItems.id, itemId))
      .returning({ id: menuItems.id, name: menuItems.name, isActive: menuItems.isActive });

    if (!updated) {
      throw new DomainError('Позиция не найдена');
    }

    await exec.insert(auditLog).values({
      actorId,
      action: 'menu_item_activity',
      entity: 'menu_item',
      entityId: itemId,
      payload: { isActive, name: updated.name },
    });

    return updated;
  });
}

/** Изменение цены (ТЗ 7.13): целые рубли, старая цена — в аудит. */
export async function setMenuItemPrice(
  db: Db,
  itemId: number,
  priceRub: number,
  actorId: number,
): Promise<{ id: number; name: string; priceRub: number }> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const [current] = await exec
      .select({ name: menuItems.name, priceRub: menuItems.priceRub })
      .from(menuItems)
      .where(eq(menuItems.id, itemId))
      .limit(1);
    if (!current) {
      throw new DomainError('Позиция не найдена');
    }

    const [updated] = await exec
      .update(menuItems)
      .set({ priceRub, updatedAt: new Date() })
      .where(eq(menuItems.id, itemId))
      .returning({ id: menuItems.id, name: menuItems.name, priceRub: menuItems.priceRub });

    if (!updated) {
      throw new Error('Не удалось изменить цену');
    }

    await exec.insert(auditLog).values({
      actorId,
      action: 'menu_item_price',
      entity: 'menu_item',
      entityId: itemId,
      payload: { priceRub, previousPriceRub: current.priceRub },
    });

    return updated;
  });
}

/**
 * Принудительное закрытие стола админом (ТЗ 7.13): сессия закрывается
 * с `close_reason='force'`, счёт помечается оплаченным, вызовы закрываются.
 */
export async function forceCloseSession(
  db: Db,
  tableNumber: number,
  actorId: number,
): Promise<{ sessionId: number; tableNumber: number; guestTelegramIds: number[] }> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const locked = await exec.execute(sql`
      SELECT id FROM table_sessions
      WHERE table_number = ${tableNumber} AND status = 'open'
      FOR UPDATE
    `);
    const row = locked.rows?.[0] as { id: number | string } | undefined;
    if (!row) {
      throw new DomainError('Стол не открыт');
    }
    const sessionId = Number(row.id);

    const guests = await exec
      .select({ telegramId: users.telegramId })
      .from(sessionMembers)
      .innerJoin(users, eq(sessionMembers.userId, users.id))
      .where(sql`${sessionMembers.sessionId} = ${sessionId} AND ${sessionMembers.leftAt} IS NULL`);

    const totals = await exec.execute(sql`
      SELECT COALESCE(SUM(oi.quantity * oi.price_rub), 0)::int AS total
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE o.session_id = ${sessionId} AND o.status = 'confirmed'
    `);
    const total = Number((totals.rows?.[0] as { total: number } | undefined)?.total ?? 0);

    await exec.execute(sql`
      INSERT INTO bills (session_id, status, total_rub, created_at, requested_at, paid_at, paid_by)
      VALUES (${sessionId}, 'paid', ${total}, now(), now(), now(), ${actorId})
      ON CONFLICT (session_id) DO UPDATE
        SET status = 'paid', total_rub = EXCLUDED.total_rub,
            paid_at = now(), paid_by = ${actorId}
    `);

    await closeSessionCalls(exec, sessionId);

    const now = new Date();
    await exec
      .update(tableSessions)
      .set({ status: 'closed', closedAt: now, closedBy: actorId, closeReason: 'force' })
      .where(sql`${tableSessions.id} = ${sessionId} AND ${tableSessions.status} = 'open'`);

    await exec
      .update(sessionMembers)
      .set({ leftAt: now })
      .where(sql`${sessionMembers.sessionId} = ${sessionId} AND ${sessionMembers.leftAt} IS NULL`);

    await exec.execute(sql`DELETE FROM carts WHERE session_id = ${sessionId}`);

    await exec.insert(auditLog).values({
      actorId,
      action: 'session_force_closed',
      entity: 'table_session',
      entityId: sessionId,
      payload: { tableNumber, totalRub: total },
    });

    return {
      sessionId,
      tableNumber,
      guestTelegramIds: guests.map((guest) => guest.telegramId),
    };
  });
}

export type AuditEntry = {
  id: number;
  action: string;
  entity: string;
  entityId: number | null;
  createdAt: Date;
  actorName: string | null;
};

/** Последние записи аудита (ТЗ 7.13). */
export async function listAuditLog(db: Db, limit = 10): Promise<AuditEntry[]> {
  const safeLimit = Math.min(Math.max(limit, 1), 50);
  return db
    .select({
      id: auditLog.id,
      action: auditLog.action,
      entity: auditLog.entity,
      entityId: auditLog.entityId,
      createdAt: auditLog.createdAt,
      actorName: users.firstName,
    })
    .from(auditLog)
    .leftJoin(users, eq(auditLog.actorId, users.id))
    .orderBy(sql`${auditLog.createdAt} DESC, ${auditLog.id} DESC`)
    .limit(safeLimit);
}
