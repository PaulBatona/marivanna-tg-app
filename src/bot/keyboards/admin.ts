import { InlineKeyboard } from 'grammy';
import { formatRub } from '../../core/money';
import type { AdminItemView, CategoryView } from '../../core/services/menuService';
import { texts } from '../texts';

/** Категории для стоп-листа (ТЗ 7.13). */
export function stoplistCategoriesKeyboard(categories: CategoryView[]): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  categories.forEach((category, index) => {
    keyboard.text(`${category.name} (${category.itemsCount})`, `sl:${category.id}`);
    if (index % 2 === 1) {
      keyboard.row();
    }
  });
  return keyboard;
}

/** Позиции категории: тап по позиции скрывает/возвращает её. */
export function stoplistItemsKeyboard(items: AdminItemView[]): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (const item of items) {
    const mark = item.isActive ? '✅' : '⛔';
    const price = item.priceType === 'manual' ? 'ручная' : formatRub(item.priceRub);
    keyboard.text(`${mark} ${item.name} · ${price}`, `sti:${item.id}`).row();
  }
  keyboard.text(texts.tablesBack, 'slb');
  return keyboard;
}
