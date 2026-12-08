import { InlineKeyboard, Keyboard } from 'grammy';
import { formatRub } from '../../core/money';
import type { Cart } from '../../core/services/cartService';
import type { CategoryView, ItemView } from '../../core/services/menuService';
import { texts } from '../texts';

export function clientReplyKeyboard(): Keyboard {
  return new Keyboard()
    .text(texts.menuButton)
    .text(texts.cartButton)
    .text(texts.ordersButton)
    .text(texts.hookahCallButton)
    .text(texts.waiterCallButton)
    .text(texts.billButton)
    .resized()
    .persistent();
}

export function billKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text(texts.billRefresh, 'b');
}

export function tableKeyboard(): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (let table = 1; table <= 7; table += 1) {
    keyboard.text(String(table), `t:${table}`);
    if (table % 4 === 0) {
      keyboard.row();
    }
  }
  return keyboard;
}

export function categoriesKeyboard(categories: CategoryView[]): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  categories.forEach((category, index) => {
    keyboard.text(category.name, `m:${category.id}`);
    if (index % 2 === 1) {
      keyboard.row();
    }
  });
  return keyboard;
}

export function itemsKeyboard(items: ItemView[]): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (const item of items) {
    keyboard.text(`➕ ${item.name} · ${formatRub(item.priceRub)}`, `a:${item.id}`).row();
  }
  keyboard.text('⬅️ Назад', 'mn');
  return keyboard;
}

/** Название в кнопке: длинные позиции не должны растягивать строку. */
function shortName(name: string, limit = 20): string {
  return name.length <= limit ? name : `${name.slice(0, limit - 1).trimEnd()}…`;
}

export function cartKeyboard(cart: Cart): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (const line of cart.lines) {
    // Подпись у «➖» — чтобы после любых нажатий было видно, к какой строке кнопка.
    keyboard
      .text(`➖ ${shortName(line.name)} ×${line.quantity}`, `q:${line.itemId}:m`)
      .text('➕', `q:${line.itemId}:p`)
      .row();
  }
  if (cart.lines.length > 0) {
    keyboard.text('🧹 Очистить', 'cx').row();
    keyboard.text('✅ Заказать', 'co').row();
  } else {
    keyboard.text(texts.menuButton, 'mn');
  }
  return keyboard;
}

export function clearCartKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text('Да, очистить', 'cy').text('Отмена', 'cn');
}

export function emptyKeyboard(): InlineKeyboard {
  return new InlineKeyboard();
}

export function checkoutKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text(texts.checkoutConfirm, 'cf')
    .row()
    .text(texts.checkoutChangeTable, 'ct');
}

export function changeTableKeyboard(): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (let table = 1; table <= 7; table += 1) {
    keyboard.text(String(table), `ctt:${table}`);
    if (table % 4 === 0) {
      keyboard.row();
    }
  }
  keyboard.row().text(texts.backButton, 'co');
  return keyboard;
}
