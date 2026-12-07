import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadDatabaseUrl } from '../config/env';
import { createDb } from './client';

const migrationsFolder = fileURLToPath(new URL('./migrations', import.meta.url));
const { pool, db } = createDb(loadDatabaseUrl());

try {
  await migrate(db, { migrationsFolder });
  console.log(`Миграции применены: ${migrationsFolder}`);
} finally {
  await pool.end();
}
