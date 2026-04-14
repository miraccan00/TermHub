import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestServer } from './setup.js';

let ctx: Awaited<ReturnType<typeof createTestServer>>;

beforeAll(async () => {
  ctx = await createTestServer();
  await ctx.login();
});
afterAll(() => ctx.cleanup());

describe('Connections API Integration', () => {
  let connId: number;

  describe('POST /api/connections', () => {
    it('should create a connection and return its ID', async () => {
      // Arrange
      const data = {
        name: 'Integration Server',
        host: '192.168.50.10',
        port: 2222,
        username: 'deploy',
        authType: 'password',
        credential: 'deploy-pass',
        tags: ['integration', 'test'],
        notes: 'Created by integration test',
      };

      // Act
      const res = await ctx.request('POST', '/api/connections', data);
      const body = await res.json();

      // Assert
      expect(res.status).toBe(201);
      expect(body.success).toBe(true);
      expect(body.data.id).toBeGreaterThan(0);
      connId = body.data.id;
    });

    it('should reject missing required fields', async () => {
      // Arrange
      const incomplete = { name: 'Missing Host' };

      // Act
      const res = await ctx.request('POST', '/api/connections', incomplete);

      // Assert
      expect(res.status).toBe(422);
    });

    it('should reject invalid port', async () => {
      // Arrange
      const data = { name: 'X', host: '1.2.3.4', username: 'x', port: 99999 };

      // Act
      const res = await ctx.request('POST', '/api/connections', data);

      // Assert
      expect(res.status).toBe(422);
    });

    it('should reject port 0', async () => {
      // Arrange
      const data = { name: 'X', host: '1.2.3.4', username: 'x', port: 0 };

      // Act
      const res = await ctx.request('POST', '/api/connections', data);

      // Assert
      expect(res.status).toBe(422);
    });
  });

  describe('GET /api/connections', () => {
    it('should list all connections for the user', async () => {
      // Arrange (connection created above)

      // Act
      const res = await ctx.request('GET', '/api/connections');
      const body = await res.json();

      // Assert
      expect(res.status).toBe(200);
      expect(body.data.length).toBeGreaterThanOrEqual(1);

      const conn = body.data.find((c: { id: number }) => c.id === connId);
      expect(conn.name).toBe('Integration Server');
      expect(conn.tags).toEqual(['integration', 'test']);
    });

    it('should not expose credentials in list view', async () => {
      // Arrange & Act
      const res = await ctx.request('GET', '/api/connections');
      const body = await res.json();

      // Assert
      const conn = body.data.find((c: { id: number }) => c.id === connId);
      expect(conn).not.toHaveProperty('credential');
      expect(conn).not.toHaveProperty('encrypted_credential');
    });
  });

  describe('GET /api/connections/:id', () => {
    it('should return connection detail with decrypted credential', async () => {
      // Arrange & Act
      const res = await ctx.request('GET', `/api/connections/${connId}`);
      const body = await res.json();

      // Assert
      expect(res.status).toBe(200);
      expect(body.data.credential).toBe('deploy-pass');
    });

    it('should return 404 for non-existent connection', async () => {
      // Arrange & Act
      const res = await ctx.request('GET', '/api/connections/99999');

      // Assert
      expect(res.status).toBe(404);
    });
  });

  describe('PUT /api/connections/:id', () => {
    it('should update specific fields', async () => {
      // Arrange
      const updates = { name: 'Updated Integration Server' };

      // Act
      const res = await ctx.request('PUT', `/api/connections/${connId}`, updates);

      // Assert
      expect(res.status).toBe(200);

      const getRes = await ctx.request('GET', `/api/connections/${connId}`);
      const body = await getRes.json();
      expect(body.data.name).toBe('Updated Integration Server');
      expect(body.data.credential).toBe('deploy-pass'); // unchanged
    });

    it('should reject invalid port on update', async () => {
      // Arrange & Act
      const res = await ctx.request('PUT', `/api/connections/${connId}`, { port: -1 });

      // Assert
      expect(res.status).toBe(422);
    });

    it('should return 404 for non-existent connection', async () => {
      // Arrange & Act
      const res = await ctx.request('PUT', '/api/connections/99999', { name: 'X' });

      // Assert
      expect(res.status).toBe(404);
    });
  });

  describe('DELETE /api/connections/:id', () => {
    it('should delete a connection', async () => {
      // Arrange (connId exists)

      // Act
      const res = await ctx.request('DELETE', `/api/connections/${connId}`);

      // Assert
      expect(res.status).toBe(200);

      const getRes = await ctx.request('GET', `/api/connections/${connId}`);
      expect(getRes.status).toBe(404);
    });

    it('should return 404 for already deleted connection', async () => {
      // Arrange & Act
      const res = await ctx.request('DELETE', `/api/connections/${connId}`);

      // Assert
      expect(res.status).toBe(404);
    });
  });

  describe('unauthenticated access', () => {
    it('should reject all endpoints without session', async () => {
      // Arrange
      const savedCookie = ctx.cookie;
      ctx.cookie = null;

      // Act
      const results = await Promise.all([
        ctx.request('GET', '/api/connections'),
        ctx.request('POST', '/api/connections', { name: 'X', host: 'X', username: 'X' }),
        ctx.request('GET', '/api/connections/1'),
        ctx.request('PUT', '/api/connections/1', { name: 'X' }),
        ctx.request('DELETE', '/api/connections/1'),
      ]);

      // Assert
      results.forEach(res => expect(res.status).toBe(401));

      ctx.cookie = savedCookie;
    });
  });
});
