import { Router } from 'express';
import { authenticateUser, changePassword } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.post('/login', (req, res) => {
  const { username, password } = req.body as { username?: string; password?: string };
  if (!username || !password) {
    res.status(422).json({ success: false, error: 'Username and password are required' });
    return;
  }

  const user = authenticateUser(username, password);
  if (!user) {
    res.status(401).json({ success: false, error: 'Invalid credentials' });
    return;
  }

  req.session.userId = user.id;
  req.session.username = user.username;
  res.json({ success: true, data: { username: user.username, mustChangePassword: user.mustChangePassword } });
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ success: true });
  });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ success: true, data: { username: req.session.username } });
});

router.post('/change-password', requireAuth, (req, res) => {
  const { newPassword } = req.body as { newPassword?: string };
  if (!newPassword || newPassword.length < 8) {
    res.status(422).json({ success: false, error: 'Password must be at least 8 characters' });
    return;
  }
  changePassword(req.session.userId!, newPassword);
  res.json({ success: true });
});

export default router;
