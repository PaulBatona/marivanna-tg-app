import type { Api } from 'grammy';
import type { Logger } from 'pino';
import { getTablesOverview } from '../core/services/tablesService';
import type { Db } from '../db/client';
import { tablesKeyboard } from './keyboards/staff';
import { renderTables } from './texts';

/**
 * Последнее отправленное сообщение `/tables` на чат: список столов
 * редактируется, а не дублируется (ТЗ 7.8). Хранение в памяти — после
 * перезапуска список пересылается командой `/tables` заново.
 */
const tablesMessages = new Map<number, number>();

export function rememberTablesView(chatId: number, messageId: number): void {
  tablesMessages.set(chatId, messageId);
}

export async function refreshTablesView(
  api: Api,
  db: Db,
  logger: Logger,
  chatId: number | undefined,
): Promise<void> {
  if (chatId === undefined) {
    return;
  }
  const messageId = tablesMessages.get(chatId);
  if (messageId === undefined) {
    return;
  }

  try {
    const rows = await getTablesOverview(db);
    await api.editMessageText(chatId, messageId, renderTables(rows), {
      reply_markup: tablesKeyboard(rows),
    });
  } catch (error) {
    logger.warn({ err: error, chatId }, 'Не удалось обновить список столов');
    tablesMessages.delete(chatId);
  }
}
