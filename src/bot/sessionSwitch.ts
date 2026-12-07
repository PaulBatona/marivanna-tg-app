import { moveCart } from '../core/services/cartService';
import type { SessionRef } from '../core/services/sessionService';
import { joinTable } from '../core/services/sessionService';
import type { Db } from '../db/client';

/**
 * Гость выбирает стол: вступает в сессию и переносит свою корзину,
 * если стол действительно сменился (ТЗ 4.1, 7.5).
 */
export async function switchTable(
  db: Db,
  userId: number,
  tableNumber: number,
  currentSession: SessionRef | null,
): Promise<SessionRef> {
  const { session } = await joinTable(db, userId, tableNumber);
  if (currentSession && currentSession.id !== session.id) {
    await moveCart(db, currentSession.id, session.id);
  }
  return session;
}
