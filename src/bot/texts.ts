import { formatRub } from '../core/money';
import type { Cart, CartLine } from '../core/services/cartService';
import type { OrderView } from '../core/services/orderService';
import { moscowTime } from '../core/time';

export const texts = {
  welcome: 'Добро пожаловать в кальянную Marivanna 👋',
  chooseTable: 'Выберите номер стола:',
  tableSelected: (table: number) => `Стол ${table}`,
  alreadyAtTable: (table: number) => `Вы уже за столом ${table}`,
  menuTitle: (table: number) => `Стол ${table} · Меню\n\nВыберите категорию:`,
  categoryTitle: (name: string) => `${name}\n\nНажмите позицию, чтобы добавить в корзину:`,
  added: 'Добавлено',
  cartCleared: 'Корзина очищена',
  clearConfirm: 'Очистить корзину?',
  cartEmpty: 'Корзина пуста.',
  total: (cart: Cart) => `Итого: ${formatRub(cart.totalRub)}`,
  needTable: 'Сначала выберите стол',
  categoryUnavailable: 'Категория недоступна',
  hint: 'Пользуйтесь кнопками ниже: 🍃 Меню или 🛒 Корзина.',
  error: 'Что-то пошло не так — попробуйте ещё раз',
  noAccess: 'Нет доступа',
  menuButton: '🍃 Меню',
  cartButton: '🛒 Корзина',

  checkoutTitle: (table: number) => `Проверьте заказ · Стол ${table}`,
  checkoutConfirm: '✅ Подтвердить',
  checkoutChangeTable: '🔁 Сменить стол',
  orderSent: (id: number) => `Заказ #${id} отправлен. Ожидайте подтверждения.`,
  orderExcluded: (names: string[]) =>
    `Позиция ${names.join(', ')} закончилась и убрана из заказа.`,
  orderConfirmedClient: (id: number) => `Заказ #${id} подтверждён ✅`,
  orderCancelledClient: (id: number, reason: string) =>
    `Заказ #${id} отменён. Причина: ${reason}`,

  staffCardTitle: (id: number, table: number) => `🆕 Заказ #${id} · Стол ${table}`,
  staffCardConfirmed: (id: number, table: number, who: string, at: Date) =>
    `🆕 Заказ #${id} · Стол ${table} — ✅ подтверждён (${who}, ${moscowTime(at)})`,
  staffCardCancelled: (id: number, table: number, reason: string) =>
    `🆕 Заказ #${id} · Стол ${table} — ❌ отменён (${reason})`,
  staffConfirmedToast: 'Заказ подтверждён',
  staffCancelledToast: 'Заказ отменён',
  rejectPrompt: 'Причина отмены:',
  reasons: {
    stock: 'нет в наличии',
    guest: 'ошибка гостя',
  },
  editOrderTitle: (id: number, table: number) => `✏️ Заказ #${id} · Стол ${table}`,
  editOrderHint: 'Нажмите ➖, чтобы убрать позицию, или добавьте новую.',
  addItemTitle: 'Выберите позицию для добавления:',
  backButton: '⬅️ Назад',
};

export function cartLine(line: CartLine): string {
  return `• ${line.name} × ${line.quantity} — ${formatRub(line.totalRub)}`;
}

export function renderCart(tableNumber: number, cart: Cart): string {
  const parts = [`🛒 Корзина · Стол ${tableNumber}`];
  if (cart.lines.length === 0) {
    parts.push('', texts.cartEmpty);
    return parts.join('\n');
  }
  parts.push('');
  for (const line of cart.lines) {
    parts.push(cartLine(line));
  }
  parts.push('', texts.total(cart));
  return parts.join('\n');
}

export function renderCheckout(tableNumber: number, cart: Cart): string {
  const parts = [texts.checkoutTitle(tableNumber), ''];
  for (const line of cart.lines) {
    parts.push(cartLine(line));
  }
  parts.push('', texts.total(cart));
  return parts.join('\n');
}

export function renderOrderCard(order: OrderView): string {
  const parts = [texts.staffCardTitle(order.id, order.tableNumber), ''];
  for (const item of order.items) {
    parts.push(`• ${item.name} × ${item.quantity} — ${formatRub(item.totalRub)}`);
  }
  parts.push('', `Итого: ${formatRub(order.totalRub)}`);
  if (order.creatorUsername) {
    parts.push(`Гость: @${order.creatorUsername}`);
  }
  return parts.join('\n');
}

export function renderHookahCard(order: OrderView): string {
  const parts = [`💨 Кальян · Стол ${order.tableNumber} · Заказ #${order.id}`, ''];
  for (const item of order.items.filter((item) => item.kind === 'hookah')) {
    parts.push(`• ${item.name} × ${item.quantity}`);
  }
  return parts.join('\n');
}

export function renderEditOrder(order: OrderView): string {
  const parts = [texts.editOrderTitle(order.id, order.tableNumber), ''];
  for (const item of order.items) {
    parts.push(`• ${item.name} × ${item.quantity} — ${formatRub(item.totalRub)}`);
  }
  parts.push('', `Итого: ${formatRub(order.totalRub)}`, texts.editOrderHint);
  return parts.join('\n');
}
