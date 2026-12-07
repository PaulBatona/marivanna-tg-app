import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { users } from '../../db/schema';
import type { UserRow } from '../types';

export type TelegramUserLike = {
  id: number;
  username?: string | undefined;
  first_name: string;
};

/** Upsert пользователя по telegram_id при каждом апдейте (роль не меняется). */
export async function ensureUser(db: Db, from: TelegramUserLike): Promise<UserRow> {
  const values = {
    telegramId: from.id,
    username: from.username ?? null,
    firstName: from.first_name,
    updatedAt: new Date(),
  };

  const [row] = await db
    .insert(users)
    .values(values)
    .onConflictDoUpdate({ target: users.telegramId, set: values })
    .returning();

  if (!row) {
    throw new Error(`Не удалось сохранить пользователя telegram_id=${from.id}`);
  }
  return row;
}

export async function promoteToAdmin(db: Db, userId: number): Promise<UserRow> {
  const [row] = await db
    .update(users)
    .set({ role: 'admin', updatedAt: new Date() })
    .where(eq(users.id, userId))
    .returning();

  if (!row) {
    throw new Error(`Не удалось выдать роль admin пользователю id=${userId}`);
  }
  return row;
}

export async function findUserById(db: Db, id: number): Promise<UserRow | null> {
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row ?? null;
}
