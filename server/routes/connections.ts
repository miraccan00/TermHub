import { Router } from 'express';
import { listConnections, getConnection, createConnection, updateConnection, deleteConnection } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import type { ConnectionInput } from '../types.js';

const router = Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const connections = listConnections(req.session.userId!);
  res.json({ success: true, data: connections });
});

router.get('/:id', (req, res) => {
  const conn = getConnection(Number(req.params.id), req.session.userId!);
  if (!conn) {
    res.status(404).json({ success: false, error: 'Connection not found' });
    return;
  }
  res.json({ success: true, data: conn });
});

router.post('/', (req, res) => {
  const body = req.body as Partial<ConnectionInput>;
  const missing = ['name', 'host', 'username'].find(f => !body[f as keyof ConnectionInput]);
  if (missing) {
    res.status(422).json({ success: false, error: `${missing} is required` });
    return;
  }

  const port = body.port !== undefined ? Number(body.port) : 22;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    res.status(422).json({ success: false, error: 'Port must be between 1 and 65535' });
    return;
  }

  const id = createConnection({ ...body, port } as ConnectionInput, req.session.userId!);
  res.status(201).json({ success: true, data: { id } });
});

router.put('/:id', (req, res) => {
  const body = req.body as Partial<ConnectionInput>;
  if (body.port !== undefined) {
    const port = Number(body.port);
    if (port < 1 || port > 65535) {
      res.status(422).json({ success: false, error: 'Port must be between 1 and 65535' });
      return;
    }
  }

  const ok = updateConnection(Number(req.params.id), body, req.session.userId!);
  if (!ok) {
    res.status(404).json({ success: false, error: 'Connection not found' });
    return;
  }
  res.json({ success: true });
});

router.delete('/:id', (req, res) => {
  const ok = deleteConnection(Number(req.params.id), req.session.userId!);
  if (!ok) {
    res.status(404).json({ success: false, error: 'Connection not found' });
    return;
  }
  res.json({ success: true });
});

export default router;
