import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { listConnections, getConnection, listFolders, createConnection, findOrCreateFolder } from '../db.js';
import { exportToCsv, parseCsv } from '../services/csv.js';
import type { ConnectionDetail } from '../types.js';

const router = Router();
router.use(requireAuth);

router.get('/export', (req, res) => {
  const userId = req.session.userId!;
  const includeCredentials = req.query.includeCredentials === 'true';

  const connections = listConnections(userId);
  const folders = listFolders(userId);
  const folderNames = new Map(folders.map(f => [f.id, f.name]));

  const detailedConns: ConnectionDetail[] = connections.map(c => {
    if (includeCredentials) {
      const full = getConnection(c.id, userId);
      return full!;
    }
    return { ...c, credential: null, passphrase: null };
  });

  const csv = exportToCsv(detailedConns, folderNames, includeCredentials);

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="connections-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
});

router.post('/import', (req, res) => {
  const userId = req.session.userId!;
  const { content, skipDuplicates } = req.body as { content?: string; skipDuplicates?: boolean };

  if (!content || typeof content !== 'string') {
    res.status(422).json({ success: false, error: 'CSV content is required' });
    return;
  }

  let rows;
  try {
    rows = parseCsv(content);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid CSV format';
    res.status(422).json({ success: false, error: message });
    return;
  }

  if (rows.length === 0) {
    res.status(422).json({ success: false, error: 'No valid rows found in CSV' });
    return;
  }

  const existingConns = listConnections(userId);
  const existingSet = new Set(existingConns.map(c => `${c.host}:${c.port}:${c.username}`));

  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const connKey = `${row.host}:${row.port}:${row.username}`;

    if (skipDuplicates && existingSet.has(connKey)) {
      skipped++;
      continue;
    }

    try {
      let folderId: number | null = null;
      if (row.folder) {
        folderId = findOrCreateFolder(row.folder, userId);
      }

      const tags = row.tags ? row.tags.split(';').map(t => t.trim()).filter(Boolean) : [];

      createConnection({
        name: row.name,
        host: row.host,
        port: Number(row.port),
        username: row.username,
        authType: row.auth_type as 'password' | 'key',
        credential: row.credential || undefined,
        passphrase: row.passphrase || undefined,
        folderId,
        tags,
        notes: row.notes,
      }, userId);

      imported++;
      existingSet.add(connKey);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      errors.push(`Row ${i + 2}: ${message}`);
    }
  }

  res.json({
    success: true,
    data: { imported, skipped, errors, total: rows.length },
  });
});

export default router;
