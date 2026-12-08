import type { Logger } from 'pino';
import type { AppContext } from './context';

const STAFF_ROLES = new Set(['waiter', 'admin']);

/** Админ-команды (ТЗ 7.13) — только роль admin. */
export function isAdmin(ctx: AppContext): boolean {
  return ctx.appUser?.role === 'admin';
}

/** Действия персонала доступны официанту и админу (ТЗ 3.2). */
export function isStaff(ctx: AppContext): boolean {
  const role = ctx.appUser?.role;
  return role !== undefined && STAFF_ROLES.has(role);
}

/** Молчаливый отказ с записью в лог, без изменения данных (ТЗ 3.2, AC-10). */
export async function denyStaff(ctx: AppContext, logger: Logger): Promise<void> {
  logger.warn(
    { userId: ctx.from?.id, data: ctx.callbackQuery?.data },
    'Действие персонала отклонено: нет роли',
  );
  try {
    await ctx.answerCallbackQuery();
  } catch {
    // кнопка могла быть уже отвечена
  }
}
