import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Pool } from 'pg';
import type { Logger } from 'pino';

export type WebhookHandler = (
  req: IncomingMessage,
  res: ServerResponse,
) => void | Promise<void>;

export type AppServerOptions = {
  pool: Pool;
  logger: Logger;
  webhookPath?: string | null;
  webhookHandler?: WebhookHandler | null;
};

export function createAppServer(options: AppServerOptions): Server {
  const { pool, logger, webhookPath = null, webhookHandler = null } = options;

  const server = createServer((req, res) => {
    route(req, res).catch((error: unknown) => {
      logger.error({ err: error }, 'Необработанная ошибка HTTP-запроса');
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ status: 'error' }));
    });
  });

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/health') {
      try {
        await pool.query('SELECT 1');
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({ status: 'ok', db: 'ok', uptime: Math.floor(process.uptime()) }),
        );
      } catch (error) {
        logger.error({ err: error }, 'Healthcheck: БД недоступна');
        res.writeHead(503, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ status: 'error', db: 'error' }));
      }
      return;
    }

    if (
      webhookHandler &&
      webhookPath &&
      req.method === 'POST' &&
      url.pathname === webhookPath
    ) {
      await webhookHandler(req, res);
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'not found' }));
  }

  return server;
}
