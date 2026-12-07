import { formatRub } from '../core/money';
import type { Cart, CartLine } from '../core/services/cartService';
import type { BillSummary } from '../core/services/billService';
import type { OrderView } from '../core/services/orderService';
import type { SessionCard, TableOverviewRow } from '../core/services/tablesService';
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

  billButton: '🧾 Счёт',
  billEmpty: 'Пока нечего оплачивать',
  billAlreadyRequestedToast: 'Счёт уже запрошен',
  billRequestedToast: 'Счёт запрошен',
  billPaidToast: 'Счёт оплачен',
  billTitle: (table: number) => `🧾 Счёт · Стол ${table}`,
  billNoLines: 'Подтверждённых позиций пока нет.',
  billTotal: (total: number) => `Итого: ${formatRub(total)}`,
  billPending: (count: number, sum: number) =>
    `Ожидают подтверждения: ${count} поз. на ${formatRub(sum)}`,
  billNote: 'Оплата на баре — официант принесёт счёт.',
  billRefresh: '🔄 Обновить',
  billClosedClient: 'Счёт закрыт. Спасибо, что были у нас! 🌿',
  staffBillCard: (table: number, total: number) =>
    `🧾 Стол ${table} запросил счёт · Итого: ${formatRub(total)}`,
  staffBillPaid: (table: number) => `✅ Счёт · Стол ${table} — оплачен`,
  staffPayButton: 'Счёт получен',

  tablesTitle: (time: string) => `Таблица столов · ${time}`,
  tablesRefresh: '🔄 Обновить',
  tablesBack: '⬅️ К списку столов',
  billStatusOpen: 'открыт',
  billStatusRequested: 'ожидает счёт',

  serviceTitle: (table: number) => `➕ Служебная позиция · Стол ${table}`,
  serviceEmpty: 'Служебные позиции не настроены',
  serviceManualPrompt: (name: string, max: number) =>
    `«${name}»: введите сумму в рублях (0…${formatRub(max)}).`,
  serviceHoursPrompt: (name: string, price: number) =>
    `«${name}»: введите количество часов (1…12). Цена ${formatRub(price)}/час.`,
  serviceManualConfirm: (name: string, amount: number) =>
    `${name} — ${formatRub(amount)}. Подтвердить?`,
  serviceHoursConfirm: (name: string, hours: number, total: number) =>
    `${name} — ${hours} ч = ${formatRub(total)}. Подтвердить?`,
  serviceAdded: 'Служебная позиция добавлена',
  serviceConfirmButton: '✅ Подтвердить',
  serviceCancelButton: '❌ Отмена',
  serviceCancelled: 'Добавление отменено',
  serviceExpired: 'Кнопка устарела',
  cancelCommandDone: 'Ввод отменён',

  sessionCardTitle: (table: number, openedAt: Date) =>
    `Стол ${table} · открыт с ${moscowTime(openedAt)}`,
  sessionCardEmpty: 'Заказов пока нет',
  sessionCardPending: (sum: number) => `Ожидают подтверждения: ${formatRub(sum)}`,
  orderStatusLabel: {
    pending: 'ожидает',
    confirmed: 'подтверждён',
    cancelled: 'отменён',
  },

  staleButton: 'Кнопка устарела',
  sessionClosed: 'Стол уже закрыт',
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

export function renderBill(summary: BillSummary): string {
  const parts = [texts.billTitle(summary.tableNumber), ''];
  if (summary.lines.length === 0) {
    parts.push(texts.billNoLines);
  } else {
    for (const line of summary.lines) {
      parts.push(`• ${line.name} × ${line.quantity} — ${formatRub(line.totalRub)}`);
    }
  }
  parts.push('', texts.billTotal(summary.totalRub));
  if (summary.pendingCount > 0) {
    parts.push('', texts.billPending(summary.pendingCount, summary.pendingRub));
  }
  parts.push('', texts.billNote);
  return parts.join('\n');
}

export function renderTables(rows: TableOverviewRow[], now: Date = new Date()): string {
  const parts = [texts.tablesTitle(moscowTime(now)), ''];
  for (const row of rows) {
    if (row.sessionId === null || row.openedAt === null) {
      parts.push(`${row.tableNumber} · —`);
      continue;
    }
    const total = row.totalRub !== null && row.totalRub > 0 ? formatRub(row.totalRub) : '—';
    const status =
      row.billStatus === 'payment_requested' ? texts.billStatusRequested : texts.billStatusOpen;
    parts.push(`${row.tableNumber} · ${moscowTime(row.openedAt)} · ${total} · ${status}`);
  }
  return parts.join('\n');
}

export function renderSessionCard(card: SessionCard): string {
  const parts = [texts.sessionCardTitle(card.tableNumber, card.openedAt), ''];
  if (card.orders.length === 0) {
    parts.push(texts.sessionCardEmpty);
  } else {
    for (const order of card.orders) {
      parts.push(
        `#${order.id} · ${texts.orderStatusLabel[order.status]} · ${formatRub(order.totalRub)}`,
      );
    }
  }
  parts.push('', texts.billTotal(card.totalRub));
  if (card.pendingRub > 0) {
    parts.push(texts.sessionCardPending(card.pendingRub));
  }
  if (card.billStatus === 'payment_requested') {
    parts.push('', texts.billStatusRequested);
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
