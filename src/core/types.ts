import type { users } from '../db/schema';

export type UserRow = typeof users.$inferSelect;
