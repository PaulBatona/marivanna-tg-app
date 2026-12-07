import { describe, expect, it } from 'vitest';
import { MAX_ITEM_RUB, MoneyError, assertMaxRub, formatRub, parseRub } from '../src/core/money';

describe('parseRub', () => {
  it('принимает целые рубли', () => {
    expect(parseRub('1450')).toBe(1450);
    expect(parseRub('1 450')).toBe(1450);
    expect(parseRub('1\u00A0450 ₽')).toBe(1450);
    expect(parseRub('300 руб.')).toBe(300);
    expect(parseRub(300)).toBe(300);
    expect(parseRub('0')).toBe(0);
  });

  it('отклоняет копейки', () => {
    expect(() => parseRub('1450,50')).toThrow(MoneyError);
    expect(() => parseRub('1450.50')).toThrow(MoneyError);
    expect(() => parseRub('1450.0')).toThrow(MoneyError);
    expect(() => parseRub(1450.5)).toThrow(MoneyError);
  });

  it('отклоняет мусор и отрицательные суммы', () => {
    for (const bad of ['', '   ', 'abc', '-100', '1e3', '1,2', '12a']) {
      expect(() => parseRub(bad)).toThrow(MoneyError);
    }
  });
});

describe('formatRub', () => {
  it('форматирует целые рубли', () => {
    expect(formatRub(0)).toBe('0 ₽');
    expect(formatRub(400)).toBe('400 ₽');
    expect(formatRub(1450)).toBe('1\u00A0450 ₽');
    expect(formatRub(1234567)).toBe('1\u00A0234\u00A0567 ₽');
  });

  it('не принимает дробные и отрицательные суммы', () => {
    expect(() => formatRub(1450.5)).toThrow(MoneyError);
    expect(() => formatRub(-1)).toThrow(MoneyError);
    expect(() => formatRub(Number.NaN)).toThrow(MoneyError);
  });
});

describe('assertMaxRub', () => {
  it('пропускает сумму в границах и отклоняет превышение', () => {
    expect(assertMaxRub(MAX_ITEM_RUB, MAX_ITEM_RUB, 'слишком много')).toBe(MAX_ITEM_RUB);
    expect(() => assertMaxRub(MAX_ITEM_RUB + 1, MAX_ITEM_RUB, 'слишком много')).toThrow(
      MoneyError,
    );
  });
});
