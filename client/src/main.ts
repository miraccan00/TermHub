import './styles/main.css';
import 'xterm/css/xterm.css';
import { api, type ConnectionView, type ConnectionDetail, type Folder, type ImportResult } from './api';
import * as term from './terminal';
import { escapeHtml, toast, show, hide } from './utils';
import { icons } from './icons';

// === State ===
let connections: ConnectionView[] = [];
let folders: Folder[] = [];

// === Bootstrap ===
const app = document.getElementById('app')!;
app.innerHTML = buildLoginScreen() + buildChangePwScreen() + buildAppScreen() + buildConnectionModal() + buildFolderModal() + buildImportModal();

function qs(sel: string) { return document.querySelector(sel) as HTMLElement; }

// === Check Session ===
(async () => {
  try {
    await api('GET', '/auth/me');
    await enterApp();
  } catch {
    showScreen('login');
  }
})();

// === Screen Management ===
function showScreen(name: string) {
  document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
  qs(`#screen-${name}`).classList.remove('hidden');
}

// === Auth ===
qs('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = qs('#login-error');
  hide(errEl);

  const username = (qs('#login-username') as HTMLInputElement).value;
  const password = (qs('#login-password') as HTMLInputElement).value;

  try {
    const res = await api<{ username: string; mustChangePassword: boolean }>('POST', '/auth/login', { username, password });
    if (res.data!.mustChangePassword) {
      showScreen('changepw');
    } else {
      await enterApp();
    }
  } catch (err) {
    errEl.textContent = (err as Error).message;
    show(errEl);
  }
});

qs('#changepw-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = qs('#changepw-error');
  hide(errEl);

  const pw = (qs('#new-password') as HTMLInputElement).value;
  const confirm = (qs('#confirm-password') as HTMLInputElement).value;

  if (pw !== confirm) {
    errEl.textContent = 'Passwords do not match';
    show(errEl);
    return;
  }

  try {
    await api('POST', '/auth/change-password', { newPassword: pw });
    await enterApp();
  } catch (err) {
    errEl.textContent = (err as Error).message;
    show(errEl);
  }
});

// === App Entry ===
async function enterApp() {
  showScreen('app');
  await Promise.all([loadConnections(), loadFolders()]);
  renderSidebar();
  updateStatusBar();
}

async function loadConnections() {
  const res = await api<ConnectionView[]>('GET', '/connections');
  connections = res.data!;
}

async function loadFolders() {
  const res = await api<Folder[]>('GET', '/folders');
  folders = res.data!;
}

// === Sidebar Rendering ===
function renderSidebar() {
  const list = qs('#conn-list');
  const search = (qs('#search-input') as HTMLInputElement).value.toLowerCase();

  const filtered = connections.filter(c =>
    c.name.toLowerCase().includes(search) ||
    c.host.toLowerCase().includes(search) ||
    c.tags.some(t => t.toLowerCase().includes(search))
  );

  const folderMap = new Map<number, ConnectionView[]>();
  const ungrouped: ConnectionView[] = [];
  for (const conn of filtered) {
    if (conn.folder_id) {
      if (!folderMap.has(conn.folder_id)) folderMap.set(conn.folder_id, []);
      folderMap.get(conn.folder_id)!.push(conn);
    } else {
      ungrouped.push(conn);
    }
  }

  let html = '';

  for (const folder of folders) {
    const conns = folderMap.get(folder.id) || [];
    html += `<div class="folder-section">
      <div class="folder-header" data-folder-id="${folder.id}">
        <span class="arrow">&#9662;</span>
        ${icons.folder}
        <span>${escapeHtml(folder.name)}</span>
        <span class="folder-count">${conns.length}</span>
        <button class="btn-icon danger delete-folder btn-xs" data-id="${folder.id}" title="Delete folder">${icons.trash}</button>
      </div>
      <div class="folder-items">${conns.map(connItemHtml).join('')}</div>
    </div>`;
  }

  if (ungrouped.length > 0) {
    html += `<div class="folder-section">
      <div class="folder-header">
        <span class="arrow">&#9662;</span>
        ${icons.folder}
        <span>Ungrouped</span>
        <span class="folder-count">${ungrouped.length}</span>
      </div>
      <div class="folder-items">${ungrouped.map(connItemHtml).join('')}</div>
    </div>`;
  }

  if (filtered.length === 0) {
    html = `<div class="empty-state" style="padding:40px 20px;">${icons.server}<p>No connections found.</p></div>`;
  }

  list.innerHTML = html;

  // Event delegation
  list.querySelectorAll('.folder-header').forEach(el => {
    el.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('.delete-folder')) return;
      el.classList.toggle('collapsed');
      const items = el.nextElementSibling as HTMLElement;
      items.style.display = el.classList.contains('collapsed') ? 'none' : 'block';
    });
  });

  list.querySelectorAll('.delete-folder').forEach(el => {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = Number((el as HTMLElement).dataset.id);
      if (!confirm('Delete this folder? Connections will be ungrouped.')) return;
      try {
        await api('DELETE', `/folders/${id}`);
        await Promise.all([loadFolders(), loadConnections()]);
        renderSidebar();
        toast('Folder deleted', 'success');
      } catch (err) { toast((err as Error).message, 'error'); }
    });
  });

  list.querySelectorAll('.conn-item').forEach(el => {
    const id = Number((el as HTMLElement).dataset.id);

    el.querySelector('.conn-connect')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const conn = connections.find(c => c.id === id);
      if (conn) connectToServer(conn);
    });

    el.querySelector('.conn-edit')?.addEventListener('click', (e) => {
      e.stopPropagation();
      openEditConnection(id);
    });

    el.querySelector('.conn-delete')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!confirm('Delete this connection?')) return;
      try {
        await api('DELETE', `/connections/${id}`);
        if (term.isConnected(id)) term.close(id, refreshUI);
        await loadConnections();
        renderSidebar();
        toast('Connection deleted', 'success');
      } catch (err) { toast((err as Error).message, 'error'); }
    });

    el.addEventListener('click', () => {
      const conn = connections.find(c => c.id === id);
      if (conn) connectToServer(conn);
    });
  });

  updateTerminalVisibility();
  updateStatusBar();
}

function connItemHtml(c: ConnectionView): string {
  const isActive = term.getActiveId() === c.id;
  const tags = c.tags.map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('');
  return `<div class="conn-item ${isActive ? 'active' : ''}" data-id="${c.id}">
    <div class="conn-icon">${icons.terminalSm}</div>
    <div class="conn-info">
      <div class="conn-name">${escapeHtml(c.name)}</div>
      <div class="conn-meta">${escapeHtml(c.username)}@${escapeHtml(c.host)}:${c.port} ${tags}</div>
    </div>
    <div class="conn-actions">
      <button class="btn-icon conn-connect" title="Connect">${icons.terminalSm}</button>
      <button class="btn-icon conn-edit" title="Edit">${icons.edit}</button>
      <button class="btn-icon danger conn-delete" title="Delete">${icons.trash}</button>
    </div>
  </div>`;
}

qs('#search-input').addEventListener('input', renderSidebar);

// === Terminal Connection ===
function connectToServer(conn: ConnectionView) {
  show(qs('#terminal-area'));
  hide(qs('#empty-state'));
  term.connect(conn, refreshUI);
}

function refreshUI() {
  term.renderTabs(qs('#terminal-tabs'), refreshUI);
  renderSidebar();
  updateTerminalVisibility();
  updateStatusBar();
}

function updateTerminalVisibility() {
  const hasSessions = term.getSessions().size > 0;
  if (hasSessions) {
    show(qs('#terminal-area'));
    hide(qs('#empty-state'));
  } else {
    hide(qs('#terminal-area'));
    show(qs('#empty-state'));
  }
}

function updateStatusBar() {
  const total = connections.length;
  const active = term.getSessions().size;
  qs('#status-connections').textContent = `${total} connection${total !== 1 ? 's' : ''}`;
  qs('#status-sessions').textContent = `${active} active`;
}

// === Logout ===
qs('#btn-logout').addEventListener('click', async () => {
  await api('POST', '/auth/logout');
  term.getSessions().forEach((_, id) => term.close(id, () => {}));
  showScreen('login');
});

// === Connection Modal ===
qs('#btn-new-conn').addEventListener('click', () => {
  (qs('#conn-form') as HTMLFormElement).reset();
  qs('#conn-id-field').setAttribute('value', '');
  qs('#modal-conn-title').textContent = 'New Connection';
  (qs('#conn-port-field') as HTMLInputElement).value = '22';
  populateFolderSelect();
  updateCredentialField();
  show(qs('#modal-connection'));
});

qs('#conn-auth-type-field').addEventListener('change', updateCredentialField);

function updateCredentialField() {
  const type = (qs('#conn-auth-type-field') as HTMLSelectElement).value;
  qs('#password-field-group').classList.toggle('hidden', type !== 'password');
  qs('#key-field-group').classList.toggle('hidden', type !== 'key');
  qs('#passphrase-field-group').classList.toggle('hidden', type !== 'key');
}

// Load private key from local file into textarea
qs('#btn-load-key-file').addEventListener('click', () => {
  (qs('#conn-key-file-input') as HTMLInputElement).click();
});
(qs('#conn-key-file-input') as HTMLInputElement).addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  if (file.size > 64 * 1024) {
    toast('Key file too large (max 64KB)', 'error');
    return;
  }
  const content = await file.text();
  (qs('#conn-key-field') as HTMLTextAreaElement).value = content;
  input.value = '';
  toast(`Loaded ${file.name}`, 'success');
});

function populateFolderSelect() {
  const sel = qs('#conn-folder-field') as HTMLSelectElement;
  sel.innerHTML = '<option value="">-- None --</option>';
  folders.forEach(f => sel.innerHTML += `<option value="${f.id}">${escapeHtml(f.name)}</option>`);
}

async function openEditConnection(id: number) {
  try {
    const res = await api<ConnectionDetail>('GET', `/connections/${id}`);
    const c = res.data!;
    (qs('#conn-id-field') as HTMLInputElement).value = String(c.id);
    (qs('#conn-name-field') as HTMLInputElement).value = c.name;
    (qs('#conn-host-field') as HTMLInputElement).value = c.host;
    (qs('#conn-port-field') as HTMLInputElement).value = String(c.port);
    (qs('#conn-username-field') as HTMLInputElement).value = c.username;
    (qs('#conn-auth-type-field') as HTMLSelectElement).value = c.auth_type;
    (qs('#conn-tags-field') as HTMLInputElement).value = c.tags.join(', ');
    (qs('#conn-notes-field') as HTMLTextAreaElement).value = c.notes || '';

    if (c.auth_type === 'key') {
      (qs('#conn-key-field') as HTMLTextAreaElement).value = c.credential || '';
      (qs('#conn-passphrase-field') as HTMLInputElement).value = c.passphrase || '';
    } else {
      (qs('#conn-password-field') as HTMLInputElement).value = c.credential || '';
    }

    populateFolderSelect();
    if (c.folder_id) (qs('#conn-folder-field') as HTMLSelectElement).value = String(c.folder_id);
    updateCredentialField();
    qs('#modal-conn-title').textContent = 'Edit Connection';
    show(qs('#modal-connection'));
  } catch (err) { toast((err as Error).message, 'error'); }
}

qs('#conn-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = (qs('#conn-id-field') as HTMLInputElement).value;
  const authType = (qs('#conn-auth-type-field') as HTMLSelectElement).value;

  const data = {
    name: (qs('#conn-name-field') as HTMLInputElement).value.trim(),
    host: (qs('#conn-host-field') as HTMLInputElement).value.trim(),
    port: parseInt((qs('#conn-port-field') as HTMLInputElement).value) || 22,
    username: (qs('#conn-username-field') as HTMLInputElement).value.trim(),
    authType,
    credential: authType === 'key'
      ? (qs('#conn-key-field') as HTMLTextAreaElement).value
      : (qs('#conn-password-field') as HTMLInputElement).value,
    passphrase: authType === 'key'
      ? (qs('#conn-passphrase-field') as HTMLInputElement).value
      : '',
    folderId: (qs('#conn-folder-field') as HTMLSelectElement).value || null,
    tags: (qs('#conn-tags-field') as HTMLInputElement).value.split(',').map(t => t.trim()).filter(Boolean),
    notes: (qs('#conn-notes-field') as HTMLTextAreaElement).value,
  };

  try {
    if (id) {
      await api('PUT', `/connections/${id}`, data);
      toast('Connection updated', 'success');
    } else {
      await api('POST', '/connections', data);
      toast('Connection created', 'success');
    }
    hide(qs('#modal-connection'));
    await loadConnections();
    renderSidebar();
  } catch (err) { toast((err as Error).message, 'error'); }
});

// === Folder Modal ===
qs('#btn-new-folder').addEventListener('click', () => {
  (qs('#folder-form') as HTMLFormElement).reset();
  show(qs('#modal-folder'));
});

qs('#folder-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = (qs('#folder-name-field') as HTMLInputElement).value.trim();
  try {
    await api('POST', '/folders', { name });
    hide(qs('#modal-folder'));
    await loadFolders();
    renderSidebar();
    toast('Folder created', 'success');
  } catch (err) { toast((err as Error).message, 'error'); }
});

// === CSV Export ===
qs('#btn-export').addEventListener('click', async () => {
  const includeCreds = confirm('Include passwords/keys in export?\n\nClick OK to include credentials, Cancel to export without them.');
  const url = `/api/csv/export?includeCredentials=${includeCreds}`;
  const res = await fetch(url);
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `connections-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast('Connections exported', 'success');
});

// === CSV Import ===
qs('#btn-import').addEventListener('click', () => {
  qs('#import-results').innerHTML = '';
  hide(qs('#import-results'));
  show(qs('#modal-import'));
});

const dropzone = qs('#csv-dropzone');
const fileInput = qs('#csv-file-input') as HTMLInputElement;

dropzone.addEventListener('click', () => fileInput.click());
dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('dragover');
  const file = (e as DragEvent).dataTransfer?.files[0];
  if (file) handleCsvFile(file);
});
fileInput.addEventListener('change', () => {
  if (fileInput.files?.[0]) handleCsvFile(fileInput.files[0]);
});

async function handleCsvFile(file: File) {
  const content = await file.text();
  const skipDupes = (qs('#skip-duplicates') as HTMLInputElement).checked;

  try {
    const res = await api<ImportResult>('POST', '/csv/import', { content, skipDuplicates: skipDupes });
    const r = res.data!;

    const resultsEl = qs('#import-results');
    resultsEl.innerHTML = `
      <div class="stat"><span>Total rows</span><span class="stat-value">${r.total}</span></div>
      <div class="stat"><span>Imported</span><span class="stat-value success">${r.imported}</span></div>
      <div class="stat"><span>Skipped (duplicates)</span><span class="stat-value warning">${r.skipped}</span></div>
      ${r.errors.length > 0 ? `<div class="stat"><span>Errors</span><span class="stat-value error">${r.errors.length}</span></div>
      <div style="margin-top:8px;font-size:12px;color:var(--danger-light);">${r.errors.map(escapeHtml).join('<br>')}</div>` : ''}
    `;
    show(resultsEl);
    toast(`${r.imported} connection(s) imported`, 'success');
    await loadConnections();
    await loadFolders();
    renderSidebar();
  } catch (err) { toast((err as Error).message, 'error'); }
}

// === Modal Close Handlers ===
document.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  if (target.classList.contains('modal-overlay') || target.closest('.modal-close-btn')) {
    target.closest('.modal-overlay')?.classList.add('hidden');
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.modal-overlay:not(.hidden)').forEach(m => m.classList.add('hidden'));
  }
});

// === HTML Builders ===

function buildLoginScreen(): string {
  return `<div id="screen-login" class="screen login-screen hidden">
    <div class="login-card">
      <div class="login-logo">
        ${icons.terminal}
        <h1>RemoteDesktopSSH</h1>
        <p>Open-Source SSH Connection Manager</p>
      </div>
      <form id="login-form">
        <div class="form-group">
          <label for="login-username">Username</label>
          <input class="form-input" type="text" id="login-username" autocomplete="username" required>
        </div>
        <div class="form-group">
          <label for="login-password">Password</label>
          <input class="form-input" type="password" id="login-password" autocomplete="current-password" required>
        </div>
        <div id="login-error" class="error-box hidden"></div>
        <button type="submit" class="btn btn-primary btn-block">Sign In</button>
      </form>
    </div>
  </div>`;
}

function buildChangePwScreen(): string {
  return `<div id="screen-changepw" class="screen login-screen hidden">
    <div class="login-card">
      <div class="login-logo">
        ${icons.terminal}
        <h1>Change Password</h1>
        <p>You must change the default password before continuing.</p>
      </div>
      <form id="changepw-form">
        <div class="form-group">
          <label for="new-password">New Password (min 8 chars)</label>
          <input class="form-input" type="password" id="new-password" minlength="8" required>
        </div>
        <div class="form-group">
          <label for="confirm-password">Confirm Password</label>
          <input class="form-input" type="password" id="confirm-password" minlength="8" required>
        </div>
        <div id="changepw-error" class="error-box hidden"></div>
        <button type="submit" class="btn btn-primary btn-block">Update Password</button>
      </form>
    </div>
  </div>`;
}

function buildAppScreen(): string {
  return `<div id="screen-app" class="screen app-layout hidden">
    <aside class="sidebar">
      <div class="sidebar-header">
        ${icons.terminal}
        <span class="brand">RemoteSSH</span>
        <button id="btn-export" class="btn-icon" title="Export CSV">${icons.download}</button>
        <button id="btn-import" class="btn-icon" title="Import CSV">${icons.upload}</button>
        <button id="btn-logout" class="btn-icon danger" title="Logout">${icons.logout}</button>
      </div>
      <div class="sidebar-toolbar">
        <button id="btn-new-conn" class="btn btn-primary btn-sm">${icons.plus} Connection</button>
        <button id="btn-new-folder" class="btn btn-secondary btn-sm">${icons.plus} Folder</button>
      </div>
      <div class="sidebar-search">
        <input class="form-input" type="text" id="search-input" placeholder="Search connections...">
      </div>
      <div class="sidebar-content" id="conn-list"></div>
    </aside>
    <main class="main-content">
      <div id="empty-state" class="empty-state">
        ${icons.terminal}
        <h2>No Active Sessions</h2>
        <p>Create a new connection or select an existing one from the sidebar to start an SSH session.</p>
      </div>
      <div id="terminal-area" class="terminal-area hidden">
        <div id="terminal-tabs" class="terminal-tabs"></div>
        <div id="terminal-viewport" class="terminal-viewport"></div>
      </div>
      <div class="status-bar">
        <span class="status-item">${icons.server} <span id="status-connections">0 connections</span></span>
        <span class="status-item"><span class="status-dot connected"></span> <span id="status-sessions">0 active</span></span>
        <span class="spacer"></span>
        <span class="status-item">RemoteDesktopSSH v2.0</span>
      </div>
    </main>
  </div>`;
}

function buildConnectionModal(): string {
  return `<div id="modal-connection" class="modal-overlay hidden">
    <div class="modal-box">
      <div class="modal-header">
        <h3 id="modal-conn-title">New Connection</h3>
        <button class="btn-icon modal-close-btn">&times;</button>
      </div>
      <form id="conn-form">
        <input type="hidden" id="conn-id-field">
        <div class="form-row">
          <div class="form-group flex-2">
            <label for="conn-name-field">Name</label>
            <input class="form-input" type="text" id="conn-name-field" placeholder="Production Web Server" required>
          </div>
          <div class="form-group">
            <label for="conn-folder-field">Folder</label>
            <select class="form-input" id="conn-folder-field"><option value="">-- None --</option></select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group flex-2">
            <label for="conn-host-field">Host</label>
            <input class="form-input" type="text" id="conn-host-field" placeholder="192.168.1.100 or hostname" required>
          </div>
          <div class="form-group">
            <label for="conn-port-field">Port</label>
            <input class="form-input" type="number" id="conn-port-field" value="22" min="1" max="65535">
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="conn-username-field">Username</label>
            <input class="form-input" type="text" id="conn-username-field" placeholder="root" required>
          </div>
          <div class="form-group">
            <label for="conn-auth-type-field">Auth Type</label>
            <select class="form-input" id="conn-auth-type-field">
              <option value="password">Password</option>
              <option value="key">Private Key</option>
            </select>
          </div>
        </div>
        <div class="form-group" id="password-field-group">
          <label for="conn-password-field">Password</label>
          <input class="form-input" type="password" id="conn-password-field" autocomplete="off">
        </div>
        <div class="form-group hidden" id="key-field-group">
          <label for="conn-key-field">
            Private Key
            <button type="button" id="btn-load-key-file" class="btn btn-secondary btn-xs" style="margin-left:8px;">Load from file</button>
          </label>
          <textarea class="form-input" id="conn-key-field" rows="4" placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"></textarea>
          <input type="file" id="conn-key-file-input" accept=".pem,.key,id_rsa,id_ed25519,id_ecdsa,*" style="display:none;">
        </div>
        <div class="form-group hidden" id="passphrase-field-group">
          <label for="conn-passphrase-field">Key Passphrase <span style="color:var(--text-2);font-weight:normal;">(optional, for encrypted keys)</span></label>
          <input class="form-input" type="password" id="conn-passphrase-field" autocomplete="off">
        </div>
        <div class="form-group">
          <label for="conn-tags-field">Tags (comma separated)</label>
          <input class="form-input" type="text" id="conn-tags-field" placeholder="production, web, nginx">
        </div>
        <div class="form-group">
          <label for="conn-notes-field">Notes</label>
          <textarea class="form-input" id="conn-notes-field" rows="2" placeholder="Optional notes..."></textarea>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-secondary modal-close-btn">Cancel</button>
          <button type="submit" class="btn btn-primary">Save Connection</button>
        </div>
      </form>
    </div>
  </div>`;
}

function buildFolderModal(): string {
  return `<div id="modal-folder" class="modal-overlay hidden">
    <div class="modal-box sm">
      <div class="modal-header">
        <h3>New Folder</h3>
        <button class="btn-icon modal-close-btn">&times;</button>
      </div>
      <form id="folder-form">
        <div class="form-group">
          <label for="folder-name-field">Folder Name</label>
          <input class="form-input" type="text" id="folder-name-field" placeholder="Production Servers" required>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-secondary modal-close-btn">Cancel</button>
          <button type="submit" class="btn btn-primary">Create Folder</button>
        </div>
      </form>
    </div>
  </div>`;
}

function buildImportModal(): string {
  return `<div id="modal-import" class="modal-overlay hidden">
    <div class="modal-box">
      <div class="modal-header">
        <h3>Import Connections from CSV</h3>
        <button class="btn-icon modal-close-btn">&times;</button>
      </div>
      <p style="font-size:13px;color:var(--text-2);margin-bottom:16px;">
        CSV format: <code style="font-family:var(--font-mono);font-size:12px;background:var(--bg-3);padding:2px 6px;border-radius:3px;">name,host,port,username,auth_type,credential,folder,tags,notes</code>
      </p>
      <div class="checkbox-group">
        <input type="checkbox" id="skip-duplicates" checked>
        <label for="skip-duplicates">Skip duplicate connections (same host:port:username)</label>
      </div>
      <div class="csv-dropzone" id="csv-dropzone">
        ${icons.upload}
        <p style="margin-top:8px;">Drop a CSV file here or click to browse</p>
      </div>
      <input type="file" id="csv-file-input" accept=".csv,text/csv" style="display:none;">
      <div id="import-results" class="import-results hidden"></div>
      <div class="form-actions">
        <button type="button" class="btn btn-secondary modal-close-btn">Close</button>
      </div>
    </div>
  </div>`;
}
