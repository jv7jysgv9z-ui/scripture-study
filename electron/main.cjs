// Electron main process: window, app:// protocol for bundled files, ESV API proxy.
const { app, BrowserWindow, protocol, net, ipcMain, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { initUpdater } = require('./updater.cjs');
const { initPrint } = require('./print.cjs');

// The app was called "Scripture Study" before it became Deepwell Bible. Electron names the
// data folder (notes, highlights, settings, saved translations) after the product name, so
// keep using the original folder: renaming it would make existing users' data disappear.
// Must run before the app is ready.
app.setPath('userData', path.join(app.getPath('appData'), 'Scripture Study'));

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://*.supabase.co; object-src 'none'; base-uri 'self'; form-action 'self'";
const DIST = path.join(__dirname, '..', 'dist');

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: 'Deepwell Bible',
    backgroundColor: '#111318',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  // Open external links in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // Never let the app window itself leave the app: outside pages go to the browser instead.
  const appOrigin = (u) => { try { return new URL(u).origin; } catch { return ''; } };
  win.webContents.on('will-navigate', (e, url) => {
    if (appOrigin(url) === appOrigin(win.webContents.getURL())) return;
    e.preventDefault();
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
  });
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) win.loadURL(devUrl);
  else win.loadURL('app://bundle/index.html');
}

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url);
    const file = path.normalize(path.join(DIST, decodeURIComponent(pathname)));
    if (file !== DIST && !file.startsWith(DIST + path.sep)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString()).then((res) => {
      if (!file.endsWith('.html')) return res;
      const headers = new Headers(res.headers);
      headers.set('Content-Security-Policy', CSP);
      return new Response(res.body, { status: res.status, headers });
    });
  });

  // ESV API (api.esv.org) is called from the main process so the key never
  // leaves the user's machine except to Crossway, and CORS is not an issue.
  ipcMain.handle('esv:get', async (_e, { endpoint, params, key }) => {
    if (!['text', 'search'].includes(endpoint)) throw new Error('Bad endpoint');
    const url = new URL(`https://api.esv.org/v3/passage/${endpoint}/`);
    for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, String(v));
    const res = await net.fetch(url.toString(), { headers: { Authorization: `Token ${key}` } });
    const body = await res.text();
    if (!res.ok) throw new Error(`ESV API error ${res.status}: ${body.slice(0, 200)}`);
    return JSON.parse(body);
  });

  initUpdater();
  initPrint();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
