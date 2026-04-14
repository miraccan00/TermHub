import { describe, it, expect } from 'vitest';
import { exportToCsv, parseCsv } from '../../server/services/csv.js';
import type { ConnectionDetail } from '../../server/types.js';

function makeConn(overrides: Partial<ConnectionDetail> = {}): ConnectionDetail {
  return {
    id: 1, name: 'Test Server', host: '192.168.1.1', port: 22,
    username: 'root', auth_type: 'password', folder_id: null,
    tags: [], notes: '', credential: 'secret', passphrase: null, created_at: '', updated_at: '',
    ...overrides,
  };
}

describe('CSV Service', () => {
  describe('exportToCsv', () => {
    it('should export connections to valid CSV format', () => {
      // Arrange
      const conns = [makeConn({ name: 'Web', host: '10.0.0.1', tags: ['web', 'prod'] })];
      const folders = new Map<number, string>();

      // Act
      const csv = exportToCsv(conns, folders, false);
      const lines = csv.split('\n');

      // Assert
      expect(lines[0]).toBe('name,host,port,username,auth_type,credential,passphrase,folder,tags,notes');
      expect(lines[1]).toContain('Web');
      expect(lines[1]).toContain('10.0.0.1');
      expect(lines[1]).toContain('web;prod');
    });

    it('should include credentials when flag is true', () => {
      // Arrange
      const conns = [makeConn({ credential: 'my-password' })];

      // Act
      const csv = exportToCsv(conns, new Map(), true);

      // Assert
      expect(csv).toContain('my-password');
    });

    it('should exclude credentials when flag is false', () => {
      // Arrange
      const conns = [makeConn({ credential: 'my-password' })];

      // Act
      const csv = exportToCsv(conns, new Map(), false);
      const lines = csv.split('\n');
      const dataLine = lines[1].split(',');

      // Assert - credential column (index 5) should be empty
      expect(dataLine[5]).toBe('');
    });

    it('should include folder names from the lookup map', () => {
      // Arrange
      const conns = [makeConn({ folder_id: 1 })];
      const folders = new Map([[1, 'Production']]);

      // Act
      const csv = exportToCsv(conns, folders, false);

      // Assert
      expect(csv).toContain('Production');
    });

    it('should escape fields containing commas', () => {
      // Arrange
      const conns = [makeConn({ notes: 'Note with, comma' })];

      // Act
      const csv = exportToCsv(conns, new Map(), false);

      // Assert
      expect(csv).toContain('"Note with, comma"');
    });

    it('should escape fields containing double quotes', () => {
      // Arrange
      const conns = [makeConn({ notes: 'Note with "quotes"' })];

      // Act
      const csv = exportToCsv(conns, new Map(), false);

      // Assert
      expect(csv).toContain('"Note with ""quotes"""');
    });

    it('should handle empty connections array', () => {
      // Arrange & Act
      const csv = exportToCsv([], new Map(), false);

      // Assert
      expect(csv).toBe('name,host,port,username,auth_type,credential,passphrase,folder,tags,notes');
    });
  });

  describe('parseCsv', () => {
    it('should parse a valid CSV string into rows', () => {
      // Arrange
      const csv = `name,host,port,username,auth_type,credential,folder,tags,notes
Web Server,10.0.0.1,22,root,password,secret,Production,web;prod,Main server`;

      // Act
      const rows = parseCsv(csv);

      // Assert
      expect(rows).toHaveLength(1);
      expect(rows[0].name).toBe('Web Server');
      expect(rows[0].host).toBe('10.0.0.1');
      expect(rows[0].port).toBe('22');
      expect(rows[0].username).toBe('root');
      expect(rows[0].credential).toBe('secret');
      expect(rows[0].folder).toBe('Production');
      expect(rows[0].tags).toBe('web;prod');
    });

    it('should use default values for optional fields', () => {
      // Arrange
      const csv = `name,host,username
Minimal,10.0.0.2,admin`;

      // Act
      const rows = parseCsv(csv);

      // Assert
      expect(rows).toHaveLength(1);
      expect(rows[0].port).toBe('22');
      expect(rows[0].auth_type).toBe('password');
      expect(rows[0].credential).toBe('');
    });

    it('should handle quoted fields with commas', () => {
      // Arrange
      const csv = `name,host,port,username,auth_type,credential,folder,tags,notes
"Server, Main",10.0.0.1,22,root,password,,"Prod, Env",web,"Has, commas"`;

      // Act
      const rows = parseCsv(csv);

      // Assert
      expect(rows[0].name).toBe('Server, Main');
      expect(rows[0].folder).toBe('Prod, Env');
      expect(rows[0].notes).toBe('Has, commas');
    });

    it('should handle quoted fields with escaped double quotes', () => {
      // Arrange
      const csv = `name,host,username
"Server ""Alpha""",10.0.0.1,root`;

      // Act
      const rows = parseCsv(csv);

      // Assert
      expect(rows[0].name).toBe('Server "Alpha"');
    });

    it('should parse multiple rows', () => {
      // Arrange
      const csv = `name,host,username
Server1,10.0.0.1,root
Server2,10.0.0.2,admin
Server3,10.0.0.3,deploy`;

      // Act
      const rows = parseCsv(csv);

      // Assert
      expect(rows).toHaveLength(3);
      expect(rows[0].host).toBe('10.0.0.1');
      expect(rows[2].host).toBe('10.0.0.3');
    });

    it('should skip empty lines', () => {
      // Arrange
      const csv = `name,host,username

Server1,10.0.0.1,root

Server2,10.0.0.2,admin
`;

      // Act
      const rows = parseCsv(csv);

      // Assert
      expect(rows).toHaveLength(2);
    });

    it('should throw on missing required header: name', () => {
      // Arrange
      const csv = `host,username
10.0.0.1,root`;

      // Act & Assert
      expect(() => parseCsv(csv)).toThrow('Missing required CSV header: name');
    });

    it('should throw on row with missing required field', () => {
      // Arrange
      const csv = `name,host,username
,10.0.0.1,root`;

      // Act & Assert
      expect(() => parseCsv(csv)).toThrow('Row 2: name, host, and username are required');
    });

    it('should throw on invalid port value', () => {
      // Arrange
      const csv = `name,host,port,username
Server,10.0.0.1,99999,root`;

      // Act & Assert
      expect(() => parseCsv(csv)).toThrow('Row 2: invalid port');
    });

    it('should throw on invalid auth_type', () => {
      // Arrange
      const csv = `name,host,username,auth_type
Server,10.0.0.1,root,certificate`;

      // Act & Assert
      expect(() => parseCsv(csv)).toThrow('Row 2: auth_type must be "password" or "key"');
    });

    it('should return empty array for header-only CSV', () => {
      // Arrange
      const csv = 'name,host,username';

      // Act
      const rows = parseCsv(csv);

      // Assert
      expect(rows).toHaveLength(0);
    });

    it('should return empty array for empty string', () => {
      // Arrange & Act
      const rows = parseCsv('');

      // Assert
      expect(rows).toHaveLength(0);
    });

    it('should handle Windows-style line endings (CRLF)', () => {
      // Arrange
      const csv = "name,host,username\r\nServer,10.0.0.1,root\r\n";

      // Act
      const rows = parseCsv(csv);

      // Assert
      expect(rows).toHaveLength(1);
      expect(rows[0].name).toBe('Server');
    });

    it('should be case-insensitive for headers', () => {
      // Arrange
      const csv = `Name,HOST,Username,Auth_Type
Server,10.0.0.1,root,password`;

      // Act
      const rows = parseCsv(csv);

      // Assert
      expect(rows).toHaveLength(1);
      expect(rows[0].name).toBe('Server');
    });
  });

  describe('round-trip: export then import', () => {
    it('should produce parseable CSV from export', () => {
      // Arrange
      const conns = [
        makeConn({ name: 'Alpha', host: '10.0.0.1', tags: ['web'], notes: 'Note A', folder_id: 1 }),
        makeConn({ id: 2, name: 'Beta', host: '10.0.0.2', port: 2222, username: 'deploy', tags: ['db', 'staging'], folder_id: null }),
      ];
      const folders = new Map([[1, 'Production']]);

      // Act
      const csv = exportToCsv(conns, folders, true);
      const rows = parseCsv(csv);

      // Assert
      expect(rows).toHaveLength(2);
      expect(rows[0].name).toBe('Alpha');
      expect(rows[0].folder).toBe('Production');
      expect(rows[0].tags).toBe('web');
      expect(rows[1].name).toBe('Beta');
      expect(rows[1].port).toBe('2222');
      expect(rows[1].tags).toBe('db;staging');
    });
  });
});
