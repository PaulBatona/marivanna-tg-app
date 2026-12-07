/**
 * Деньги в проекте — только целые рубли (ТЗ v1.1, D-8, раздел 6.1).
 * Копеек нет ни в БД, ни во вводе, ни в отображении.
 */

export const MAX_ITEM_RUB = 100_000;
export const MAX_ORDER_RUB = 300_000;
export const MAX_MANUAL_RUB = 20_000;

const GROUP_SEPARATOR = '\u00A0';

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyError';
  }
}

/**
 * Разбирает сумму в целых рублях: `1450`, `'1 450'`, `'1 450 ₽'`.
 * Дробный ввод (`1450,50`, `1450.50`) отклоняется — копеек в системе нет.
 */
export function parseRub(input: string | number): number {
  if (typeof input === 'number') {
    assertWholeRub(input);
    return input;
  }

  const normalized = input
    .trim()
    .replace(/[\s\u00A0\u202F]/g, '')
    .replace(/₽/g, '')
    .replace(/руб\.?/gi, '');

  if (normalized === '') {
    throw new MoneyError('Введите сумму в рублях');
  }
  if (!/^\d+$/.test(normalized)) {
    throw new MoneyError('Только целые рубли, без копеек');
  }

  const amount = Number(normalized);
  assertWholeRub(amount);
  return amount;
}

/** Форматирует целые рубли для сообщений: `1450` → `'1 450 ₽'`. */
export function formatRub(amount: number): string {
  assertWholeRub(amount);
  const grouped = String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, GROUP_SEPARATOR);
  return `${grouped} ₽`;
}

/** Проверяет верхнюю границу и возвращает сумму (для ручного ввода боя посуды и т.п.). */
export function assertMaxRub(amount: number, max: number, message: string): number {
  if (amount > max) {
    throw new MoneyError(message);
  }
  return amount;
}

function assertWholeRub(amount: number): void {
  if (!Number.isFinite(amount) || !Number.isSafeInteger(amount)) {
    throw new MoneyError('Только целые рубли, без копеек');
  }
  if (amount < 0) {
    throw new MoneyError('Сумма не может быть отрицательной');
  }
}
