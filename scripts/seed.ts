import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { and, eq, notInArray, sql } from 'drizzle-orm';
import { loadDatabaseUrl } from '../src/config/env';
import { parseRub } from '../src/core/money';
import { createDb } from '../src/db/client';
import { menuCategories, menuItems } from '../src/db/schema';

type RawItem = {
  name: string;
  price_rub: number | string;
  kind?: 'regular' | 'hookah' | 'service';
  price_type?: 'fixed' | 'manual';
  description?: string;
  is_visible_to_client?: boolean;
  is_active?: boolean;
  sort_order?: number;
};

type RawCategory = {
  code: string;
  name: string;
  sort_order?: number;
  is_active?: boolean;
  items: RawItem[];
};

type MenuFile = {
  version: number;
  categories: RawCategory[];
};

const menuPath = fileURLToPath(new URL('../data/menu.json', import.meta.url));
const menu = JSON.parse(readFileSync(menuPath, 'utf8')) as MenuFile;

if (!Array.isArray(menu.categories) || menu.categories.length === 0) {
  throw new Error('data/menu.json: нет ни одной категории');
}

const { pool, db } = createDb(loadDatabaseUrl());

let created = 0;
let updated = 0;
let deactivated = 0;

try {
  await db.transaction(async (tx) => {
    for (const category of menu.categories) {
      const categoryValues = {
        code: category.code,
        name: category.name,
        sortOrder: category.sort_order ?? 100,
        isActive: category.is_active ?? true,
      };

      const [savedCategory] = await tx
        .insert(menuCategories)
        .values(categoryValues)
        .onConflictDoUpdate({
          target: menuCategories.code,
          set: {
            name: categoryValues.name,
            sortOrder: categoryValues.sortOrder,
            isActive: categoryValues.isActive,
          },
        })
        .returning({ id: menuCategories.id });

      if (!savedCategory) {
        throw new Error(`Не удалось сохранить категорию ${category.code}`);
      }

      const namesInFile: string[] = [];

      for (const [index, item] of category.items.entries()) {
        const kind = item.kind ?? 'regular';
        const priceRub = parseRub(String(item.price_rub));
        const priceType = item.price_type ?? 'fixed';
        // Служебные позиции клиенту не видны никогда (CHECK в БД).
        const isVisibleToClient = kind === 'service' ? false : (item.is_visible_to_client ?? true);

        if (priceType === 'manual' && kind !== 'service') {
          throw new Error(
            `Позиция «${item.name}»: price_type='manual' допустим только для kind='service'`,
          );
        }

        namesInFile.push(item.name.toLowerCase());

        const [existing] = await tx
          .select({ id: menuItems.id })
          .from(menuItems)
          .where(
            and(
              eq(menuItems.categoryId, savedCategory.id),
              sql`lower(${menuItems.name}) = lower(${item.name})`,
            ),
          )
          .limit(1);

        const values = {
          categoryId: savedCategory.id,
          kind,
          name: item.name,
          priceRub,
          priceType,
          minPriceRub: 0,
          description: item.description ?? null,
          isVisibleToClient,
          isActive: item.is_active ?? true,
          // Порядок позиций в меню = порядок в data/menu.json.
          sortOrder: item.sort_order ?? (index + 1) * 10,
          updatedAt: new Date(),
        };

        if (existing) {
          await tx.update(menuItems).set(values).where(eq(menuItems.id, existing.id));
          updated += 1;
        } else {
          await tx.insert(menuItems).values(values);
          created += 1;
        }
      }

      if (namesInFile.length > 0) {
        const stale = await tx
          .update(menuItems)
          .set({ isActive: false, updatedAt: new Date() })
          .where(
            and(
              eq(menuItems.categoryId, savedCategory.id),
              notInArray(sql`lower(${menuItems.name})`, namesInFile),
            ),
          )
          .returning({ id: menuItems.id });
        deactivated += stale.length;
      }
    }
  });

  console.log(
    `Сид завершён: создано ${created}, обновлено ${updated}, деактивировано ${deactivated}.`,
  );
} finally {
  await pool.end();
}
