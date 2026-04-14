import { Router } from 'express';
import { listFolders, createFolder, deleteFolder } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const folders = listFolders(req.session.userId!);
  res.json({ success: true, data: folders });
});

router.post('/', (req, res) => {
  const { name, parentId } = req.body as { name?: string; parentId?: number };
  if (!name || name.trim() === '') {
    res.status(422).json({ success: false, error: 'Folder name is required' });
    return;
  }
  const id = createFolder(name.trim(), parentId ?? null, req.session.userId!);
  res.status(201).json({ success: true, data: { id } });
});

router.delete('/:id', (req, res) => {
  const ok = deleteFolder(Number(req.params.id), req.session.userId!);
  if (!ok) {
    res.status(404).json({ success: false, error: 'Folder not found' });
    return;
  }
  res.json({ success: true });
});

export default router;
