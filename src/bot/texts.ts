import { formatRub } from '../core/money';
import type { Cart, CartLine } from '../core/services/cartService';
import type { BillSummary } from '../core/services/billService';
import type { CallType, CallView } from '../core/services/callService';
import type { OrderView, SessionOrdersView } from '../core/services/orderService';
import type { SessionCard, TableOverviewRow } from '../core/services/tablesService';
import type { AuditEntry } from '../core/services/staffService';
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
  hint:
    'Пользуйтесь кнопками ниже: 🍃 Меню, 🛒 Корзина, 📋 Мой заказ, 🔔 Официант или 💨 Кальянщик.',
  error: 'Что-то пошло не так — попробуйте ещё раз',
  noAccess: 'Нет доступа',
  menuButton: '🍃 Меню',
  cartButton: '🛒 Корзина',
  ordersButton: '📋 Мой заказ',
  waiterCallButton: '🔔 Официант',
  hookahCallButton: '💨 Кальянщик',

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
  myOrdersTitle: (table: number) => `📋 Мой заказ · Стол ${table}`,
  myOrdersEmpty: 'Вы ещё ничего не заказывали.',
  myOrdersEmptyHint: 'Меню — кнопка 🍃 Меню.',
  myOrdersHint: 'Запросить счёт — кнопка 🧾 Счёт.',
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

  qrUsage: '/qr <номер стола 1…7> — пришлю QR-код для печати',
  qrCaption: (table: number, link: string) => `QR стола ${table}\n${link}`,
  qrNoUsername: 'Не удалось определить имя бота — попробуйте позже',

  sessionCardTitle: (table: number, openedAt: Date) =>
    `Стол ${table} · открыт с ${moscowTime(openedAt)}`,
  sessionCardEmpty: 'Заказов пока нет',
  sessionCardPending: (sum: number) => `Ожидают подтверждения: ${formatRub(sum)}`,
  orderStatusLabel: {
    pending: 'ожидает',
    confirmed: 'подтверждён',
    cancelled: 'отменён',
  },

  callTitle: (table: number, type: CallType) =>
    type === 'waiter' ? `🔔 Стол ${table} · вызов официанта` : `💨 Стол ${table} · вызов кальянщика`,
  callAccepted: (who: string, at: Date) => `Принял: ${who}, ${moscowTime(at)}`,
  callResolved: (who: string, at: Date) => `Готово: ${who}, ${moscowTime(at)}`,
  callResolvedSystem: (at: Date) => `Закрыт автоматически: ${moscowTime(at)}`,
  callAcceptButton: 'Принял',
  callDoneButton: 'Готово',
  callAcceptedToast: 'Принято',
  callDoneToast: 'Вызов закрыт',
  callWaiterSent: 'Официант вызван 🔔',
  callHookahSent: 'Кальянщик вызван 💨',
  callAlreadySent: 'Уже вызван — персонал в курсе',

  adminOnly: 'Команда только для админа',
  inviteUsage: '/invite <waiter|hookah_master|admin> <срок: 30m, 24h, 7d>',
  inviteBadRole: 'Роль: waiter, hookah_master или admin',
  inviteBadTtl: 'Срок: 30m, 24h, 7d (не больше 30d)',
  inviteCreated: (code: string, role: string, expiresAt: Date) =>
    `Инвайт для роли «${role}»: ${code}\nДействует до ${moscowTime(expiresAt)}.\n\nПерсоналу: /staff ${code}`,
  staffUsage: '/staff <код из инвайта>',
  roleGranted: (role: string) => `Роль выдана: ${role}`,
  revokeUsage: '/revoke <telegram_id>',
  roleRevoked: (name: string) => `Роль снята: ${name}. Теперь он клиент.`,
  stoplistTitle: 'Стоп-лист\n\nВыберите категорию:',
  stoplistCategoryTitle: (name: string) =>
    `Стоп-лист · ${name}\n\nТап по позиции скрывает или возвращает её:`,
  stoplistHidden: (name: string) => `⛔ ${name} скрыта`,
  stoplistShown: (name: string) => `✅ ${name} снова в меню`,
  priceUsage: '/price <id позиции> <цена в рублях>',
  priceUpdated: (name: string, price: number) => `${name}: ${formatRub(price)}`,
  closeUsage: '/close <номер стола 1…7>',
  closeDone: (table: number) => `Стол ${table} закрыт принудительно`,
  closeGuestNotice: (table: number) => `Стол ${table} закрыт администратором. Оплата на баре.`,
  auditTitle: (count: number) => `Аудит · последние ${count}`,
  auditEmpty: 'Записей пока нет',
  auditUsage: '/audit [сколько записей, 1…50]',
  roleLabels: {
    client: 'клиент',
    waiter: 'официант',
    hookah_master: 'кальянщик',
    admin: 'админ',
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

export function renderMyOrders(tableNumber: number, view: SessionOrdersView): string {
  const parts = [texts.myOrdersTitle(tableNumber), ''];
  if (view.orders.length === 0) {
    parts.push(texts.myOrdersEmpty, texts.myOrdersEmptyHint);
    return parts.join('\n');
  }

  for (const order of view.orders) {
    parts.push(
      `Заказ #${order.id} · ${texts.orderStatusLabel[order.status]} · ${formatRub(order.totalRub)}`,
    );
    for (const item of order.items) {
      parts.push(`• ${item.name} × ${item.quantity} — ${formatRub(item.totalRub)}`);
    }
    parts.push('');
  }

  // «Итого» — только сумма подтверждённого: пока персонал не подтвердил заказ,
  // «Итого: 0 ₽» рядом с позициями на 2 250 ₽ только путает (ожидание идёт ниже).
  if (view.confirmedRub > 0) {
    parts.push(texts.billTotal(view.confirmedRub));
  }
  if (view.pendingCount > 0) {
    parts.push(texts.billPending(view.pendingCount, view.pendingRub));
  }
  parts.push('', texts.myOrdersHint);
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

export function renderCall(call: CallView): string {
  const parts = [texts.callTitle(call.tableNumber, call.callType), ''];
  parts.push(`Создан: ${moscowTime(call.createdAt)}`);
  if (call.acknowledgedAt && call.acknowledgedByName) {
    parts.push(texts.callAccepted(call.acknowledgedByName, call.acknowledgedAt));
  }
  if (call.resolvedAt) {
    parts.push(
      call.resolvedByName
        ? texts.callResolved(call.resolvedByName, call.resolvedAt)
        : texts.callResolvedSystem(call.resolvedAt),
    );
  }
  return parts.join('\n');
}

export function renderAudit(entries: AuditEntry[]): string {
  const parts = [texts.auditTitle(entries.length), ''];
  if (entries.length === 0) {
    parts.push(texts.auditEmpty);
    return parts.join('\n');
  }
  for (const entry of entries) {
    const who = entry.actorName ?? 'система';
    const entity = entry.entityId === null ? entry.entity : `${entry.entity}#${entry.entityId}`;
    parts.push(`${moscowTime(entry.createdAt)} · ${entry.action} · ${entity} · ${who}`);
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
