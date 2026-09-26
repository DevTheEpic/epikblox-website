const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const discordPresence = require('./discord-presence');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf-8'));
const SITE_URL = config.url;

if (!SITE_URL || SITE_URL.includes('https://epikblox-website.justusguy421.workers.dev/')) {
  console.error(
    'config.json still has the placeholder URL ig. Edit config.json and set "url" if not idk, ' +
    'to your EpikBlox site'
  );
}

let allowedOrigin = null;
try {
  allowedOrigin = new URL(SITE_URL).origin;
} catch (_) {}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    icon: path.join(__dirname, 'build', 'icon.ico'),
    autoHideMenuBar: true,
    backgroundColor: '#0b0b0f',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });

  Menu.setApplicationMenu(null);

  win.loadURL(SITE_URL);

  win.webContents.on('will-navigate', (event, targetUrl) => {
    let targetOrigin;
    try {
      targetOrigin = new URL(targetUrl).origin;
    } catch (_) {
      event.preventDefault();
      return;
    }
    if (targetOrigin !== allowedOrigin) {
      event.preventDefault();
      shell.openExternal(targetUrl);
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  win.webContents.on('page-title-updated', (event, title) => {
    const cleaned = title.replace(/^EpikBlox\s*[\u2013-]\s*/, '').trim();
    discordPresence.setDetails(cleaned || 'Playing EpikBlox');
  });
}

app.whenReady().then(() => {
  discordPresence.start(config.discordClientId);
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  discordPresence.stop();
  if (process.platform !== 'darwin') app.quit();
});
