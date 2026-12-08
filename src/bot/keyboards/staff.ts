import { InlineKeyboard } from 'grammy';
import { formatRub } from '../../core/money';
import type { CallView } from '../../core/services/callService';
import type { CategoryView, ItemView, ServiceItemView } from '../../core/services/menuService';
import type { OrderView } from '../../core/services/orderService';
import type { SessionCard, TableOverviewRow } from '../../core/services/tablesService';
import { texts } from '../texts';

export function orderCardKeyboard(order: OrderView): InlineKeyboard | undefined {
  if (order.status !== 'pending') {
    return undefined;
  }
  return new InlineKeyboard()
    .text('✅ Подтвердить', `oc:${order.id}`)
    .text('❌ Отклонить', `or:${order.id}`)
    .row()
    .text('✏️ Изменить', `oe:${order.id}`)
    .row()
    .text('➕ Служебная', `sp:${order.sessionId}`);
}

export function rejectReasonsKeyboard(orderId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text(texts.reasons.stock, `orr:${orderId}:stock`)
    .row()
    .text(texts.reasons.guest, `orr:${orderId}:guest`)
    .row()
    .text(texts.backButton, `orm:${orderId}`);
}

export function editOrderKeyboard(order: OrderView): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (const item of order.items) {
    keyboard.text(`➖ ${item.name}`, `ox:${item.id}`).row();
  }
  keyboard.text('➕ Добавить позицию', `oa:${order.id}`).row();
  keyboard.text(texts.backButton, `oe:${order.id}`);
  return keyboard;
}

export function staffCategoriesKeyboard(
  orderId: number,
  categories: CategoryView[],
): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  categories.forEach((category, index) => {
    keyboard.text(category.name, `oca:${orderId}:${category.id}`);
    if (index % 2 === 1) {
      keyboard.row();
    }
  });
  keyboard.row().text(texts.backButton, `oa:${orderId}`);
  return keyboard;
}

export function staffItemsKeyboard(orderId: number, items: ItemView[]): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (const item of items) {
    keyboard.text(`➕ ${item.name} · ${formatRub(item.priceRub)}`, `oai:${orderId}:${item.id}`).row();
  }
  keyboard.text(texts.backButton, `oa:${orderId}`);
  return keyboard;
}

export function billStaffKeyboard(billId: number): InlineKeyboard {
  return new InlineKeyboard().text(texts.staffPayButton, `bp:${billId}`);
}

/** Кнопки вызова (ТЗ 7.7): «Принял» и «Готово»; закрытый вызов — без кнопок. */
export function callKeyboard(call: CallView): InlineKeyboard | undefined {
  if (call.status === 'resolved') {
    return undefined;
  }
  const keyboard = new InlineKeyboard();
  if (call.status === 'pending') {
    keyboard.text(texts.callAcceptButton, `ack:${call.id}`);
  }
  keyboard.text(texts.callDoneButton, `res:${call.id}`);
  return keyboard;
}

export function serviceItemsKeyboard(
  sessionId: number,
  items: ServiceItemView[],
): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (const item of items) {
    const price = item.priceType === 'manual' ? 'ручная сумма' : formatRub(item.priceRub);
    keyboard.text(`➕ ${item.name} · ${price}`, `spi:${sessionId}:${item.id}`).row();
  }
  keyboard.text(texts.backButton, `sv:${sessionId}`);
  return keyboard;
}

export function serviceConfirmKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text(texts.serviceConfirmButton, 'spc')
    .text(texts.serviceCancelButton, 'spn');
}

export function tablesKeyboard(rows: TableOverviewRow[]): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (const row of rows) {
    if (row.sessionId === null) {
      continue;
    }
    keyboard.text(`Стол ${row.tableNumber}`, `sv:${row.sessionId}`);
    if (row.tableNumber % 3 === 0) {
      keyboard.row();
    }
  }
  keyboard.row().text(texts.tablesRefresh, 'tl');
  return keyboard;
}

export function sessionCardKeyboard(card: SessionCard): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  if (card.billStatus === 'payment_requested' && card.billId !== null) {
    keyboard.text(texts.staffPayButton, `bp:${card.billId}`).row();
  }
  keyboard.text('➕ Служебная', `sp:${card.sessionId}`).row();
  keyboard.text('🔄 Обновить', `sv:${card.sessionId}`).row();
  keyboard.text(texts.tablesBack, 'tl');
  return keyboard;
}
