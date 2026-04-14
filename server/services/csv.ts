import type { ConnectionDetail, CsvConnectionRow } from '../types.js';

const CSV_HEADERS = ['name', 'host', 'port', 'username', 'auth_type', 'credential', 'passphrase', 'folder', 'tags', 'notes'] as const;

export function exportToCsv(
  connections: ConnectionDetail[],
  folderNames: Map<number, string>,
  includeCredentials: boolean = false
): string {
  const rows: string[] = [CSV_HEADERS.join(',')];

  for (const conn of connections) {
    const folderName = conn.folder_id ? (folderNames.get(conn.folder_id) || '') : '';
    const tags = (conn.tags || []).join(';');
    const credential = includeCredentials ? (conn.credential || '') : '';
    const passphrase = includeCredentials ? (conn.passphrase || '') : '';

    rows.push(CSV_HEADERS.map(h => {
      const valueMap: Record<string, string> = {
        name: conn.name,
        host: conn.host,
        port: String(conn.port),
        username: conn.username,
        auth_type: conn.auth_type,
        credential,
        passphrase,
        folder: folderName,
        tags,
        notes: conn.notes || '',
      };
      return escapeCsvField(valueMap[h]);
    }).join(','));
  }

  return rows.join('\n');
}

export function parseCsv(content: string): CsvConnectionRow[] {
  const lines = content.split(/\r?\n/).filter(line => line.trim());
  if (lines.length < 2) return [];

  const headerLine = lines[0];
  const headers = parseCsvLine(headerLine).map(h => h.toLowerCase().trim());

  const requiredHeaders = ['name', 'host', 'username'];
  for (const req of requiredHeaders) {
    if (!headers.includes(req)) {
      throw new Error(`Missing required CSV header: ${req}`);
    }
  }

  const results: CsvConnectionRow[] = [];

  for (let i = 1; i < lines.length; i++) {
    const values = parseCsvLine(lines[i]);
    if (values.length === 0 || values.every(v => !v.trim())) continue;

    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = (values[idx] || '').trim();
    });

    if (!row.name || !row.host || !row.username) {
      throw new Error(`Row ${i + 1}: name, host, and username are required`);
    }

    const port = row.port || '22';
    if (isNaN(Number(port)) || Number(port) < 1 || Number(port) > 65535) {
      throw new Error(`Row ${i + 1}: invalid port "${port}"`);
    }

    const authType = row.auth_type || 'password';
    if (authType !== 'password' && authType !== 'key') {
      throw new Error(`Row ${i + 1}: auth_type must be "password" or "key"`);
    }

    results.push({
      name: row.name,
      host: row.host,
      port,
      username: row.username,
      auth_type: authType,
      credential: row.credential || '',
      passphrase: row.passphrase || '',
      folder: row.folder || '',
      tags: row.tags || '',
      notes: row.notes || '',
    });
  }

  return results;
}

function escapeCsvField(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        fields.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
  }

  fields.push(current);
  return fields;
}
