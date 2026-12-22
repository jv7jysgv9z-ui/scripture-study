// Automatic updates from GitHub Releases.
//
// Windows (NSIS) and Linux (AppImage): electron-updater downloads the new
// version in the background and installs it when the app quits, or right away
// if the user clicks "Restart now".
// macOS: an unsigned app can't replace itself (Squirrel.Mac requires a paid
// Apple signing certificate), so there we only check the latest release and
// offer a link to download it.
const { app, ipcMain, shell, net, BrowserWindow } = require('electron');

const OWNER = 'jv7jysgv9z-ui';
const REPO = 'scripture-study';
const RELEASES_URL = `https://github.com/${OWNER}/${REPO}/releases/latest`;
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

// state: idle | checking | none | available | downloading | downloaded | error | dev
let status = { state: 'idle', version: null, percent: 0, manual: false, error: null };

function send(patch) {
  status = { ...status, ...patch };
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('update:status', status);
}

function newer(a, b) {
  const pa = String(a).replace(/^v/, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

// Platforms where the app can install updates itself.
function canSelfUpdate() {
  if (process.platform === 'win32') return true;
  if (process.platform === 'linux') return !!process.env.APPIMAGE;
  return false;
}

let autoUpdater = null;
function getAutoUpdater() {
  if (autoUpdater) return autoUpdater;
  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => send({ state: 'checking', error: null }));
  autoUpdater.on('update-not-available', () => send({ state: 'none' }));
  autoUpdater.on('update-available', (info) => send({ state: 'downloading', version: info.version, percent: 0 }));
  autoUpdater.on('download-progress', (p) => send({ state: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (info) => send({ state: 'downloaded', version: info.version, percent: 100 }));
  autoUpdater.on('error', (e) => send({ state: 'error', error: String(e?.message ?? e).slice(0, 300) }));
  return autoUpdater;
}

// macOS (and Linux outside an AppImage): ask GitHub for the latest release.
async function checkManually() {
  send({ state: 'checking', error: null, manual: true });
  try {
    const res = await net.fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'scripture-study-updater' },
    });
    if (!res.ok) throw new Error(`GitHub returned ${res.status}`);
    const rel = await res.json();
    const latest = String(rel.tag_name || '').replace(/^v/, '');
    if (latest && newer(latest, app.getVersion())) send({ state: 'available', version: latest });
    else send({ state: 'none' });
  } catch (e) {
    send({ state: 'error', error: String(e?.message ?? e).slice(0, 300) });
  }
}

async function check() {
  if (!app.isPackaged) return send({ state: 'dev' });
  if (['checking', 'downloading', 'downloaded'].includes(status.state)) return;
  if (!canSelfUpdate()) return checkManually();
  try {
    await getAutoUpdater().checkForUpdates();
  } catch (e) {
    send({ state: 'error', error: String(e?.message ?? e).slice(0, 300) });
  }
}

function initUpdater() {
  status.manual = !canSelfUpdate();
  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('update:get', () => status);
  ipcMain.handle('update:check', () => check());
  ipcMain.handle('update:install', () => {
    if (status.state === 'downloaded' && autoUpdater) autoUpdater.quitAndInstall();
  });
  ipcMain.handle('update:open', () => shell.openExternal(RELEASES_URL));

  if (!app.isPackaged) return void (status.state = 'dev');
  setTimeout(check, 5000);
  setInterval(check, CHECK_EVERY_MS);
}

module.exports = { initUpdater };
