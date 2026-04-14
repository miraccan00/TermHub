import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { WebSocketServer } from 'ws';
import { config } from './config.js';
import { initEncryptionKey } from './crypto.js';
import { initDatabase } from './db.js';
import { createApp, createSessionParser } from './app.js';
import { handleSSHWebSocket } from './ssh-handler.js';

// Ensure data directory
const dataDir = path.join(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

// Initialize
initEncryptionKey(config.encryptionSecret);
initDatabase();

const sessionParser = createSessionParser();
const app = createApp(sessionParser);

// Serve static files (built client)
const publicDir = path.join(process.cwd(), 'dist', 'public');
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });
}

const server = app.listen(config.port, () => {
  console.log(`RemoteDesktopSSH running on http://localhost:${config.port}`);
});

// WebSocket
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (request, socket, head) => {
  if (request.url?.startsWith('/ws/ssh')) {
    wss.handleUpgrade(request, socket, head, (ws) => {
      handleSSHWebSocket(ws, request, sessionParser);
    });
  } else {
    socket.destroy();
  }
});
