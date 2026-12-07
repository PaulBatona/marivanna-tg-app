import type { MiddlewareFn } from 'grammy';
import type { Db } from '../../db/client';
import { findActiveSession } from '../../core/services/sessionService';
import { ensureUser, promoteToAdmin } from '../../core/services/userService';
import type { AppContext } from '../context';

/**
 * Создаёт/обновляет пользователя и поднимает роль админа для id из
 * ADMIN_TELEGRAM_IDS (ТЗ 3.1, бутстрап админов). Понижение не делается.
 */
export function userMiddleware(db: Db, adminIds: ReadonlySet<number> = new Set()): MiddlewareFn<AppContext> {
  return async (ctx, next) => {
    const from = ctx.from;
    if (!from || from.is_bot) {
      return;
    }

    let user = await ensureUser(db, {
      id: from.id,
      username: from.username,
      first_name: from.first_name,
    });

    if (user.role !== 'admin' && adminIds.has(from.id)) {
      user = await promoteToAdmin(db, user.id);
    }

    ctx.appUser = user;
    ctx.appSession = await findActiveSession(db, user.id);

    await next();
  };
}
