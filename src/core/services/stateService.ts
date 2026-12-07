import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { userStates } from '../../db/schema';

export type UserState = { state: string; payload: Record<string, unknown> };

/** Состояние ввода переживает перезапуск бота (ТЗ 5.5, AC-13). */
export async function getUserState(db: Db, userId: number): Promise<UserState | null> {
  const [row] = await db
    .select({ state: userStates.state, payload: userStates.payload })
    .from(userStates)
    .where(eq(userStates.userId, userId))
    .limit(1);

  if (!row) {
    return null;
  }

  return {
    state: row.state,
    payload: (row.payload ?? {}) as Record<string, unknown>,
  };
}

export async function setUserState(
  db: Db,
  userId: number,
  state: string,
  payload: Record<string, unknown> = {},
): Promise<void> {
  const values = { userId, state, payload, updatedAt: new Date() };
  await db
    .insert(userStates)
    .values(values)
    .onConflictDoUpdate({ target: userStates.userId, set: values });
}

export async function clearUserState(db: Db, userId: number): Promise<void> {
  await db.delete(userStates).where(eq(userStates.userId, userId));
}
