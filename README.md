# Marivanna bot

Telegram-бот кальянной Marivanna (7 столов): гость смотрит меню, собирает корзину, отправляет заказ, вызывает официанта или кальянщика и запрашивает счёт; персонал подтверждает и правит заказы, добавляет служебные позиции и закрывает стол; админ выдаёт роли, ведёт стоп-лист и цены, смотрит аудит.

Бот работает в одном общем чате персонала (`STAFF_CHAT_ID`) — отдельного чата кальянщиков нет.

## Стек

- **Bun** ≥ 1.2, TypeScript strict
- **grammY** — Telegram-бот, polling или webhook
- **PostgreSQL** 15+ (в docker-compose — `postgres:15`)
- **Drizzle ORM** + `drizzle-kit` — схема и SQL-миграции
- **pino** — JSON-логи, **zod** — проверка окружения
- **Vitest** — тесты

## Быстрый старт

```bash
bun install
cp .env.example .env      # BOT_TOKEN, DATABASE_URL, ADMIN_TELEGRAM_IDS и BOT_MODE=polling
bun run db:migrate        # миграции 0000–0002
bun run seed              # каталог из data/menu.json: 33 позиции
bun run dev               # polling
```

Проверка, что сервис поднялся:

```bash
curl -s localhost:3000/health
# {"status":"ok","db":"ok","uptime":3}
```

## Переменные окружения

Пустая строка в `.env` считается незаполненным значением — необязательные переменные можно оставить пустыми.

| Переменная | Обязательна | По умолчанию | Назначение |
|---|---|---|---|
| `BOT_TOKEN` | да | — | токен бота от @BotFather |
| `DATABASE_URL` | да | — | `postgresql://user:pass@host:5432/marivanna` |
| `BOT_MODE` | нет | `webhook` | `webhook` или `polling` |
| `WEBHOOK_URL` | при `webhook` | — | полный HTTPS-URL вебхука, путь берётся из него |
| `WEBHOOK_SECRET` | при `webhook` | — | секрет Telegram, проверяется по `X-Telegram-Bot-Api-Secret-Token` |
| `STAFF_CHAT_ID` | нет | — | id общего чата персонала (`-100…`); без него карточки заказов, вызовов и счёта не отправляются |
| `ADMIN_TELEGRAM_IDS` | нет | пусто | `telegram_id` админов через запятую; первый `/start` такого id даёт роль `admin` |
| `TZ` | нет | `Europe/Moscow` | часовой пояс отображения (хранение — UTC) |
| `LOG_LEVEL` | нет | `info` | `fatal…trace`, `silent` для тишины |
| `PORT` | нет | `3000` | HTTP-порт `/health` и вебхука |
| `BACKUP_DIR` | нет | `./backups` | каталог дампов для `bun run backup` |
| `RETENTION_DAYS` | нет | `14` | сколько дней хранить дампы |

## Миграции и сид

```bash
bun run db:migrate   # применить миграции из src/db/migrations
bun run seed         # загрузить data/menu.json
```

- Миграции идемпотентны: повторный запуск ничего не ломает. Для скриптов достаточно `DATABASE_URL` — токен бота не нужен.
- Сид идемпотентен: категории — upsert по `code`, позиции — upsert по `(category_id, lower(name))`.
- Позиции, которых нет в `data/menu.json`, помечаются `is_active=false` и не удаляются: на них ссылается история заказов.
- На чистой базе сид создаёт **33 позиции** в 8 категориях. В рабочей базе строк может быть больше за счёт старых деактивированных позиций.
- Меню — данные, а не код: цены и состав правятся в `data/menu.json` без релиза. Пробковый сбор засевается с `is_visible_to_client=false` — клиенту он не показывается, добавляет его официант.

Новая миграция после правки схемы:

```bash
bun run db:generate   # сгенерировать SQL в src/db/migrations
bun run db:migrate    # применить
```

## Запуск: polling и webhook

### Polling (локальная разработка)

```env
BOT_MODE=polling
```

```bash
bun run dev      # bun --watch src/index.ts, перезапуск при изменении файлов
# или прод-сборка:
bun run build && bun run start
```

В логе будет `Бот запущен (polling)`. Вебхук не требуется, `/health` всё равно работает на `PORT`.

### Webhook (продакшен)

```env
BOT_MODE=webhook
WEBHOOK_URL=https://bot.example.com/telegram/webhook
WEBHOOK_SECRET=<длинная случайная строка>
```

```bash
bun run build && bun run start
```

Что происходит при старте: сервис слушает `0.0.0.0:PORT`, путь вебхука берётся из `WEBHOOK_URL`, бот вызывает `setWebhook` с `secret_token`, запросы без правильного заголовка отбрасываются grammY. Нужен HTTPS-домен с валидным сертификатом.

## Проверка здоровья `/health`

```bash
curl -i localhost:3000/health
```

- `200` и `{"status":"ok","db":"ok","uptime":123}` — сервис и БД живы.
- `503` и `{"status":"error","db":"error"}` — БД недоступна (ошибка пишется в лог).
- Любой другой путь — `404`.

Подходит для внешнего мониторинга; при желании добавляется в `healthcheck` сервиса `bot` в docker-compose.

## Резервные копии и cron

`bun run backup` запускает `scripts/backup.sh`: `pg_dump --format=custom --no-owner` в `$BACKUP_DIR/marivanna-ГГГГ-ММ-ДД_ЧЧ-ММ-СС.dump`, затем удаляет дампы старше `RETENTION_DAYS` (по умолчанию 14 дней).

Требуется `pg_dump` в `PATH` (пакет `postgresql-client`; в Docker-образе он уже установлен). `DATABASE_URL` обязателен.

```bash
bun run backup
# Бэкап: ./backups/marivanna-2026-12-08_04-00-00.dump (хранение 14 дней)
```

`BACKUP_DIR` и `RETENTION_DAYS` читаются из окружения: без них дампы пишутся в `./backups` и хранятся 14 дней.

Восстановление в чистую базу:

```bash
createdb -h localhost -U postgres marivanna_restore
pg_restore --no-owner --no-privileges \
  --dbname="postgresql://postgres:postgres@localhost:5432/marivanna_restore" \
  backups/marivanna-2026-12-08_04-00-00.dump
```

### Cron на хосте

```cron
# каждый день в 04:00, лог рядом с проектом
0 4 * * * cd /srv/marivanna-bot && /usr/local/bin/bun run backup >> /var/log/marivanna-backup.log 2>&1
```

В cron нужен **абсолютный** путь к `bun`: узнать его командой `command -v bun` — для установки через `curl` это обычно `~/.bun/bin/bun`, в образе `oven/bun` — `/usr/local/bin/bun`. `bun run` подхватывает `.env` из каталога проекта. Если вызывать `bash scripts/backup.sh` напрямую, `DATABASE_URL` (и при необходимости `BACKUP_DIR`) нужно экспортировать в crontab или в обёртке.

### Cron при запуске в Docker

```cron
0 4 * * * cd /srv/marivanna-bot && docker compose exec -T bot bun run backup >> /var/log/marivanna-backup.log 2>&1
```

Дампы в этом случае пишутся внутри контейнера (`/app/backups`) — каталог стоит вынести в volume, иначе он пропадёт при пересоздании контейнера.

## Docker

```bash
docker compose up -d --build
```

- `db` — `postgres:15`, данные в volume `pgdata`, healthcheck `pg_isready`.
- `bot` — собирается из `Dockerfile` (Bun + `postgresql-client` для бэкапов), читает `.env`, получает `DATABASE_URL` на сервис `db`, при старте выполняет `db:migrate`, `seed` и `start`, перезапускается `unless-stopped`.
- `/health` доступен на `http://localhost:3000/health`.

## Тесты и проверки

```bash
bun run typecheck    # tsc --noEmit
bun run test         # vitest: 64 теста
bun run build        # сборка в dist/
```

Тестам нужна PostgreSQL-база из `DATABASE_URL`: они сами создают тестовую категорию и чистят рабочие таблицы перед каждым тестом, поэтому отдельная тестовая база надёжнее основной:

```bash
export DATABASE_URL="postgresql://postgres:postgres@localhost:5432/marivanna_test"
bun run db:migrate
bun run test
```

Покрыты деньги и парсинг, сессии и корзина, заказы и счёт, служебные позиции, вызовы, инвайты и роли, стоп-лист и цены, ночной джоб, `/health`, плюс ботовые сценарии и все критерии приёмки AC-01…AC-19.

## Роли и команды

| Роль | Как получить | Что может |
|---|---|---|
| `client` | по умолчанию | меню, общая корзина стола, заказ, вызовы, «Мой заказ», счёт |
| `waiter` | `/invite waiter 24h` → `/staff <код>` | заказы, служебные позиции, `/tables`, закрытие счёта |
| `hookah_master` | `/invite hookah_master 24h` → `/staff <код>` | карточки кальянов в общем чате; команд у роли нет (карточки видит вся группа) |
| `admin` | `ADMIN_TELEGRAM_IDS` или инвайт | всё выше + роли, стоп-лист, цены, `/close`, `/audit`, `/qr` |

| Команда | Кто | Действие |
|---|---|---|
| `/start` | все | выбор стола (1–7) или deep-link `?start=t3` |
| `/tables` | персонал | список открытых столов |
| `/invite <role> <TTL>` | админ | одноразовый инвайт (`30m`, `24h`, `7d`) |
| `/staff <код>` | сотрудник | активировать инвайт и получить роль |
| `/revoke <telegram_id>` | админ | снять роль до клиента |
| `/stoplist` | админ | скрыть/вернуть позиции |
| `/price <id> <руб>` | админ | изменить цену (пишется в аудит) |
| `/close <стол>` | админ | принудительно закрыть стол |
| `/audit [N]` | админ | последние записи аудита |
| `/qr <стол>` | админ | PNG QR-кода со ссылкой `?start=tN` для печати |
| `/cancel` | у кого есть незаконченный ввод | выйти из многошагового ввода (сумма боя посуды, часы PS5) |

## Структура

```
src/
├── index.ts            запуск: env → db → bot (polling/webhook) → /health
├── config/env.ts        zod-схема окружения
├── http/server.ts       /health и маршрут вебхука
├── db/                  схема, клиент, миграции
├── core/                деньги, ошибки, сервисы (сессии, меню, корзина,
│                        заказы, счёт, вызовы, роли, столы, состояния)
├── bot/                 bot.ts, тексты, клавиатуры, обработчики, middleware
└── jobs/cleanup.ts      ночной джоб: сессии >12 ч, зависшие вызовы
data/menu.json           каталог: цены, состав, видимость
scripts/seed.ts          идемпотентный сид
scripts/backup.sh        pg_dump + ротация
tests/                   vitest
```
