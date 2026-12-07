import type { AddressInfo } from 'node:net';
import pino from 'pino';
import { afterEach, describe, expect, it } from 'vitest';
import { createDb } from '../src/db/client';
import { createAppServer } from '../src/http/server';

const databaseUrl = process.env.DATABASE_URL;
const logger = pino({ level: 'silent' });
const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    await cleanup?.();
  }
});

async function start(databaseUrlToUse: string): Promise<number> {
  const { pool } = createDb(databaseUrlToUse);
  pool.on('error', () => undefined);

  const server = createAppServer({ pool, logger });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;

  cleanups.push(async () => {
    const closed = new Promise<void>((resolve) => server.close(() => resolve()));
    server.closeAllConnections();
    await closed;
    await pool.end();
  });

  return port;
}

describe.skipIf(!databaseUrl)('GET /health', () => {
  it('200, когда БД доступна, и 404 на неизвестный путь', async () => {
    const port = await start(databaseUrl ?? '');

    const health = await fetch(`http://127.0.0.1:${port}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ status: 'ok', db: 'ok' });

    const missing = await fetch(`http://127.0.0.1:${port}/nope`);
    expect(missing.status).toBe(404);
  });

  it('503, когда БД недоступна', async () => {
    const port = await start('postgresql://postgres:postgres@127.0.0.1:1/marivanna');

    const health = await fetch(`http://127.0.0.1:${port}/health`);
    expect(health.status).toBe(503);
    expect(await health.json()).toMatchObject({ status: 'error', db: 'error' });
  });
});
