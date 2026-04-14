import fs from 'node:fs';
import path from 'node:path';
import { initEncryptionKey } from '../server/crypto.js';
import { initDatabase, getDb } from '../server/db.js';

let counter = 0;

export function setupTestDb(): { dbPath: string; cleanup: () => void } {
  counter++;
  const dbPath = path.join(process.cwd(), 'data', `test-${process.pid}-${counter}.db`);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

  initEncryptionKey(`test-encryption-key-${counter}`);
  initDatabase(dbPath);

  return {
    dbPath,
    cleanup() {
      try { getDb().close(); } catch { /* ok */ }
      if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
    },
  };
}
