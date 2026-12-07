import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env';

const base = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/marivanna',
  BOT_TOKEN: '123:abc',
};

describe('loadEnv', () => {
  it('polling запускается с пустыми необязательными переменными', () => {
    const env = loadEnv({
      ...base,
      BOT_MODE: 'polling',
      WEBHOOK_URL: '',
      WEBHOOK_SECRET: '',
      STAFF_CHAT_ID: '',
      HOOKAH_CHAT_ID: '',
      ADMIN_TELEGRAM_IDS: '',
    });

    expect(env.BOT_MODE).toBe('polling');
    expect(env.WEBHOOK_URL).toBeUndefined();
    expect(env.STAFF_CHAT_ID).toBeUndefined();
  });

  it('webhook требует URL и секрет', () => {
    expect(() =>
      loadEnv({ ...base, BOT_MODE: 'webhook', WEBHOOK_URL: '', WEBHOOK_SECRET: '' }),
    ).toThrow(/WEBHOOK_URL/);
  });

  it('webhook с заполненными значениями проходит', () => {
    const env = loadEnv({
      ...base,
      BOT_MODE: 'webhook',
      WEBHOOK_URL: 'https://example.com/telegram/secret',
      WEBHOOK_SECRET: 'secret',
      STAFF_CHAT_ID: '-100123',
    });

    expect(env.WEBHOOK_URL).toBe('https://example.com/telegram/secret');
    expect(env.STAFF_CHAT_ID).toBe('-100123');
  });
});
