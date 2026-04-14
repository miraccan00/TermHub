import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import session from 'express-session';
import type { Server } from 'node:http';
import { initEncryptionKey } from '../../server/crypto.js';
import { initDatabase, getDb } from '../../server/db.js';
import authRoutes from '../../server/routes/auth.js';
import connectionRoutes from '../../server/routes/connections.js';
import folderRoutes from '../../server/routes/folders.js';
import csvRoutes from '../../server/routes/csv.js';

let counter = 0;

interface TestContext {
  baseUrl: string;
  server: Server;
  dbPath: string;
  cookie: string | null;
  request: (method: string, path: string, body?: unknown) => Promise<Response>;
  login: (username?: string, password?: string) => Promise<void>;
  cleanup: () => void;
}

export async function createTestServer(): Promise<TestContext> {
  counter++;
  const dbPath = path.join(process.cwd(), 'data', `integration-${process.pid}-${counter}.db`);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

  initEncryptionKey(`integration-test-key-${counter}`);
  initDatabase(dbPath);

  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use(session({
    secret: 'test-session-secret',
    resave: false,
    saveUninitialized: false,
  }));
  app.use('/api/auth', authRoutes);
  app.use('/api/connections', connectionRoutes);
  app.use('/api/folders', folderRoutes);
  app.use('/api/csv', csvRoutes);

  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://localhost:${port}`;

  const ctx: TestContext = {
    baseUrl,
    server,
    dbPath,
    cookie: null,

    async request(method: string, urlPath: string, body?: unknown) {
      const opts: RequestInit = {
        method,
        headers: { 'Content-Type': 'application/json' } as Record<string, string>,
      };
      if (body) opts.body = JSON.stringify(body);
      if (ctx.cookie) (opts.headers as Record<string, string>).Cookie = ctx.cookie;
      return fetch(`${baseUrl}${urlPath}`, opts);
    },

    async login(username = 'admin', password = 'admin') {
      const res = await ctx.request('POST', '/api/auth/login', { username, password });
      ctx.cookie = res.headers.get('set-cookie');
    },

    cleanup() {
      server.close();
      try { getDb().close(); } catch { /* ok */ }
      if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
    },
  };

  return ctx;
}
