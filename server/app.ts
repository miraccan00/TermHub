import express from 'express';
import session from 'express-session';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import authRoutes from './routes/auth.js';
import connectionRoutes from './routes/connections.js';
import folderRoutes from './routes/folders.js';
import csvRoutes from './routes/csv.js';

export function createSessionParser() {
  return session({
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'strict',
      maxAge: 24 * 60 * 60 * 1000,
    },
  });
}

export function createApp(sessionParser: ReturnType<typeof session>) {
  const app = express();

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        connectSrc: ["'self'", "ws:", "wss:"],
        imgSrc: ["'self'", "data:"],
      },
    },
  }));

  app.use(express.json({ limit: '5mb' }));
  app.use(sessionParser);

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: { success: false, error: 'Too many attempts, try again later' },
  });
  app.use('/api/auth/login', authLimiter);

  app.use('/api/auth', authRoutes);
  app.use('/api/connections', connectionRoutes);
  app.use('/api/folders', folderRoutes);
  app.use('/api/csv', csvRoutes);

  return app;
}
