import type { Update } from 'grammy/types';
import pino from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { createBot } from '../src/bot/bot';
import { loadEnv } from '../src/config/env';
import { createDb } from '../src/db/client';
import {
  auditLog,
  bills,
  carts,
  menuCategories,
  menuItems,
  orders,
  sessionMembers,
  staffCalls,
  tableSessions,
  users,
  userStates,
} from '../src/db/schema';

const databaseUrl = process.env.DATABASE_URL;
const logger = pino({ level: 'silent' });

type ApiCall = { method: string; payload: Record<string, unknown> };

const adminTelegramId = 397_180_630;

describe.skipIf(!databaseUrl)('клиентские сценарии бота', () => {
  const env = loadEnv({
    BOT_TOKEN: '123456:AAtest-token_for-local-tests',
    BOT_MODE: 'polling',
    DATABASE_URL: databaseUrl ?? '',
    STAFF_CHAT_ID: '-1001234567890',
    ADMIN_TELEGRAM_IDS: String(adminTelegramId),
    LOG_LEVEL: 'silent',
    TZ: 'Europe/Moscow',
    PORT: '3000',
  });
  const { pool, db } = createDb(env.DATABASE_URL);
  const bot = createBot(env, db, logger);

  const calls: ApiCall[] = [];
  const chatId = 555_000_111;
  const staffChatId = -1_001_234_567_890;
  const staffTelegramId = 777_000_222;
  let categoryId = 0;
  let teaId = 0;
  let serviceItemId = 0;
  let updateId = 1;

  const apiStub: Parameters<typeof bot.api.config.use>[0] = (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });

    if (method === 'getMe') {
      return Promise.resolve({
        ok: true,
        result: {
          id: 1,
          is_bot: true,
          first_name: 'Marivanna',
          username: 'marivanna_test_bot',
          can_join_groups: true,
          can_read_all_group_messages: false,
          supports_inline_queries: false,
        },
      } as never);
    }

    if (method === 'sendMessage' || method === 'editMessageText') {
      return Promise.resolve({
        ok: true,
        result: {
          message_id: 900 + calls.length,
          date: Math.floor(Date.now() / 1000),
          chat: { id: chatId, type: 'private' },
          text: String((payload as { text?: string }).text ?? ''),
        },
      } as never);
    }

    return Promise.resolve({ ok: true, result: true } as never);
  };
  bot.api.config.use(apiStub);

  /** Новый инстанс бота на той же БД — имитация перезапуска посреди ввода. */
  function restartedBot() {
    const next = createBot(env, db, logger);
    next.api.config.use(apiStub);
    return next;
  }

  beforeAll(async () => {
    await bot.init();

    const [category] = await db
      .insert(menuCategories)
      .values({ code: `bot-test-${Date.now()}`, name: 'Тест-категория', sortOrder: 5 })
      .returning({ id: menuCategories.id });

    if (!category) {
      throw new Error('не удалось создать тестовую категорию');
    }
    categoryId = category.id;

    const items = await db
      .insert(menuItems)
      .values([
        { categoryId, name: 'Чай бот-тест', priceRub: 400, sortOrder: 10 },
        {
          categoryId,
          name: 'Бой бот-тест',
          priceRub: 0,
          kind: 'service' as const,
          priceType: 'manual' as const,
          isVisibleToClient: false,
          sortOrder: 20,
        },
      ])
      .returning({ id: menuItems.id, name: menuItems.name });

    teaId = items.find((item) => item.name === 'Чай бот-тест')?.id ?? 0;
    serviceItemId = items.find((item) => item.name === 'Бой бот-тест')?.id ?? 0;
  });

  beforeEach(async () => {
    calls.length = 0;
    await db.execute(sql`
      TRUNCATE TABLE carts, session_members, orders, order_items, staff_calls,
        bills, table_sessions, user_states, users RESTART IDENTITY CASCADE
    `);
  });

  afterAll(async () => {
    await db.execute(sql`
      TRUNCATE TABLE carts, session_members, orders, order_items, staff_calls,
        bills, table_sessions, user_states, users RESTART IDENTITY CASCADE
    `);
    await db.delete(menuItems).where(eq(menuItems.categoryId, categoryId));
    await db.delete(menuCategories).where(eq(menuCategories.id, categoryId));
    await pool.end();
  });

  function messageUpdate(text: string): Update {
    updateId += 1;
    const command = text.split(' ')[0] ?? text;
    return {
      update_id: updateId,
      message: {
        message_id: updateId,
        date: Math.floor(Date.now() / 1000),
        chat: { id: chatId, type: 'private', first_name: 'Тест' },
        from: { id: chatId, is_bot: false, first_name: 'Тест', username: 'tester' },
        text,
        entities: command.startsWith('/')
          ? [{ type: 'bot_command', offset: 0, length: command.length }]
          : undefined,
      },
    } as Update;
  }

  function adminMessageUpdate(text: string): Update {
    updateId += 1;
    const command = text.split(' ')[0] ?? text;
    return {
      update_id: updateId,
      message: {
        message_id: updateId,
        date: Math.floor(Date.now() / 1000),
        chat: { id: adminTelegramId, type: 'private', first_name: 'Админ' },
        from: { id: adminTelegramId, is_bot: false, first_name: 'Админ', username: 'admin' },
        text,
        entities: command.startsWith('/')
          ? [{ type: 'bot_command', offset: 0, length: command.length }]
          : undefined,
      },
    } as Update;
  }

  function staffMessageUpdate(text: string, fromId: number): Update {
    updateId += 1;
    const command = text.split(' ')[0] ?? text;
    return {
      update_id: updateId,
      message: {
        message_id: updateId,
        date: Math.floor(Date.now() / 1000),
        chat: { id: staffChatId, type: 'supergroup', title: 'Персонал' },
        from: { id: fromId, is_bot: false, first_name: 'Иван', username: 'waiter' },
        text,
        entities: command.startsWith('/')
          ? [{ type: 'bot_command', offset: 0, length: command.length }]
          : undefined,
      },
    } as Update;
  }

  function callbackUpdate(data: string): Update {
    updateId += 1;
    return {
      update_id: updateId,
      callback_query: {
        id: `cb-${updateId}`,
        from: { id: chatId, is_bot: false, first_name: 'Тест', username: 'tester' },
        chat_instance: '1',
        data,
        message: {
          message_id: 500,
          date: Math.floor(Date.now() / 1000),
          chat: { id: chatId, type: 'private' },
          text: 'предыдущий экран',
        },
      },
    } as Update;
  }

  function staffCallbackUpdate(data: string, fromId: number): Update {
    updateId += 1;
    return {
      update_id: updateId,
      callback_query: {
        id: `cb-${updateId}`,
        from: { id: fromId, is_bot: false, first_name: 'Иван', username: 'waiter' },
        chat_instance: '1',
        data,
        message: {
          message_id: 700,
          date: Math.floor(Date.now() / 1000),
          chat: { id: staffChatId, type: 'supergroup', title: 'Персонал' },
          text: 'карточка',
        },
      },
    } as Update;
  }

  async function makeStaff() {
    const [staff] = await db
      .insert(users)
      .values({ telegramId: staffTelegramId, firstName: 'Иван', username: 'waiter', role: 'waiter' })
      .returning();
    if (!staff) {
      throw new Error('не удалось создать официанта');
    }
    return staff;
  }

  function lastCall(method: string): ApiCall | undefined {
    return [...calls].reverse().find((call) => call.method === method);
  }

  function inlineData(call: ApiCall): string[] {
    const markup = call.payload.reply_markup as
      | { inline_keyboard?: Array<Array<{ callback_data?: string }>> }
      | undefined;
    return (markup?.inline_keyboard ?? []).flat().map((button) => button.callback_data ?? '');
  }

  it('/start показывает 7 столов, выбор стола открывает меню', async () => {
    await bot.handleUpdate(messageUpdate('/start'));

    const tableMessage = lastCall('sendMessage');
    expect(tableMessage).toBeDefined();
    expect(inlineData(tableMessage as ApiCall)).toEqual(
      expect.arrayContaining(['t:1', 't:2', 't:3', 't:4', 't:5', 't:6', 't:7']),
    );

    await bot.handleUpdate(callbackUpdate('t:3'));

    const sessions = await db.select().from(tableSessions);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.tableNumber).toBe(3);

    const menu = lastCall('editMessageText');
    expect(menu?.payload.text).toContain('Стол 3 · Меню');
    expect(inlineData(menu as ApiCall)).toContain(`m:${categoryId}`);
  });

  it('deep-link ?start=t5 сразу открывает стол 5', async () => {
    await bot.handleUpdate(messageUpdate('/start t5'));

    const sessions = await db.select().from(tableSessions);
    expect(sessions[0]?.tableNumber).toBe(5);

    const members = await db.select().from(sessionMembers);
    expect(members).toHaveLength(1);

    const texts = calls
      .filter((call) => call.method === 'sendMessage')
      .map((call) => String(call.payload.text ?? ''));
    expect(texts.some((text) => text.includes('Стол 5 · Меню'))).toBe(true);
  });

  it('меню, добавление в корзину, количество и очистка', async () => {
    await bot.handleUpdate(messageUpdate('/start t2'));
    calls.length = 0;

    await bot.handleUpdate(callbackUpdate(`m:${categoryId}`));
    const category = lastCall('editMessageText');
    expect(category?.payload.text).toContain('Тест-категория');
    expect(inlineData(category as ApiCall)).toContain(`a:${teaId}`);

    await bot.handleUpdate(callbackUpdate(`a:${teaId}`));
    await bot.handleUpdate(callbackUpdate(`a:${teaId}`));

    const saved = await db.select().from(carts);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.quantity).toBe(2);

    const confirmed = calls.filter((call) => call.method === 'answerCallbackQuery');
    expect(confirmed.some((call) => call.payload.text === 'Добавлено')).toBe(true);

    await bot.handleUpdate(callbackUpdate(`q:${teaId}:p`));
    const cartScreen = lastCall('editMessageText');
    expect(cartScreen?.payload.text).toContain('Итого: 1\u00A0200 ₽');
    expect(inlineData(cartScreen as ApiCall)).toContain('cx');

    await bot.handleUpdate(callbackUpdate('cx'));
    expect(lastCall('editMessageText')?.payload.text).toBe('Очистить корзину?');

    await bot.handleUpdate(callbackUpdate('cy'));
    const cleared = await db.select().from(carts);
    expect(cleared).toHaveLength(0);
    expect(lastCall('editMessageText')?.payload.text).toContain('Корзина пуста');
  });

  it('без выбранного стола корзина просит выбрать стол', async () => {
    await bot.handleUpdate(messageUpdate('🛒 Корзина'));

    const reply = lastCall('sendMessage');
    expect(reply?.payload.text).toBe('Сначала выберите стол');
    expect(inlineData(reply as ApiCall)).toContain('t:1');
  });

  it('оформление заказа, карточка персонала и подтверждение', async () => {
    await bot.handleUpdate(messageUpdate('/start t3'));
    await bot.handleUpdate(callbackUpdate(`a:${teaId}`));
    await bot.handleUpdate(callbackUpdate('co'));

    expect(lastCall('editMessageText')?.payload.text).toContain('Проверьте заказ · Стол 3');
    calls.length = 0;

    await bot.handleUpdate(callbackUpdate('cf'));

    const [order] = await db.select().from(orders);
    expect(order?.status).toBe('pending');
    expect(order?.totalRub).toBe(400);
    expect(await db.select().from(carts)).toHaveLength(0);

    const staffCard = calls.find(
      (call) => call.method === 'sendMessage' && Number(call.payload.chat_id) === staffChatId,
    );
    expect(staffCard?.payload.text).toContain(`Заказ #${order?.id} · Стол 3`);

    const staff = await makeStaff();
    await bot.handleUpdate(staffCallbackUpdate(`oc:${order?.id ?? 0}`, staff.telegramId));

    const [confirmed] = await db.select().from(orders);
    expect(confirmed?.status).toBe('confirmed');
    const [bill] = await db.select().from(bills);
    expect(bill?.totalRub).toBe(400);

    const clientNote = calls.find(
      (call) =>
        call.method === 'sendMessage' &&
        Number(call.payload.chat_id) === chatId &&
        String(call.payload.text).includes('подтверждён'),
    );
    expect(clientNote).toBeDefined();
  });

  it('отклонение заказа с причиной уведомляет гостя', async () => {
    await bot.handleUpdate(messageUpdate('/start t4'));
    await bot.handleUpdate(callbackUpdate(`a:${teaId}`));
    await bot.handleUpdate(callbackUpdate('co'));
    await bot.handleUpdate(callbackUpdate('cf'));

    const [order] = await db.select().from(orders);
    expect(order).toBeDefined();

    const staff = await makeStaff();
    calls.length = 0;
    await bot.handleUpdate(staffCallbackUpdate(`or:${order?.id ?? 0}`, staff.telegramId));
    expect(lastCall('editMessageText')?.payload.text).toContain('Причина отмены');

    await bot.handleUpdate(
      staffCallbackUpdate(`orr:${order?.id ?? 0}:guest`, staff.telegramId),
    );

    const [cancelled] = await db.select().from(orders);
    expect(cancelled?.status).toBe('cancelled');
    expect(cancelled?.cancelReason).toBe('ошибка гостя');

    const clientNote = calls.find(
      (call) =>
        call.method === 'sendMessage' &&
        Number(call.payload.chat_id) === chatId &&
        String(call.payload.text).includes('отменён'),
    );
    expect(clientNote).toBeDefined();
  });

  it('id из ADMIN_TELEGRAM_IDS получает роль admin', async () => {
    await bot.handleUpdate(staffCallbackUpdate('t:1', adminTelegramId));

    const [admin] = await db.select().from(users);
    expect(admin?.telegramId).toBe(adminTelegramId);
    expect(admin?.role).toBe('admin');
  });

  it('«Заказать» при пустой корзине не создаёт заказ', async () => {
    await bot.handleUpdate(messageUpdate('/start t1'));
    calls.length = 0;

    await bot.handleUpdate(callbackUpdate('co'));

    const answer = calls.find((call) => call.method === 'answerCallbackQuery');
    expect(answer?.payload.text).toContain('Корзина пуста');
    expect(await db.select().from(orders)).toHaveLength(0);
  });

  it('запрос счёта клиентом и оплата персоналом закрывают стол', async () => {
    await bot.handleUpdate(messageUpdate('/start t6'));
    await bot.handleUpdate(callbackUpdate(`a:${teaId}`));
    await bot.handleUpdate(callbackUpdate('co'));
    await bot.handleUpdate(callbackUpdate('cf'));

    const [order] = await db.select().from(orders);
    const staff = await makeStaff();
    await bot.handleUpdate(staffCallbackUpdate(`oc:${order?.id ?? 0}`, staff.telegramId));

    calls.length = 0;
    await bot.handleUpdate(callbackUpdate('b'));

    const [bill] = await db.select().from(bills);
    expect(bill?.status).toBe('payment_requested');
    expect(bill?.totalRub).toBe(400);

    const staffBill = calls.find(
      (call) =>
        call.method === 'sendMessage' &&
        Number(call.payload.chat_id) === staffChatId &&
        String(call.payload.text).includes('запросил счёт'),
    );
    expect(staffBill).toBeDefined();
    expect(inlineData(staffBill as ApiCall)).toContain(`bp:${bill?.id ?? 0}`);

    calls.length = 0;
    await bot.handleUpdate(
      staffCallbackUpdate(`bp:${bill?.id ?? 0}`, staff.telegramId),
    );

    const [paid] = await db.select().from(bills);
    expect(paid?.status).toBe('paid');
    expect(paid?.paidAt).not.toBeNull();

    const [closed] = await db.select().from(tableSessions).where(eq(tableSessions.id, order?.sessionId ?? 0));
    expect(closed?.status).toBe('closed');
    expect(closed?.closeReason).toBe('paid');
    expect(await db.select().from(sessionMembers).where(sql`left_at IS NULL`)).toHaveLength(0);

    const closedNote = calls.find(
      (call) =>
        call.method === 'sendMessage' &&
        Number(call.payload.chat_id) === chatId &&
        String(call.payload.text).includes('Счёт закрыт'),
    );
    expect(closedNote).toBeDefined();
  });

  it('/tables показывает открытые столы со ссылкой на карточку сессии', async () => {
    await bot.handleUpdate(messageUpdate('/start t4'));
    const [session] = await db.select().from(tableSessions);
    const staff = await makeStaff();

    calls.length = 0;
    await bot.handleUpdate(staffMessageUpdate('/tables', staff.telegramId));

    const tables = lastCall('sendMessage');
    expect(tables?.payload.text).toContain('Таблица столов');
    expect(tables?.payload.text).toContain('4 ·');
    expect(inlineData(tables as ApiCall)).toContain(`sv:${session?.id ?? 0}`);

    await bot.handleUpdate(
      staffCallbackUpdate(`sv:${session?.id ?? 0}`, staff.telegramId),
    );
    expect(lastCall('editMessageText')?.payload.text).toContain('Стол 4 · открыт с');
  });

  it('бой посуды: сумма через состояние, подтверждение и запись в аудит', async () => {
    await bot.handleUpdate(messageUpdate('/start t7'));
    const [session] = await db.select().from(tableSessions);
    const staff = await makeStaff();

    calls.length = 0;
    await bot.handleUpdate(
      staffCallbackUpdate(`sp:${session?.id ?? 0}`, staff.telegramId),
    );
    const serviceScreen = lastCall('editMessageText');
    expect(serviceScreen?.payload.text).toContain('Служебная позиция · Стол 7');
    expect(inlineData(serviceScreen as ApiCall)).toContain(
      `spi:${session?.id ?? 0}:${serviceItemId}`,
    );

    await bot.handleUpdate(
      staffCallbackUpdate(`spi:${session?.id ?? 0}:${serviceItemId}`, staff.telegramId),
    );
    expect(lastCall('editMessageText')?.payload.text).toContain('введите сумму в рублях');

    calls.length = 0;
    await bot.handleUpdate(staffMessageUpdate('1500', staff.telegramId));

    const confirm = lastCall('sendMessage');
    expect(confirm?.payload.text).toContain('Бой бот-тест —');
    expect(confirm?.payload.text).toContain('Подтвердить?');
    expect(inlineData(confirm as ApiCall)).toContain('spc');

    calls.length = 0;
    await bot.handleUpdate(staffCallbackUpdate('spc', staff.telegramId));

    const [serviceOrder] = await db.select().from(orders);
    expect(serviceOrder?.origin).toBe('staff');
    expect(serviceOrder?.status).toBe('confirmed');
    expect(serviceOrder?.totalRub).toBe(1500);

    const audit = await db.select().from(auditLog);
    expect(audit).toHaveLength(1);
    expect(audit[0]?.action).toBe('service_item_added');
  });

  it('вызов официанта: карточка персоналу, «Принял» и «Готово»', async () => {
    await bot.handleUpdate(messageUpdate('/start t2'));
    const staff = await makeStaff();
    calls.length = 0;

    await bot.handleUpdate(messageUpdate('🔔 Официант'));

    const card = calls.find(
      (call) =>
        call.method === 'sendMessage' &&
        Number(call.payload.chat_id) === staffChatId &&
        String(call.payload.text).includes('вызов официанта'),
    );
    expect(card).toBeDefined();
    const data = inlineData(card as ApiCall);
    expect(data.some((value) => value.startsWith('ack:'))).toBe(true);
    expect(data.some((value) => value.startsWith('res:'))).toBe(true);

    calls.length = 0;
    await bot.handleUpdate(messageUpdate('🔔 Официант'));
    expect(lastCall('sendMessage')?.payload.text).toBe('Уже вызван — персонал в курсе');

    const [call] = await db.select().from(staffCalls);
    await bot.handleUpdate(staffCallbackUpdate(`ack:${call?.id ?? 0}`, staff.telegramId));
    expect(lastCall('editMessageText')?.payload.text).toContain('Принял: Иван');

    await bot.handleUpdate(staffCallbackUpdate(`res:${call?.id ?? 0}`, staff.telegramId));
    expect(lastCall('editMessageText')?.payload.text).toContain('Готово: Иван');
  });

  it('инвайт выдаёт роль официанта, повторный код отклоняется', async () => {
    calls.length = 0;
    await bot.handleUpdate(adminMessageUpdate('/invite waiter 1h'));

    const inviteMessage = calls
      .filter((call) => call.method === 'sendMessage')
      .map((call) => String(call.payload.text ?? ''))
      .find((text) => text.includes('Инвайт для роли'));
    expect(inviteMessage).toBeDefined();
    const code = /\/staff (\S+)/.exec(inviteMessage ?? '')?.[1];
    expect(code).toBeTruthy();

    await bot.handleUpdate(staffMessageUpdate(`/staff ${code}`, staffTelegramId));
    const [user] = await db.select().from(users).where(eq(users.telegramId, staffTelegramId));
    expect(user?.role).toBe('waiter');

    // handleUpdate пробрасывает DomainError наружу (bot.catch работает в polling).
    await expect(
      bot.handleUpdate(staffMessageUpdate(`/staff ${code}`, 777_000_999)),
    ).rejects.toThrow('Приглашение уже использовано');
  });

  it('/price меняет цену, /stoplist скрывает позицию', async () => {
    calls.length = 0;
    await bot.handleUpdate(adminMessageUpdate(`/price ${teaId} 500`));
    const [priced] = await db.select().from(menuItems).where(eq(menuItems.id, teaId));
    expect(priced?.priceRub).toBe(500);

    calls.length = 0;
    await bot.handleUpdate(adminMessageUpdate('/stoplist'));
    const categories = lastCall('sendMessage');
    expect(categories?.payload.text).toContain('Стоп-лист');
    expect(inlineData(categories as ApiCall)).toContain(`sl:${categoryId}`);

    calls.length = 0;
    await bot.handleUpdate(staffCallbackUpdate(`sl:${categoryId}`, adminTelegramId));
    expect(lastCall('editMessageText')?.payload.text).toContain('Стоп-лист · Тест-категория');

    await bot.handleUpdate(staffCallbackUpdate(`sti:${teaId}`, adminTelegramId));
    const [hidden] = await db.select().from(menuItems).where(eq(menuItems.id, teaId));
    expect(hidden?.isActive).toBe(false);

    await bot.handleUpdate(staffCallbackUpdate(`sti:${teaId}`, adminTelegramId));
    const [shown] = await db.select().from(menuItems).where(eq(menuItems.id, teaId));
    expect(shown?.isActive).toBe(true);
  });

  it('/close закрывает стол и уведомляет гостя', async () => {
    await bot.handleUpdate(messageUpdate('/start t3'));
    calls.length = 0;

    await bot.handleUpdate(adminMessageUpdate('/close 3'));

    const [session] = await db.select().from(tableSessions);
    expect(session?.status).toBe('closed');
    expect(session?.closeReason).toBe('force');

    const notice = calls.find(
      (call) =>
        call.method === 'sendMessage' &&
        Number(call.payload.chat_id) === chatId &&
        String(call.payload.text).includes('закрыт администратором'),
    );
    expect(notice).toBeDefined();
  });

  it('/audit показывает последние действия', async () => {
    await bot.handleUpdate(adminMessageUpdate(`/price ${teaId} 450`));
    calls.length = 0;

    await bot.handleUpdate(adminMessageUpdate('/audit 5'));
    expect(lastCall('sendMessage')?.payload.text).toContain('Аудит · последние 1');
    expect(lastCall('sendMessage')?.payload.text).toContain('menu_item_price');
  });

  it('«Мой заказ» показывает детализацию без запроса счёта', async () => {
    await bot.handleUpdate(messageUpdate('/start t1'));
    await bot.handleUpdate(callbackUpdate(`a:${teaId}`));
    await bot.handleUpdate(callbackUpdate('co'));
    await bot.handleUpdate(callbackUpdate('cf'));

    const [order] = await db.select().from(orders);
    const staff = await makeStaff();
    await bot.handleUpdate(staffCallbackUpdate(`oc:${order?.id ?? 0}`, staff.telegramId));

    calls.length = 0;
    await bot.handleUpdate(messageUpdate('📋 Мой заказ'));

    const view = lastCall('sendMessage');
    expect(view?.payload.text).toContain('📋 Мой заказ · Стол 1');
    expect(view?.payload.text).toContain(`Заказ #${order?.id ?? 0} · подтверждён`);
    expect(view?.payload.text).toContain('• Чай бот-тест × 1 —');
    expect(view?.payload.text).toContain('Итого:');

    // Персонал не уведомляется, счёт не запрашивается.
    expect(calls.some((call) => Number(call.payload.chat_id) === staffChatId)).toBe(false);
    const requested = await db
      .select()
      .from(bills)
      .where(eq(bills.status, 'payment_requested'));
    expect(requested).toHaveLength(0);
  });

  it('/qr присылает QR-код стола, без номера — подсказку', async () => {
    calls.length = 0;
    await bot.handleUpdate(adminMessageUpdate('/qr 3'));

    const photo = lastCall('sendPhoto');
    expect(photo).toBeDefined();
    expect(String(photo?.payload.caption)).toContain('QR стола 3');
    expect(String(photo?.payload.caption)).toContain('marivanna_test_bot?start=t3');

    calls.length = 0;
    await bot.handleUpdate(adminMessageUpdate('/qr 8'));
    expect(lastCall('sendMessage')?.payload.text).toContain('/qr <номер стола');
  });

  it('AC-10: гость не может подтвердить заказ кнопкой персонала', async () => {
    await bot.handleUpdate(messageUpdate('/start t3'));
    await bot.handleUpdate(callbackUpdate(`a:${teaId}`));
    await bot.handleUpdate(callbackUpdate('co'));
    await bot.handleUpdate(callbackUpdate('cf'));

    const [order] = await db.select().from(orders);
    calls.length = 0;

    await bot.handleUpdate(callbackUpdate(`oc:${order?.id ?? 0}`));

    const [unchanged] = await db.select().from(orders);
    expect(unchanged?.status).toBe('pending');
    expect(await db.select().from(bills)).toHaveLength(0);
    expect(calls.some((call) => Number(call.payload.chat_id) === staffChatId)).toBe(false);
    expect(calls.some((call) => call.method === 'answerCallbackQuery')).toBe(true);
  });

  it('AC-13: перезапуск бота посреди ввода суммы не теряет черновик', async () => {
    await bot.handleUpdate(messageUpdate('/start t7'));
    const [session] = await db.select().from(tableSessions);
    const staff = await makeStaff();

    await bot.handleUpdate(staffCallbackUpdate(`sp:${session?.id ?? 0}`, staff.telegramId));
    await bot.handleUpdate(
      staffCallbackUpdate(`spi:${session?.id ?? 0}:${serviceItemId}`, staff.telegramId),
    );
    expect(lastCall('editMessageText')?.payload.text).toContain('введите сумму');

    const states = await db.select().from(userStates);
    expect(states[0]?.state).toBe('awaiting_manual_price');

    const restarted = restartedBot();
    await restarted.init();
    calls.length = 0;

    await restarted.handleUpdate(staffMessageUpdate('1200', staff.telegramId));

    const confirm = lastCall('sendMessage');
    expect(confirm?.payload.text).toContain('Бой бот-тест —');
    expect(inlineData(confirm as ApiCall)).toContain('spc');
  });
});
