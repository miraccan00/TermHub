import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { setupTestDb } from '../helpers.js';
import {
  authenticateUser, changePassword,
  listConnections, getConnection, createConnection, updateConnection, deleteConnection,
  listFolders, createFolder, deleteFolder, findOrCreateFolder,
} from '../../server/db.js';

let cleanup: () => void;

beforeAll(() => {
  const ctx = setupTestDb();
  cleanup = ctx.cleanup;
});

afterAll(() => cleanup());

describe('User Authentication', () => {
  it('should authenticate with default admin credentials', () => {
    // Arrange
    const username = 'admin';
    const password = 'admin';

    // Act
    const user = authenticateUser(username, password);

    // Assert
    expect(user).not.toBeNull();
    expect(user!.username).toBe('admin');
    expect(user!.mustChangePassword).toBe(true);
  });

  it('should reject invalid password', () => {
    // Arrange & Act
    const user = authenticateUser('admin', 'wrong-password');

    // Assert
    expect(user).toBeNull();
  });

  it('should reject non-existent user', () => {
    // Arrange & Act
    const user = authenticateUser('nonexistent', 'password');

    // Assert
    expect(user).toBeNull();
  });

  it('should change password and authenticate with new one', () => {
    // Arrange
    const user = authenticateUser('admin', 'admin')!;
    const newPassword = 'new-secure-password-123';

    // Act
    changePassword(user.id, newPassword);
    const withNew = authenticateUser('admin', newPassword);
    const withOld = authenticateUser('admin', 'admin');

    // Assert
    expect(withNew).not.toBeNull();
    expect(withNew!.mustChangePassword).toBe(false);
    expect(withOld).toBeNull();

    // Restore for other tests
    changePassword(user.id, 'admin');
  });
});

describe('Connection CRUD', () => {
  let userId: number;
  let connId: number;

  beforeAll(() => {
    userId = authenticateUser('admin', 'admin')!.id;
  });

  it('should create a connection with encrypted credential', () => {
    // Arrange
    const data = {
      name: 'Web Server',
      host: '192.168.1.100',
      port: 22,
      username: 'root',
      authType: 'password' as const,
      credential: 'super-secret',
      tags: ['production', 'web'],
      notes: 'Main web server',
    };

    // Act
    connId = createConnection(data, userId);

    // Assert
    expect(connId).toBeGreaterThan(0);
  });

  it('should list connections without credentials', () => {
    // Arrange (connection created above)

    // Act
    const connections = listConnections(userId);

    // Assert
    expect(connections.length).toBeGreaterThanOrEqual(1);
    const conn = connections.find(c => c.id === connId)!;
    expect(conn.name).toBe('Web Server');
    expect(conn).not.toHaveProperty('credential');
    expect(conn).not.toHaveProperty('encrypted_credential');
  });

  it('should get a single connection with decrypted credential', () => {
    // Arrange & Act
    const conn = getConnection(connId, userId);

    // Assert
    expect(conn).not.toBeNull();
    expect(conn!.credential).toBe('super-secret');
    expect(conn!.tags).toEqual(['production', 'web']);
  });

  it('should return null for wrong user ID', () => {
    // Arrange & Act
    const conn = getConnection(connId, 9999);

    // Assert
    expect(conn).toBeNull();
  });

  it('should update specific fields without affecting others', () => {
    // Arrange
    const updates = { name: 'Updated Web Server', host: '10.0.0.1' };

    // Act
    const ok = updateConnection(connId, updates, userId);
    const conn = getConnection(connId, userId);

    // Assert
    expect(ok).toBe(true);
    expect(conn!.name).toBe('Updated Web Server');
    expect(conn!.host).toBe('10.0.0.1');
    expect(conn!.credential).toBe('super-secret');
    expect(conn!.port).toBe(22);
  });

  it('should update credential independently', () => {
    // Arrange
    const updates = { credential: 'new-secret' };

    // Act
    updateConnection(connId, updates, userId);
    const conn = getConnection(connId, userId);

    // Assert
    expect(conn!.credential).toBe('new-secret');
  });

  it('should update tags', () => {
    // Arrange
    const updates = { tags: ['staging'] };

    // Act
    updateConnection(connId, updates, userId);
    const conn = getConnection(connId, userId);

    // Assert
    expect(conn!.tags).toEqual(['staging']);
  });

  it('should return false when updating non-existent connection', () => {
    // Arrange & Act
    const ok = updateConnection(99999, { name: 'X' }, userId);

    // Assert
    expect(ok).toBe(false);
  });

  it('should delete a connection', () => {
    // Arrange & Act
    const ok = deleteConnection(connId, userId);
    const conn = getConnection(connId, userId);

    // Assert
    expect(ok).toBe(true);
    expect(conn).toBeNull();
  });

  it('should return false when deleting non-existent connection', () => {
    // Arrange & Act
    const ok = deleteConnection(99999, userId);

    // Assert
    expect(ok).toBe(false);
  });

  it('should create connection with private key auth', () => {
    // Arrange
    const data = {
      name: 'Key Server',
      host: '10.0.0.5',
      username: 'deploy',
      authType: 'key' as const,
      credential: '-----BEGIN RSA PRIVATE KEY-----\nfake-key-data\n-----END RSA PRIVATE KEY-----',
    };

    // Act
    const id = createConnection(data, userId);
    const conn = getConnection(id, userId);

    // Assert
    expect(conn!.auth_type).toBe('key');
    expect(conn!.credential).toContain('BEGIN RSA PRIVATE KEY');
  });

  it('should store and return passphrase for encrypted private keys', () => {
    // Arrange
    const data = {
      name: 'Encrypted Key Server',
      host: '10.0.0.6',
      username: 'deploy',
      authType: 'key' as const,
      credential: '-----BEGIN OPENSSH PRIVATE KEY-----\nenc\n-----END OPENSSH PRIVATE KEY-----',
      passphrase: 'my-key-passphrase',
    };

    // Act
    const id = createConnection(data, userId);
    const conn = getConnection(id, userId);

    // Assert
    expect(conn!.passphrase).toBe('my-key-passphrase');
  });

  it('should not expose passphrase in list endpoint', () => {
    // Arrange
    createConnection({
      name: 'List-Pass', host: '10.0.0.7', username: 'u',
      authType: 'key', credential: 'key-data', passphrase: 'secret-pw',
    }, userId);

    // Act
    const list = listConnections(userId);

    // Assert
    expect(list.every(c => !('passphrase' in c))).toBe(true);
  });
});

describe('Folder Operations', () => {
  let userId: number;

  beforeAll(() => {
    userId = authenticateUser('admin', 'admin')!.id;
  });

  it('should create a folder', () => {
    // Arrange & Act
    const id = createFolder('Production', null, userId);

    // Assert
    expect(id).toBeGreaterThan(0);
  });

  it('should list folders alphabetically', () => {
    // Arrange
    createFolder('Staging', null, userId);
    createFolder('Development', null, userId);

    // Act
    const folders = listFolders(userId);

    // Assert
    expect(folders.length).toBeGreaterThanOrEqual(3);
    const names = folders.map(f => f.name);
    expect(names).toEqual([...names].sort());
  });

  it('should delete a folder', () => {
    // Arrange
    const id = createFolder('ToDelete', null, userId);

    // Act
    const ok = deleteFolder(id, userId);
    const remaining = listFolders(userId);

    // Assert
    expect(ok).toBe(true);
    expect(remaining.some(f => f.id === id)).toBe(false);
  });

  it('should not delete another users folder', () => {
    // Arrange
    const id = createFolder('SomeFolder', null, userId);

    // Act
    const ok = deleteFolder(id, 9999);

    // Assert
    expect(ok).toBe(false);
  });

  it('should find existing folder by name', () => {
    // Arrange
    const id = createFolder('FindMe', null, userId);

    // Act
    const found = findOrCreateFolder('FindMe', userId);

    // Assert
    expect(found).toBe(id);
  });

  it('should create folder if not found', () => {
    // Arrange & Act
    const id = findOrCreateFolder('NewFolder', userId);
    const folders = listFolders(userId);

    // Assert
    expect(id).toBeGreaterThan(0);
    expect(folders.some(f => f.name === 'NewFolder')).toBe(true);
  });
});

describe('Connection-Folder Relationship', () => {
  let userId: number;

  beforeAll(() => {
    userId = authenticateUser('admin', 'admin')!.id;
  });

  it('should associate connection with folder', () => {
    // Arrange
    const folderId = createFolder('RelTest', null, userId);
    const connId = createConnection({
      name: 'FolderConn', host: '1.2.3.4', username: 'u',
      folderId,
    }, userId);

    // Act
    const conn = getConnection(connId, userId);

    // Assert
    expect(conn!.folder_id).toBe(folderId);
  });

  it('should unset folder when folder is deleted (SET NULL)', () => {
    // Arrange
    const folderId = createFolder('WillDelete', null, userId);
    const connId = createConnection({
      name: 'Orphan', host: '1.2.3.5', username: 'u',
      folderId,
    }, userId);

    // Act
    deleteFolder(folderId, userId);
    const conn = getConnection(connId, userId);

    // Assert
    expect(conn!.folder_id).toBeNull();
  });
});
