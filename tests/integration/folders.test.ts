import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestServer } from './setup.js';

let ctx: Awaited<ReturnType<typeof createTestServer>>;

beforeAll(async () => {
  ctx = await createTestServer();
  await ctx.login();
});
afterAll(() => ctx.cleanup());

describe('Folders API Integration', () => {
  let folderId: number;

  describe('POST /api/folders', () => {
    it('should create a folder', async () => {
      // Arrange
      const data = { name: 'Production Servers' };

      // Act
      const res = await ctx.request('POST', '/api/folders', data);
      const body = await res.json();

      // Assert
      expect(res.status).toBe(201);
      expect(body.data.id).toBeGreaterThan(0);
      folderId = body.data.id;
    });

    it('should reject empty folder name', async () => {
      // Arrange & Act
      const res = await ctx.request('POST', '/api/folders', { name: '' });

      // Assert
      expect(res.status).toBe(422);
    });

    it('should reject whitespace-only folder name', async () => {
      // Arrange & Act
      const res = await ctx.request('POST', '/api/folders', { name: '   ' });

      // Assert
      expect(res.status).toBe(422);
    });
  });

  describe('GET /api/folders', () => {
    it('should list all folders', async () => {
      // Arrange
      await ctx.request('POST', '/api/folders', { name: 'Staging Servers' });

      // Act
      const res = await ctx.request('GET', '/api/folders');
      const body = await res.json();

      // Assert
      expect(res.status).toBe(200);
      expect(body.data.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('DELETE /api/folders/:id', () => {
    it('should delete a folder', async () => {
      // Arrange (folderId exists)

      // Act
      const res = await ctx.request('DELETE', `/api/folders/${folderId}`);

      // Assert
      expect(res.status).toBe(200);
    });

    it('should return 404 for non-existent folder', async () => {
      // Arrange & Act
      const res = await ctx.request('DELETE', '/api/folders/99999');

      // Assert
      expect(res.status).toBe(404);
    });
  });

  describe('folder-connection relationship', () => {
    it('should unlink connections when folder is deleted', async () => {
      // Arrange
      const folderRes = await ctx.request('POST', '/api/folders', { name: 'TempFolder' });
      const tempFolderId = (await folderRes.json()).data.id;

      const connRes = await ctx.request('POST', '/api/connections', {
        name: 'Linked', host: '1.2.3.4', username: 'u', folderId: tempFolderId,
      });
      const connId = (await connRes.json()).data.id;

      // Act
      await ctx.request('DELETE', `/api/folders/${tempFolderId}`);

      // Assert
      const getRes = await ctx.request('GET', `/api/connections/${connId}`);
      const conn = (await getRes.json()).data;
      expect(conn.folder_id).toBeNull();
    });
  });
});
