import type { MiddlewareFn } from 'grammy';
import type { AppContext } from '../context';

const CAPACITY = 30;
const WINDOW_MS = 60_000;
const MAX_TRACKED_USERS = 5_000;

type Bucket = { tokens: number; updatedAt: number };

export function rateLimitMiddleware(): MiddlewareFn<AppContext> {
  const buckets = new Map<number, Bucket>();

  return async (ctx, next) => {
    if (!ctx.callbackQuery) {
      return next();
    }

    const userId = ctx.from?.id;
    if (!userId) {
      return next();
    }

    if (buckets.size > MAX_TRACKED_USERS) {
      buckets.clear();
    }

    const now = Date.now();
    const bucket = buckets.get(userId) ?? { tokens: CAPACITY, updatedAt: now };
    const refill = ((now - bucket.updatedAt) / WINDOW_MS) * CAPACITY;
    bucket.tokens = Math.min(CAPACITY, bucket.tokens + refill);
    bucket.updatedAt = now;

    if (bucket.tokens < 1) {
      buckets.set(userId, bucket);
      await ctx.answerCallbackQuery({ text: 'Слишком часто, подождите немного' });
      return;
    }

    bucket.tokens -= 1;
    buckets.set(userId, bucket);
    await next();
  };
}
