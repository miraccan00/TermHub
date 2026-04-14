import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestServer } from './setup.js';

let ctx: Awaited<ReturnType<typeof createTestServer>>;

beforeAll(async () => {
  ctx = await createTestServer();
  await ctx.login();
});
afterAll(() => ctx.cleanup());

describe('CSV Import/Export Integration', () => {
  describe('GET /api/csv/export', () => {
    it('should export empty CSV with only headers when no connections exist', async () => {
      // Arrange (clean database)

      // Act
      const res = await ctx.request('GET', '/api/csv/export');
      const text = await res.text();

      // Assert
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/csv');
      expect(text).toContain('name,host,port,username');
    });

    it('should export connections without credentials by default', async () => {
      // Arrange
      await ctx.request('POST', '/api/connections', {
        name: 'Export Test', host: '10.0.0.1', username: 'root',
        credential: 'secret-password', tags: ['web'],
      });

      // Act
      const res = await ctx.request('GET', '/api/csv/export');
      const text = await res.text();

      // Assert
      expect(text).toContain('Export Test');
      expect(text).not.toContain('secret-password');
    });

    it('should export connections with credentials when flag is set', async () => {
      // Arrange (connection from prior test)

      // Act
      const res = await ctx.request('GET', '/api/csv/export?includeCredentials=true');
      const text = await res.text();

      // Assert
      expect(text).toContain('secret-password');
    });

    it('should set correct Content-Disposition header', async () => {
      // Arrange & Act
      const res = await ctx.request('GET', '/api/csv/export');

      // Assert
      const disposition = res.headers.get('content-disposition');
      expect(disposition).toContain('attachment');
      expect(disposition).toContain('connections-');
      expect(disposition).toContain('.csv');
    });
  });

  describe('POST /api/csv/import', () => {
    it('should import connections from valid CSV', async () => {
      // Arrange
      const csv = `name,host,port,username,auth_type,credential,folder,tags,notes
Import Server 1,10.1.1.1,22,admin,password,pass1,Imports,web;prod,First server
Import Server 2,10.1.1.2,2222,deploy,password,pass2,,staging,Second server`;

      // Act
      const res = await ctx.request('POST', '/api/csv/import', { content: csv });
      const body = await res.json();

      // Assert
      expect(res.status).toBe(200);
      expect(body.data.imported).toBe(2);
      expect(body.data.total).toBe(2);
      expect(body.data.errors).toHaveLength(0);
    });

    it('should create folders mentioned in CSV automatically', async () => {
      // Arrange (imported "Imports" folder in prior test)

      // Act
      const res = await ctx.request('GET', '/api/folders');
      const folders = (await res.json()).data;

      // Assert
      expect(folders.some((f: { name: string }) => f.name === 'Imports')).toBe(true);
    });

    it('should verify imported connections exist with correct data', async () => {
      // Arrange (imported in prior test)

      // Act
      const res = await ctx.request('GET', '/api/connections');
      const connections = (await res.json()).data;

      // Assert
      const server1 = connections.find((c: { name: string }) => c.name === 'Import Server 1');
      expect(server1).toBeTruthy();
      expect(server1.host).toBe('10.1.1.1');
      expect(server1.tags).toEqual(['web', 'prod']);

      const server2 = connections.find((c: { name: string }) => c.name === 'Import Server 2');
      expect(server2).toBeTruthy();
      expect(server2.port).toBe(2222);
    });

    it('should skip duplicates when flag is set', async () => {
      // Arrange
      const csv = `name,host,port,username
Import Server 1,10.1.1.1,22,admin
Brand New,10.9.9.9,22,new`;

      // Act
      const res = await ctx.request('POST', '/api/csv/import', {
        content: csv, skipDuplicates: true,
      });
      const body = await res.json();

      // Assert
      expect(body.data.imported).toBe(1);
      expect(body.data.skipped).toBe(1);
    });

    it('should import duplicates when flag is not set', async () => {
      // Arrange
      const csv = `name,host,port,username
Duplicate Test,10.1.1.1,22,admin`;

      // Act
      const res = await ctx.request('POST', '/api/csv/import', {
        content: csv, skipDuplicates: false,
      });
      const body = await res.json();

      // Assert
      expect(body.data.imported).toBe(1);
      expect(body.data.skipped).toBe(0);
    });

    it('should reject empty CSV content', async () => {
      // Arrange & Act
      const res = await ctx.request('POST', '/api/csv/import', { content: '' });

      // Assert
      expect(res.status).toBe(422);
    });

    it('should reject missing content field', async () => {
      // Arrange & Act
      const res = await ctx.request('POST', '/api/csv/import', {});

      // Assert
      expect(res.status).toBe(422);
    });

    it('should reject CSV with missing required headers', async () => {
      // Arrange
      const csv = `host,port
10.0.0.1,22`;

      // Act
      const res = await ctx.request('POST', '/api/csv/import', { content: csv });

      // Assert
      expect(res.status).toBe(422);
      const body = await res.json();
      expect(body.error).toContain('Missing required CSV header');
    });

    it('should reject CSV with invalid data in rows', async () => {
      // Arrange
      const csv = `name,host,port,username
Server,10.0.0.1,99999,root`;

      // Act
      const res = await ctx.request('POST', '/api/csv/import', { content: csv });

      // Assert
      expect(res.status).toBe(422);
    });
  });

  describe('full round-trip: export then import', () => {
    it('should produce importable CSV from export', async () => {
      // Arrange - create some connections
      await ctx.request('POST', '/api/folders', { name: 'RoundTrip' });
      const foldersRes = await ctx.request('GET', '/api/folders');
      const rtFolder = (await foldersRes.json()).data.find((f: { name: string }) => f.name === 'RoundTrip');

      await ctx.request('POST', '/api/connections', {
        name: 'RT-Server', host: '172.16.0.1', port: 8022, username: 'ops',
        credential: 'rt-pass', tags: ['roundtrip'], folderId: rtFolder.id,
      });

      // Act - export
      const exportRes = await ctx.request('GET', '/api/csv/export?includeCredentials=true');
      const csvContent = await exportRes.text();

      // Delete the connection
      const conns = (await (await ctx.request('GET', '/api/connections')).json()).data;
      const rtConn = conns.find((c: { name: string }) => c.name === 'RT-Server');
      await ctx.request('DELETE', `/api/connections/${rtConn.id}`);

      // Act - import the exported CSV
      const importRes = await ctx.request('POST', '/api/csv/import', {
        content: csvContent, skipDuplicates: true,
      });
      const importBody = await importRes.json();

      // Assert
      expect(importBody.data.imported).toBeGreaterThanOrEqual(1);

      // Verify RT-Server is back
      const afterConns = (await (await ctx.request('GET', '/api/connections')).json()).data;
      const restored = afterConns.find((c: { name: string }) => c.name === 'RT-Server');
      expect(restored).toBeTruthy();
      expect(restored.host).toBe('172.16.0.1');
      expect(restored.port).toBe(8022);
    });
  });
});
