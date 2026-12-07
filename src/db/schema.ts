import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const id = () => bigserial('id', { mode: 'number' }).primaryKey();
const fkUser = (name: string) => bigint(name, { mode: 'number' }).references(() => users.id);

export const userRoleEnum = pgEnum('user_role', ['client', 'waiter', 'admin', 'hookah_master']);
export const sessionStatusEnum = pgEnum('session_status', ['open', 'closed']);
export const menuPriceTypeEnum = pgEnum('menu_price_type', ['fixed', 'manual']);
export const menuKindEnum = pgEnum('menu_kind', ['regular', 'hookah', 'service']);
export const orderStatusEnum = pgEnum('order_status', ['pending', 'confirmed', 'cancelled']);
export const orderOriginEnum = pgEnum('order_origin', ['client', 'staff']);
export const billStatusEnum = pgEnum('bill_status', ['open', 'payment_requested', 'paid']);
export const callTypeEnum = pgEnum('call_type', ['waiter', 'hookah_master']);
export const callStatusEnum = pgEnum('call_status', ['pending', 'acknowledged', 'resolved']);

/** 5.1. Пользователи и роли */
export const users = pgTable('users', {
  id: id(),
  telegramId: bigint('telegram_id', { mode: 'number' }).notNull().unique(),
  username: text('username'),
  firstName: text('first_name').notNull(),
  role: userRoleEnum('role').notNull().default('client'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const staffInvites = pgTable(
  'staff_invites',
  {
    code: text('code').primaryKey(),
    role: userRoleEnum('role').notNull(),
    createdBy: fkUser('created_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    expiresAt: ts('expires_at').notNull(),
    usedBy: fkUser('used_by'),
    usedAt: ts('used_at'),
  },
  (t) => [check('staff_invites_role_not_client', sql`${t.role} <> 'client'`)],
);

/** 5.2. Сессии стола */
export const tableSessions = pgTable(
  'table_sessions',
  {
    id: id(),
    tableNumber: smallint('table_number').notNull(),
    status: sessionStatusEnum('status').notNull().default('open'),
    openedBy: fkUser('opened_by'),
    openedAt: ts('opened_at').notNull().defaultNow(),
    closedBy: fkUser('closed_by'),
    closedAt: ts('closed_at'),
    closeReason: text('close_reason'),
  },
  (t) => [
    check('table_sessions_table_number_range', sql`${t.tableNumber} BETWEEN 1 AND 7`),
    check(
      'table_sessions_close_reason_check',
      sql`${t.closeReason} IN ('paid','force','auto')`,
    ),
    check(
      'table_sessions_closed_at_status_check',
      sql`(${t.status} = 'closed') = (${t.closedAt} IS NOT NULL)`,
    ),
    uniqueIndex('one_open_session_per_table')
      .on(t.tableNumber)
      .where(sql`${t.status} = 'open'`),
  ],
);

export const sessionMembers = pgTable(
  'session_members',
  {
    id: id(),
    sessionId: bigint('session_id', { mode: 'number' })
      .notNull()
      .references(() => tableSessions.id, { onDelete: 'cascade' }),
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => users.id),
    joinedAt: ts('joined_at').notNull().defaultNow(),
    leftAt: ts('left_at'),
  },
  (t) => [
    unique('session_members_session_user_unique').on(t.sessionId, t.userId),
    uniqueIndex('one_active_session_per_user')
      .on(t.userId)
      .where(sql`${t.leftAt} IS NULL`),
  ],
);

/** 5.3. Меню */
export const menuCategories = pgTable('menu_categories', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull().default(100),
  isActive: boolean('is_active').notNull().default(true),
});

export const menuItems = pgTable(
  'menu_items',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    categoryId: integer('category_id')
      .notNull()
      .references(() => menuCategories.id),
    kind: menuKindEnum('kind').notNull().default('regular'),
    name: text('name').notNull(),
    priceRub: bigint('price_rub', { mode: 'number' }).notNull().default(0),
    priceType: menuPriceTypeEnum('price_type').notNull().default('fixed'),
    minPriceRub: bigint('min_price_rub', { mode: 'number' }).notNull().default(0),
    description: text('description'),
    isVisibleToClient: boolean('is_visible_to_client').notNull().default(true),
    isActive: boolean('is_active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(100),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check('menu_items_price_rub_check', sql`${t.priceRub} >= 0`),
    check('menu_items_min_price_rub_check', sql`${t.minPriceRub} >= 0`),
    check(
      'menu_items_service_hidden_check',
      sql`${t.kind} <> 'service' OR ${t.isVisibleToClient} = FALSE`,
    ),
    index('menu_items_category_sort_idx').on(t.categoryId, t.sortOrder),
    uniqueIndex('menu_item_unique_name').on(t.categoryId, sql`lower(${t.name})`),
  ],
);

/** 5.4. Заказы */
export const orders = pgTable(
  'orders',
  {
    id: id(),
    sessionId: bigint('session_id', { mode: 'number' })
      .notNull()
      .references(() => tableSessions.id),
    createdBy: fkUser('created_by'),
    origin: orderOriginEnum('origin').notNull().default('client'),
    status: orderStatusEnum('status').notNull().default('pending'),
    totalRub: bigint('total_rub', { mode: 'number' }).notNull().default(0),
    note: text('note'),
    createdAt: ts('created_at').notNull().defaultNow(),
    confirmedAt: ts('confirmed_at'),
    confirmedBy: fkUser('confirmed_by'),
    cancelledAt: ts('cancelled_at'),
    cancelledBy: fkUser('cancelled_by'),
    cancelReason: text('cancel_reason'),
    staffChatId: bigint('staff_chat_id', { mode: 'number' }),
    staffMessageId: bigint('staff_message_id', { mode: 'number' }),
  },
  (t) => [
    check('orders_total_rub_check', sql`${t.totalRub} >= 0`),
    index('orders_session_status_idx').on(t.sessionId, t.status),
    index('orders_created_at_idx').on(t.createdAt),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: id(),
    orderId: bigint('order_id', { mode: 'number' })
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    menuItemId: bigint('menu_item_id', { mode: 'number' })
      .notNull()
      .references(() => menuItems.id, { onDelete: 'restrict' }),
    nameSnapshot: text('name_snapshot').notNull(),
    quantity: integer('quantity').notNull(),
    priceRub: bigint('price_rub', { mode: 'number' }).notNull(),
    source: orderOriginEnum('source').notNull().default('client'),
    note: text('note'),
  },
  (t) => [
    check('order_items_quantity_check', sql`${t.quantity} > 0`),
    check('order_items_price_rub_check', sql`${t.priceRub} >= 0`),
    index('order_items_order_idx').on(t.orderId),
    index('order_items_menu_item_idx').on(t.menuItemId),
  ],
);

/** 5.5. Корзина, счёт, вызовы, состояния, аудит */
export const carts = pgTable(
  'carts',
  {
    id: id(),
    sessionId: bigint('session_id', { mode: 'number' })
      .notNull()
      .references(() => tableSessions.id, { onDelete: 'cascade' }),
    menuItemId: bigint('menu_item_id', { mode: 'number' })
      .notNull()
      .references(() => menuItems.id),
    quantity: integer('quantity').notNull(),
    updatedBy: fkUser('updated_by'),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check('carts_quantity_check', sql`${t.quantity} > 0`),
    unique('carts_session_item_unique').on(t.sessionId, t.menuItemId),
  ],
);

export const bills = pgTable('bills', {
  id: id(),
  sessionId: bigint('session_id', { mode: 'number' })
    .notNull()
    .unique()
    .references(() => tableSessions.id),
  status: billStatusEnum('status').notNull().default('open'),
  totalRub: bigint('total_rub', { mode: 'number' }).notNull().default(0),
  createdAt: ts('created_at').notNull().defaultNow(),
  requestedAt: ts('requested_at'),
  requestedBy: fkUser('requested_by'),
  paidAt: ts('paid_at'),
  paidBy: fkUser('paid_by'),
  exportedAt: ts('exported_at'),
});

export const staffCalls = pgTable(
  'staff_calls',
  {
    id: id(),
    sessionId: bigint('session_id', { mode: 'number' })
      .notNull()
      .references(() => tableSessions.id, { onDelete: 'cascade' }),
    callType: callTypeEnum('call_type').notNull(),
    status: callStatusEnum('status').notNull().default('pending'),
    createdBy: fkUser('created_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    acknowledgedAt: ts('acknowledged_at'),
    acknowledgedBy: fkUser('acknowledged_by'),
    resolvedAt: ts('resolved_at'),
    resolvedBy: fkUser('resolved_by'),
  },
  (t) => [
    uniqueIndex('one_pending_call_per_type')
      .on(t.sessionId, t.callType)
      .where(sql`${t.status} = 'pending'`),
  ],
);

export const userStates = pgTable('user_states', {
  userId: bigint('user_id', { mode: 'number' })
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  state: text('state').notNull(),
  payload: jsonb('payload')
    .notNull()
    .default(sql`'{}'::jsonb`),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const auditLog = pgTable(
  'audit_log',
  {
    id: id(),
    actorId: fkUser('actor_id'),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: bigint('entity_id', { mode: 'number' }),
    payload: jsonb('payload')
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('audit_log_created_at_idx').on(t.createdAt),
    index('audit_log_entity_idx').on(t.entity, t.entityId),
  ],
);
