import { and, eq, ne, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { menuCategories, menuItems } from '../../db/schema';

export type CategoryView = { id: number; name: string; itemsCount: number };
export type ItemView = {
  id: number;
  name: string;
  priceRub: number;
  kind: 'regular' | 'hookah' | 'service';
};

/** Категории, в которых есть хотя бы одна активная клиентская позиция (ТЗ 7.3). */
export async function getVisibleCategories(db: Db): Promise<CategoryView[]> {
  return db
    .select({
      id: menuCategories.id,
      name: menuCategories.name,
      itemsCount: sql<number>`count(${menuItems.id})::int`,
    })
    .from(menuCategories)
    .innerJoin(
      menuItems,
      and(
        eq(menuItems.categoryId, menuCategories.id),
        eq(menuItems.isActive, true),
        eq(menuItems.isVisibleToClient, true),
      ),
    )
    .where(eq(menuCategories.isActive, true))
    .groupBy(menuCategories.id, menuCategories.name, menuCategories.sortOrder)
    .orderBy(menuCategories.sortOrder, menuCategories.name);
}

export async function getVisibleCategory(
  db: Db,
  categoryId: number,
): Promise<{ id: number; name: string } | null> {
  const [row] = await db
    .select({ id: menuCategories.id, name: menuCategories.name })
    .from(menuCategories)
    .where(and(eq(menuCategories.id, categoryId), eq(menuCategories.isActive, true)))
    .limit(1);
  return row ?? null;
}

export async function getVisibleItems(db: Db, categoryId: number): Promise<ItemView[]> {
  return db
    .select({
      id: menuItems.id,
      name: menuItems.name,
      priceRub: menuItems.priceRub,
      kind: menuItems.kind,
    })
    .from(menuItems)
    .where(
      and(
        eq(menuItems.categoryId, categoryId),
        eq(menuItems.isActive, true),
        eq(menuItems.isVisibleToClient, true),
      ),
    )
    .orderBy(menuItems.sortOrder, menuItems.name);
}

export async function getMenuItem(db: Db, itemId: number) {
  const [row] = await db.select().from(menuItems).where(eq(menuItems.id, itemId)).limit(1);
  return row ?? null;
}

/** Полный каталог для официанта (7.8): активные категории без учёта видимости клиенту. */
export async function getActiveCategories(db: Db): Promise<CategoryView[]> {
  return db
    .select({
      id: menuCategories.id,
      name: menuCategories.name,
      itemsCount: sql<number>`count(${menuItems.id})::int`,
    })
    .from(menuCategories)
    .innerJoin(
      menuItems,
      and(eq(menuItems.categoryId, menuCategories.id), eq(menuItems.isActive, true)),
    )
    .where(eq(menuCategories.isActive, true))
    .groupBy(menuCategories.id, menuCategories.name, menuCategories.sortOrder)
    .orderBy(menuCategories.sortOrder, menuCategories.name);
}

export type ServiceItemView = {
  id: number;
  name: string;
  priceRub: number;
  priceType: 'fixed' | 'manual';
};

/** Служебные позиции для персонала (ТЗ 7.9): бой посуды, PS5 и т.п. */
export async function getServiceItems(db: Db): Promise<ServiceItemView[]> {
  return db
    .select({
      id: menuItems.id,
      name: menuItems.name,
      priceRub: menuItems.priceRub,
      priceType: menuItems.priceType,
    })
    .from(menuItems)
    .where(and(eq(menuItems.isActive, true), eq(menuItems.kind, 'service')))
    .orderBy(menuItems.sortOrder, menuItems.name);
}

export type AdminItemView = {
  id: number;
  name: string;
  priceRub: number;
  priceType: 'fixed' | 'manual';
  isActive: boolean;
  kind: 'regular' | 'hookah' | 'service';
};

/** Стоп-лист админа (7.13): все активные категории и все их позиции, включая скрытые. */
export async function getAdminCategories(db: Db): Promise<CategoryView[]> {
  return db
    .select({
      id: menuCategories.id,
      name: menuCategories.name,
      itemsCount: sql<number>`count(${menuItems.id})::int`,
    })
    .from(menuCategories)
    .innerJoin(menuItems, eq(menuItems.categoryId, menuCategories.id))
    .where(eq(menuCategories.isActive, true))
    .groupBy(menuCategories.id, menuCategories.name, menuCategories.sortOrder)
    .orderBy(menuCategories.sortOrder, menuCategories.name);
}

export async function getAdminItems(db: Db, categoryId: number): Promise<AdminItemView[]> {
  return db
    .select({
      id: menuItems.id,
      name: menuItems.name,
      priceRub: menuItems.priceRub,
      priceType: menuItems.priceType,
      isActive: menuItems.isActive,
      kind: menuItems.kind,
    })
    .from(menuItems)
    .where(eq(menuItems.categoryId, categoryId))
    .orderBy(menuItems.sortOrder, menuItems.name);
}

/** Активные позиции категории без служебных (их добавляют через 7.9). */
export async function getActiveItems(db: Db, categoryId: number): Promise<ItemView[]> {
  return db
    .select({
      id: menuItems.id,
      name: menuItems.name,
      priceRub: menuItems.priceRub,
      kind: menuItems.kind,
    })
    .from(menuItems)
    .where(
      and(
        eq(menuItems.categoryId, categoryId),
        eq(menuItems.isActive, true),
        ne(menuItems.kind, 'service'),
      ),
    )
    .orderBy(menuItems.sortOrder, menuItems.name);
}
