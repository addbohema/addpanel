const { app, BrowserWindow, dialog, ipcMain, shell, utilityProcess } = require('electron');
const { randomBytes } = require('node:crypto');
const { request } = require('node:http');
const { mkdirSync } = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const port = 32149;
const origin = `http://localhost:${port}`;
const checkOnly = process.argv.includes('--check');
const authKey = randomBytes(32).toString('hex');
let server;
let panelWindow;
let signingIn = false;

function api(endpoint, data) {
  return new Promise((resolve, reject) => {
    const body = data === undefined ? undefined : JSON.stringify(data);
    const req = request({
      hostname: '127.0.0.1', port, path: endpoint,
      method: body === undefined ? 'GET' : 'POST',
      headers: { Host: `localhost:${port}`, Authorization: `Bearer ${authKey}`, 'Content-Type': 'application/json' },
    }, (response) => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { text += chunk; });
      response.on('error', reject);
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, text }));
    });
    req.setTimeout(1500, () => req.destroy(new Error('Serwer Panelu ADD nie odpowiada.')));
    req.on('error', reject);
    req.end(body);
  });
}

async function startServer() {
  const data = process.env.PANEL_ADD_TEST_PROFILE && checkOnly
    ? process.env.PANEL_ADD_TEST_PROFILE
    : path.join(app.getPath('appData'), 'Panel ADD');
  mkdirSync(data, { recursive: true });
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    PANEL_ADD_DESKTOP: '1',
    PANEL_ADD_AUTH_KEY: authKey,
    PORT: String(port),
    DOTENV_CONFIG_PATH: path.join(data, '.env'),
    MILESTONE_DEDUPE_PATH: path.join(data, 'milestone-dedupe.json'),
  };
  delete env.VITEST;
  server = utilityProcess.fork(path.join(__dirname, 'server.mjs'), [], { env, serviceName: 'Panel ADD Server' });
  let exited = false;
  server.once('exit', () => { exited = true; });
  for (let attempt = 0; attempt < 50 && !exited; attempt++) {
    const health = await api('/api/health').catch(() => undefined);
    if (health?.headers['x-panel-add-desktop'] === '1') {
      const verification = await api('/api/desktop-google/result', {});
      if (verification.status === 404) return;
    }
    await delay(200);
  }
  throw new Error('Nie udało się uruchomić lokalnego serwera Panelu ADD.');
}

ipcMain.handle('panel-add:google-sign-in', async (event, type) => {
  if (event.sender !== panelWindow?.webContents || event.senderFrame !== event.sender.mainFrame ||
      new URL(event.senderFrame.url).origin !== origin || !['login', 'gmail'].includes(type)) {
    throw new Error('Nieprawidłowe żądanie logowania.');
  }
  if (signingIn) throw new Error('Dokończ rozpoczęte logowanie Google w przeglądarce.');
  signingIn = true;
  try {
    const result = await api('/api/desktop-google/begin', {});
    if (result.status !== 200) throw new Error('Nie można teraz rozpocząć logowania Google.');
    const { id, code } = JSON.parse(result.text);
    const hash = new URLSearchParams({ id, code, type });
    await shell.openExternal(`${origin}/desktop-google-auth#${hash}`);
    const deadline = Date.now() + 180_000;
    while (Date.now() < deadline) {
      await delay(800);
      const response = await api('/api/desktop-google/result', { id });
      if (response.status === 200) {
        if (panelWindow.isMinimized()) panelWindow.restore();
        panelWindow.focus();
        return JSON.parse(response.text);
      }
      if (response.status !== 202) break;
    }
    throw new Error('Czas na logowanie Google minął. Spróbuj ponownie.');
  } finally {
    signingIn = false;
  }
});

function openExternal(url) {
  if (URL.canParse(url) && ['https:', 'mailto:'].includes(new URL(url).protocol)) {
    void shell.openExternal(url).catch(() => {});
  }
}

async function start() {
  await startServer();
  panelWindow = new BrowserWindow({
    width: 1440, height: 900, minWidth: 840, minHeight: 600, show: false,
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'PanelADD.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false,
    },
  });
  panelWindow.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin === origin) return;
    event.preventDefault();
    openExternal(url);
  });
  panelWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });
  if (!checkOnly) panelWindow.once('ready-to-show', () => panelWindow.show());
  await panelWindow.loadURL(origin);
  if (!checkOnly) return;

  for (let attempt = 0; attempt < 40; attempt++) {
    if (await panelWindow.webContents.executeJavaScript(
      "Boolean(document.querySelector('#root')?.firstElementChild && window.panelDesktop?.googleSignIn && !window.require)"
    )) return app.quit();
    await delay(250);
  }
  throw new Error('Panel ADD nie załadował interfejsu.');
}

if (checkOnly && process.env.PANEL_ADD_TEST_PROFILE) app.setPath('userData', process.env.PANEL_ADD_TEST_PROFILE);
app.setAppUserModelId('PanelADD.Desktop');
if (!app.requestSingleInstanceLock()) {
  app.exit(checkOnly ? 1 : 0);
} else {
  app.on('second-instance', () => {
    if (!panelWindow) return;
    if (panelWindow.isMinimized()) panelWindow.restore();
    panelWindow.focus();
  });
  app.on('will-quit', () => server?.kill());
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(start).catch((error) => {
    if (checkOnly) console.error(error);
    else dialog.showErrorBox('Panel ADD', error.message);
    server?.kill();
    app.exit(1);
  });
}
