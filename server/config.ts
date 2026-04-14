import crypto from 'node:crypto';

export const config = {
  port: Number(process.env.PORT) || 3000,
  sessionSecret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  encryptionSecret: process.env.ENCRYPTION_SECRET || crypto.randomBytes(32).toString('hex'),
  isProduction: process.env.NODE_ENV === 'production',
} as const;
