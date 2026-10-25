import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron';
import { createNodeFs } from '../cli/node-fs';
import { toPosix } from '../io/path';
import { CHANNELS } from '../shared/api';
import { fileFromArgv } from './argv';
import { registerFsHandlers } from './ipc';
import { buildMenuTemplate } from './menu';
import { isAppUrl } from './navigation';

let mainWindow: BrowserWindow | null = null;
let windowReady = false;
/** A file asked for before the window could receive it (command line, Finder at launch). */
let pendingFile: string | null = fileFromArgv(process.argv);

const devUrl = process.env['ELECTRON_RENDERER_URL'];
const rendererDir = join(import.meta.dirname, '../renderer');
/** URL of the folder holding the app's own pages; nothing outside it may load in the window or call fs. */
const appBase = devUrl ? `${devUrl}/` : `${pathToFileURL(rendererDir).href}/`;

function sendOpenFile(path: string): void {
  if (mainWindow && windowReady) mainWindow.webContents.send(CHANNELS.openFile, path);
  else pendingFile = path;
}

async function chooseFile(): Promise<string | null> {
  const options = {
    properties: ['openFile' as const],
    filters: [{ name: 'Spine JSON or Bonework project', extensions: ['json', 'bonework'] }],
  };
  const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
  return result.canceled || result.filePaths.length === 0 ? null : toPosix(result.filePaths[0]);
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'Bonework',
    backgroundColor: '#1e1e1e',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  windowReady = false;
  // Never leave the app's own pages (e.g. a file dropped on the window) and never open new windows.
  win.webContents.on('will-navigate', (event, url) => { if (!isAppUrl(url, appBase)) event.preventDefault(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('did-finish-load', () => {
    windowReady = true;
    if (pendingFile) {
      win.webContents.send(CHANNELS.openFile, pendingFile);
      pendingFile = null;
    }
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });
  // --render-test loads the WebGL test page used by e2e/render.spec.ts.
  const page = process.argv.includes('--render-test') ? 'render-test.html' : 'index.html';
  if (devUrl) void win.loadURL(`${devUrl}/${page}`);
  else void win.loadFile(join(rendererDir, page));
  return win;
}

// macOS: files opened from Finder or dropped on the Dock icon, possibly before the app is ready.
app.on('open-file', (event, path) => {
  event.preventDefault();
  sendOpenFile(toPosix(path));
});

void app.whenReady().then(() => {
  registerFsHandlers(ipcMain, createNodeFs(), event => isAppUrl(event.senderFrame?.url ?? '', appBase));
  ipcMain.handle(CHANNELS.openDialog, () => chooseFile());
  Menu.setApplicationMenu(Menu.buildFromTemplate(buildMenuTemplate(process.platform, {
    open: () => {
      void chooseFile().then(path => { if (path) sendOpenFile(path); });
    },
  })));
  mainWindow = createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
