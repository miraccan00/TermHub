import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestServer } from './setup.js';

let ctx: Awaited<ReturnType<typeof createTestServer>>;

beforeAll(async () => { ctx = await createTestServer(); });
afterAll(() => ctx.cleanup());

describe('Auth API Integration', () => {
  describe('POST /api/auth/login', () => {
    it('should authenticate with valid credentials and set session cookie', async () => {
      // Arrange
      const credentials = { username: 'admin', password: 'admin' };

      // Act
      const res = await ctx.request('POST', '/api/auth/login', credentials);
      const data = await res.json();

      // Assert
      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.data.username).toBe('admin');
      expect(data.data.mustChangePassword).toBe(true);
      expect(res.headers.get('set-cookie')).toBeTruthy();

      ctx.cookie = res.headers.get('set-cookie');
    });

    it('should reject invalid credentials with 401', async () => {
      // Arrange
      const credentials = { username: 'admin', password: 'wrong' };

      // Act
      const res = await ctx.request('POST', '/api/auth/login', credentials);
      const data = await res.json();

      // Assert
      expect(res.status).toBe(401);
      expect(data.success).toBe(false);
      expect(data.error).toBe('Invalid credentials');
    });

    it('should reject missing fields with 422', async () => {
      // Arrange
      const incomplete = { username: 'admin' };

      // Act
      const res = await ctx.request('POST', '/api/auth/login', incomplete);

      // Assert
      expect(res.status).toBe(422);
    });
  });

  describe('GET /api/auth/me', () => {
    it('should return current user when authenticated', async () => {
      // Arrange (logged in above)

      // Act
      const res = await ctx.request('GET', '/api/auth/me');
      const data = await res.json();

      // Assert
      expect(res.status).toBe(200);
      expect(data.data.username).toBe('admin');
    });

    it('should return 401 when not authenticated', async () => {
      // Arrange
      const savedCookie = ctx.cookie;
      ctx.cookie = null;

      // Act
      const res = await ctx.request('GET', '/api/auth/me');

      // Assert
      expect(res.status).toBe(401);

      ctx.cookie = savedCookie;
    });
  });

  describe('POST /api/auth/change-password', () => {
    it('should reject password shorter than 8 characters', async () => {
      // Arrange
      const body = { newPassword: 'short' };

      // Act
      const res = await ctx.request('POST', '/api/auth/change-password', body);

      // Assert
      expect(res.status).toBe(422);
    });

    it('should change password successfully', async () => {
      // Arrange
      const body = { newPassword: 'new-strong-password' };

      // Act
      const res = await ctx.request('POST', '/api/auth/change-password', body);
      const data = await res.json();

      // Assert
      expect(res.status).toBe(200);
      expect(data.success).toBe(true);

      // Verify new password works
      ctx.cookie = null;
      const loginRes = await ctx.request('POST', '/api/auth/login', { username: 'admin', password: 'new-strong-password' });
      expect(loginRes.status).toBe(200);
      ctx.cookie = loginRes.headers.get('set-cookie');

      // Restore original password
      await ctx.request('POST', '/api/auth/change-password', { newPassword: 'admin' });
    });
  });

  describe('POST /api/auth/logout', () => {
    it('should invalidate session', async () => {
      // Arrange - login first
      await ctx.login();

      // Act
      const res = await ctx.request('POST', '/api/auth/logout');

      // Assert
      expect(res.status).toBe(200);

      // Session should be invalid now
      const meRes = await ctx.request('GET', '/api/auth/me');
      expect(meRes.status).toBe(401);

      // Re-login for subsequent tests
      await ctx.login();
    });
  });
});
