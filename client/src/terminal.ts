import { Terminal } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';
import { WebLinksAddon } from 'xterm-addon-web-links';
import type { ConnectionView } from './api';
import { escapeHtml } from './utils';

interface TerminalSession {
  term: Terminal;
  fitAddon: FitAddon;
  ws: WebSocket;
  el: HTMLElement;
  conn: ConnectionView;
  status: 'connecting' | 'connected' | 'disconnected' | 'error';
  resizeObserver: ResizeObserver;
}

const sessions = new Map<number, TerminalSession>();
let activeId: number | null = null;

export function getActiveId(): number | null { return activeId; }
export function getSessions(): Map<number, TerminalSession> { return sessions; }
export function isConnected(connId: number): boolean { return sessions.has(connId); }

export function connect(conn: ConnectionView, onUpdate: () => void): void {
  if (sessions.has(conn.id)) {
    switchTo(conn.id);
    onUpdate();
    return;
  }

  const container = document.getElementById('terminal-viewport')!;
  const el = document.createElement('div');
  el.className = 'terminal-pane';
  el.id = `term-${conn.id}`;
  container.appendChild(el);

  const term = new Terminal({
    fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
    fontSize: 14,
    letterSpacing: 0,
    lineHeight: 1.2,
    theme: {
      background: '#08090d',
      foreground: '#e4e6f0',
      cursor: '#6366f1',
      cursorAccent: '#08090d',
      selectionBackground: 'rgba(99,102,241,0.3)',
      selectionForeground: '#ffffff',
      black: '#1a1e2e',
      red: '#ef4444',
      green: '#22c55e',
      yellow: '#f59e0b',
      blue: '#6366f1',
      magenta: '#a855f7',
      cyan: '#06b6d4',
      white: '#e4e6f0',
      brightBlack: '#5c6078',
      brightRed: '#f87171',
      brightGreen: '#4ade80',
      brightYellow: '#fbbf24',
      brightBlue: '#818cf8',
      brightMagenta: '#c084fc',
      brightCyan: '#22d3ee',
      brightWhite: '#ffffff',
    },
    cursorBlink: true,
    cursorStyle: 'bar',
    scrollback: 10000,
    allowProposedApi: true,
  });

  const fitAddon = new FitAddon();
  const webLinksAddon = new WebLinksAddon();
  term.loadAddon(fitAddon);
  term.loadAddon(webLinksAddon);
  term.open(el);
  fitAddon.fit();

  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${protocol}//${location.host}/ws/ssh?connectionId=${conn.id}`);

  const session: TerminalSession = { term, fitAddon, ws, el, conn, status: 'connecting', resizeObserver: null! };
  sessions.set(conn.id, session);

  term.writeln(`\x1b[38;5;99m  Connecting to ${escapeHtml(conn.name)} (${conn.host}:${conn.port})...\x1b[0m\r\n`);

  ws.onopen = () => {
    ws.send(JSON.stringify({ type: 'resize', rows: term.rows, cols: term.cols }));
  };

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      if (msg.type === 'data') {
        term.write(Uint8Array.from(atob(msg.data), c => c.charCodeAt(0)));
      } else if (msg.type === 'status') {
        session.status = 'connected';
        onUpdate();
      } else if (msg.type === 'error') {
        term.writeln(`\r\n\x1b[1;31m  Error: ${msg.message}\x1b[0m`);
        session.status = 'error';
        onUpdate();
      }
    } catch { /* ignore */ }
  };

  ws.onclose = () => {
    term.writeln('\r\n\x1b[38;5;208m  Connection closed.\x1b[0m');
    session.status = 'disconnected';
    onUpdate();
  };

  ws.onerror = () => {
    session.status = 'error';
    onUpdate();
  };

  term.onData((data) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'data', data: btoa(data) }));
    }
  });

  term.onResize(({ rows, cols }) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'resize', rows, cols }));
    }
  });

  const resizeObserver = new ResizeObserver(() => {
    try { fitAddon.fit(); } catch { /* ignore */ }
  });
  resizeObserver.observe(el);
  session.resizeObserver = resizeObserver;

  switchTo(conn.id);
  onUpdate();
}

export function switchTo(connId: number): void {
  activeId = connId;
  document.querySelectorAll('.terminal-pane').forEach(el => el.classList.remove('active'));
  const el = document.getElementById(`term-${connId}`);
  if (el) el.classList.add('active');

  const session = sessions.get(connId);
  if (session) {
    session.term.focus();
    setTimeout(() => session.fitAddon.fit(), 10);
  }
}

export function close(connId: number, onUpdate: () => void): void {
  const session = sessions.get(connId);
  if (!session) return;

  session.ws.close();
  session.term.dispose();
  session.resizeObserver.disconnect();
  session.el.remove();
  sessions.delete(connId);

  if (activeId === connId) {
    const remaining = [...sessions.keys()];
    activeId = remaining.length > 0 ? remaining[remaining.length - 1] : null;
    if (activeId) switchTo(activeId);
  }

  onUpdate();
}

export function renderTabs(tabsEl: HTMLElement, onUpdate: () => void): void {
  tabsEl.innerHTML = '';
  for (const [connId, session] of sessions) {
    const tab = document.createElement('div');
    tab.className = `terminal-tab ${connId === activeId ? 'active' : ''}`;

    const dot = document.createElement('span');
    dot.className = `status-dot ${session.status}`;

    const label = document.createElement('span');
    label.textContent = session.conn.name;

    const closeBtn = document.createElement('button');
    closeBtn.className = 'tab-close';
    closeBtn.innerHTML = '&times;';
    closeBtn.addEventListener('click', (e) => { e.stopPropagation(); close(connId, onUpdate); });

    tab.appendChild(dot);
    tab.appendChild(label);
    tab.appendChild(closeBtn);
    tab.addEventListener('click', () => { switchTo(connId); onUpdate(); });

    tabsEl.appendChild(tab);
  }
}
