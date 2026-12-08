import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { resolveStaleCalls } from '../core/services/callService';

export type CleanupResult = { closedSessions: number; resolvedCalls: number };

/**
 * Ночной джоб (ТЗ 4.1, 7.7): закрывает сессии, открытые дольше 12 часов,
 * с `close_reason='auto'`, отпускает гостей, чистит корзины и завершает вызовы.
 */
export async function runCleanup(db: Db): Promise<CleanupResult> {
  return db.transaction(async (tx) => {
    const exec = tx as unknown as Db;

    const closed = await exec.execute(sql`
      UPDATE table_sessions
      SET status = 'closed', closed_at = now(), close_reason = 'auto'
      WHERE status = 'open' AND opened_at < now() - interval '12 hours'
      RETURNING id
    `);
    const sessionIds = (closed.rows ?? []).map((row) => Number((row as { id: number }).id));

    if (sessionIds.length > 0) {
      const ids = sql.join(
        sessionIds.map((id) => sql`${id}`),
        sql`, `,
      );
      await exec.execute(sql`
        UPDATE session_members SET left_at = now()
        WHERE session_id IN (${ids}) AND left_at IS NULL
      `);
      await exec.execute(sql`DELETE FROM carts WHERE session_id IN (${ids})`);
    }

    const resolvedCalls = await resolveStaleCalls(exec, sessionIds);

    return { closedSessions: sessionIds.length, resolvedCalls };
  });
}
