import { Client } from 'ssh2';
import type { WebSocket } from 'ws';
import type { IncomingMessage } from 'node:http';
import type { RequestHandler } from 'express';
import { getConnection } from './db.js';

interface SshMessage {
  type: 'data' | 'resize';
  data?: string;
  rows?: number;
  cols?: number;
}

export function handleSSHWebSocket(
  ws: WebSocket,
  req: IncomingMessage,
  sessionParser: RequestHandler
): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sessionParser(req as any, {} as any, () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const session = (req as any).session;
    if (!session?.userId) {
      ws.close(4401, 'Authentication required');
      return;
    }

    const url = new URL(req.url || '', 'http://localhost');
    const connectionId = Number(url.searchParams.get('connectionId'));
    if (!connectionId) {
      ws.close(4400, 'connectionId query parameter required');
      return;
    }

    const conn = getConnection(connectionId, session.userId);
    if (!conn) {
      ws.close(4404, 'Connection not found');
      return;
    }

    const sshClient = new Client();
    let stream: ReturnType<Client['shell']> extends void ? never : NodeJS.ReadWriteStream | null = null;

    sshClient.on('ready', () => {
      ws.send(JSON.stringify({ type: 'status', message: 'Connected' }));

      sshClient.shell({ term: 'xterm-256color' }, (err, s) => {
        if (err) {
          ws.send(JSON.stringify({ type: 'error', message: err.message }));
          ws.close();
          return;
        }

        stream = s;

        s.on('data', (data: Buffer) => {
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify({ type: 'data', data: data.toString('base64') }));
          }
        });

        s.on('close', () => ws.close());

        s.stderr.on('data', (data: Buffer) => {
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify({ type: 'data', data: data.toString('base64') }));
          }
        });
      });
    });

    sshClient.on('error', (err) => {
      ws.send(JSON.stringify({ type: 'error', message: err.message }));
      ws.close();
    });

    sshClient.on('keyboard-interactive', (_name, _instructions, _lang, _prompts, finish) => {
      finish([conn.credential || '']);
    });

    const sshConfig: Record<string, unknown> = {
      host: conn.host,
      port: conn.port || 22,
      username: conn.username,
      tryKeyboard: true,
      readyTimeout: 10000,
    };

    if (conn.auth_type === 'key') {
      sshConfig.privateKey = conn.credential;
      if (conn.passphrase) sshConfig.passphrase = conn.passphrase;
    } else {
      sshConfig.password = conn.credential;
    }

    sshClient.connect(sshConfig);

    ws.on('message', (msg) => {
      try {
        const parsed = JSON.parse(msg.toString()) as SshMessage;
        if (parsed.type === 'data' && stream && parsed.data) {
          (stream as NodeJS.WritableStream).write(Buffer.from(parsed.data, 'base64'));
        } else if (parsed.type === 'resize' && stream && parsed.rows && parsed.cols) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (stream as any).setWindow(parsed.rows, parsed.cols, 0, 0);
        }
      } catch {
        // ignore malformed messages
      }
    });

    ws.on('close', () => {
      if (stream) (stream as NodeJS.WritableStream).end();
      sshClient.end();
    });
  });
}
