import { InlineKeyboard } from 'grammy';
import { formatRub } from '../../core/money';
import type { CategoryView, ItemView } from '../../core/services/menuService';
import type { OrderView } from '../../core/services/orderService';
import { texts } from '../texts';

export function orderCardKeyboard(order: OrderView): InlineKeyboard | undefined {
  if (order.status !== 'pending') {
    return undefined;
  }
  return new InlineKeyboard()
    .text('✅ Подтвердить', `oc:${order.id}`)
    .text('❌ Отклонить', `or:${order.id}`)
    .row()
    .text('✏️ Изменить', `oe:${order.id}`);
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
