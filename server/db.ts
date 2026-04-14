import Database from 'better-sqlite3';
import bcrypt from 'bcrypt';
import path from 'node:path';
import { encrypt, decrypt } from './crypto.js';
import type { User, UserSession, Connection, ConnectionView, ConnectionDetail, ConnectionInput, Folder } from './types.js';

let db: Database.Database;

export function initDatabase(dbPath?: string): Database.Database {
  const resolvedPath = dbPath || path.join(process.cwd(), 'data', 'app.db');
  db = new Database(resolvedPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      must_change_password INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      parent_id INTEGER REFERENCES folders(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(name, parent_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS connections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      host TEXT NOT NULL,
      port INTEGER DEFAULT 22,
      username TEXT NOT NULL,
      auth_type TEXT NOT NULL DEFAULT 'password',
      encrypted_credential TEXT,
      encrypted_passphrase TEXT,
      folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tags TEXT DEFAULT '[]',
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);

  migrate();
  ensureDefaultAdmin();
  return db;
}

function migrate(): void {
  const cols = db.prepare("PRAGMA table_info(connections)").all() as { name: string }[];
  if (!cols.some(c => c.name === 'encrypted_passphrase')) {
    db.exec('ALTER TABLE connections ADD COLUMN encrypted_passphrase TEXT');
  }
}

function ensureDefaultAdmin(): void {
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get('admin') as { id: number } | undefined;
  if (!existing) {
    const hash = bcrypt.hashSync('admin', 12);
    db.prepare('INSERT INTO users (username, password_hash, must_change_password) VALUES (?, ?, 1)')
      .run('admin', hash);
  }
}

export function getDb(): Database.Database {
  if (!db) throw new Error('Database not initialized');
  return db;
}

// --- User operations ---

export function authenticateUser(username: string, password: string): UserSession | null {
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as User | undefined;
  if (!user) return null;
  if (!bcrypt.compareSync(password, user.password_hash)) return null;
  return { id: user.id, username: user.username, mustChangePassword: !!user.must_change_password };
}

export function changePassword(userId: number, newPassword: string): void {
  const hash = bcrypt.hashSync(newPassword, 12);
  db.prepare("UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = datetime('now') WHERE id = ?")
    .run(hash, userId);
}

// --- Connection operations ---

export function listConnections(userId: number): ConnectionView[] {
  const rows = db.prepare(
    'SELECT id, name, host, port, username, auth_type, folder_id, tags, notes, created_at, updated_at FROM connections WHERE user_id = ? ORDER BY name'
  ).all(userId) as Connection[];

  return rows.map(r => ({
    id: r.id, name: r.name, host: r.host, port: r.port,
    username: r.username, auth_type: r.auth_type,
    folder_id: r.folder_id, tags: JSON.parse(r.tags) as string[],
    notes: r.notes, created_at: r.created_at, updated_at: r.updated_at,
  }));
}

export function getConnection(id: number, userId: number): ConnectionDetail | null {
  const row = db.prepare('SELECT * FROM connections WHERE id = ? AND user_id = ?').get(id, userId) as Connection | undefined;
  if (!row) return null;
  return {
    id: row.id, name: row.name, host: row.host, port: row.port,
    username: row.username, auth_type: row.auth_type,
    folder_id: row.folder_id, tags: JSON.parse(row.tags) as string[],
    notes: row.notes, created_at: row.created_at, updated_at: row.updated_at,
    credential: row.encrypted_credential ? decrypt(row.encrypted_credential) : null,
    passphrase: row.encrypted_passphrase ? decrypt(row.encrypted_passphrase) : null,
  };
}

export function createConnection(data: ConnectionInput, userId: number): number {
  const encCred = data.credential ? encrypt(data.credential) : null;
  const encPass = data.passphrase ? encrypt(data.passphrase) : null;
  const result = db.prepare(`
    INSERT INTO connections (name, host, port, username, auth_type, encrypted_credential, encrypted_passphrase, folder_id, user_id, tags, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.name, data.host, data.port || 22, data.username,
    data.authType || 'password', encCred, encPass, data.folderId ?? null,
    userId, JSON.stringify(data.tags || []), data.notes || ''
  );
  return Number(result.lastInsertRowid);
}

export function updateConnection(id: number, data: Partial<ConnectionInput>, userId: number): boolean {
  const existing = db.prepare('SELECT id FROM connections WHERE id = ? AND user_id = ?').get(id, userId);
  if (!existing) return false;

  const fieldMap: Record<string, string> = {
    name: 'name', host: 'host', port: 'port',
    username: 'username', authType: 'auth_type', folderId: 'folder_id', notes: 'notes',
  };

  const fields: string[] = [];
  const values: unknown[] = [];

  for (const [key, dbCol] of Object.entries(fieldMap)) {
    const val = data[key as keyof ConnectionInput];
    if (val !== undefined) {
      fields.push(`${dbCol} = ?`);
      values.push(val);
    }
  }

  if (data.tags !== undefined) {
    fields.push('tags = ?');
    values.push(JSON.stringify(data.tags));
  }

  if (data.credential !== undefined) {
    fields.push('encrypted_credential = ?');
    values.push(data.credential ? encrypt(data.credential) : null);
  }

  if (data.passphrase !== undefined) {
    fields.push('encrypted_passphrase = ?');
    values.push(data.passphrase ? encrypt(data.passphrase) : null);
  }

  if (fields.length === 0) return true;

  fields.push("updated_at = datetime('now')");
  values.push(id, userId);

  db.prepare(`UPDATE connections SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`).run(...values);
  return true;
}

export function deleteConnection(id: number, userId: number): boolean {
  const result = db.prepare('DELETE FROM connections WHERE id = ? AND user_id = ?').run(id, userId);
  return result.changes > 0;
}

// --- Folder operations ---

export function listFolders(userId: number): Folder[] {
  return db.prepare('SELECT * FROM folders WHERE user_id = ? ORDER BY name').all(userId) as Folder[];
}

export function createFolder(name: string, parentId: number | null, userId: number): number {
  const result = db.prepare('INSERT INTO folders (name, parent_id, user_id) VALUES (?, ?, ?)')
    .run(name, parentId, userId);
  return Number(result.lastInsertRowid);
}

export function deleteFolder(id: number, userId: number): boolean {
  const result = db.prepare('DELETE FROM folders WHERE id = ? AND user_id = ?').run(id, userId);
  return result.changes > 0;
}

export function findOrCreateFolder(name: string, userId: number): number {
  const existing = db.prepare('SELECT id FROM folders WHERE name = ? AND user_id = ? AND parent_id IS NULL')
    .get(name, userId) as { id: number } | undefined;
  if (existing) return existing.id;
  return createFolder(name, null, userId);
}
