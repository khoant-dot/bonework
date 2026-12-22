import { join, resolve } from 'node:path';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron';
import { createNodeFs } from '../cli/node-fs';
import { toPosix } from '../io/path';
import { CHANNELS } from '../shared/api';
import { fileFromArgv } from './argv';
import { registerFsHandlers } from './ipc';
import { buildMenuTemplate } from './menu';
import { isAppUrl } from './navigation';
import { importSpineProject } from './spine-import';
import { saveNativeSpine38Project } from './spine-save';
import { importNativeSpine38Project, UnsupportedNativeSpineError } from './spine-native-38';
import { MediaExportJobs } from './media-export';
import type { MediaFormat } from '../shared/api';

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
    filters: [{ name: 'Spine or Bonework project', extensions: ['json', 'spine', 'bonework'] }],
  };
  const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
  return result.canceled || result.filePaths.length === 0 ? null : toPosix(result.filePaths[0]);
}

async function importNativeSpine(projectPath: string) {
  try {
    return await importNativeSpine38Project(projectPath);
  } catch (nativeErr) {
    if (!(nativeErr instanceof UnsupportedNativeSpineError)) throw nativeErr;
  }

  const configPath = join(app.getPath('userData'), 'spine-cli.json');
  const environmentExecutable = process.env['SPINE_EXE'];
  let executable = environmentExecutable;
  if (!executable) {
    try {
      const config: unknown = JSON.parse(await readFile(configPath, 'utf8'));
      if (config && typeof config === 'object' && 'executable' in config && typeof config.executable === 'string') executable = config.executable;
    } catch { /* An absent or malformed setting opens the picker below. */ }
  }
  if (executable) {
    try { if (!(await stat(executable)).isFile()) executable = undefined; }
    catch { executable = undefined; }
  }
  if (!executable && process.platform === 'darwin') {
    const macDefault = '/Applications/Spine.app/Contents/MacOS/Spine';
    try { if ((await stat(macDefault)).isFile()) executable = macDefault; }
    catch { /* Fall through to file picker if Spine is not installed in /Applications. */ }
  }
  if (!executable) {
    const options = {
      title: process.platform === 'win32'
        ? 'Select installed Spine.com to import .spine projects'
        : 'Select installed Spine.app (or Spine CLI) to import .spine projects',
      buttonLabel: 'Use Spine',
      properties: ['openFile' as const],
      filters: process.platform === 'win32' ? [{ name: 'Spine command-line executable', extensions: ['com'] }] : undefined,
    };
    const choice = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
    if (choice.canceled || !choice.filePaths[0]) return null;
    let picked = choice.filePaths[0];
    if (/\.(spine|bonework|json)$/i.test(picked)) {
      throw new Error('Select the installed Spine program (not a .spine/.json project file). Without Spine installed, open a .bonework or Spine 3.8 .json file instead.');
    }
    if (process.platform === 'darwin' && /\.app$/i.test(picked)) {
      picked = join(picked, 'Contents', 'MacOS', 'Spine');
    }
    executable = picked;
  }
  try {
    const result = await importSpineProject(executable, projectPath);
    if (!environmentExecutable) {
      await mkdir(app.getPath('userData'), { recursive: true });
      await writeFile(configPath, JSON.stringify({ executable }), 'utf8');
    }
    return result;
  } catch (error) {
    // A failed saved choice must not trap the user into retrying the same installation.
    if (!environmentExecutable) await rm(configPath, { force: true });
    throw error;
  }
}

async function chooseSavePath(defaultPath?: string): Promise<string | null> {
  const filters = [{ name: 'Bonework project', extensions: ['bonework'] }, { name: 'Spine 3.8 project', extensions: ['spine'] }];
  if (defaultPath?.toLowerCase().endsWith('.spine')) filters.reverse();
  // The macOS save panel has no file-type drop-down.
  if (process.platform === 'darwin') {
    const choice = await dialog.showMessageBox({ message: 'Save project as', buttons: [...filters.map(f => f.name), 'Cancel'], cancelId: 2 });
    if (choice.response === 2) return null;
    filters.splice(0, filters.length, filters[choice.response]);
    defaultPath = defaultPath?.replace(/\.(bonework|spine)$/i, '.' + filters[0].extensions[0]);
  }
  const options = { defaultPath, filters };
  const result = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options);
  return result.canceled || !result.filePath ? null : toPosix(result.filePath);
}

async function chooseImages(): Promise<string[]> {
  const options = { properties: ['openFile' as const, 'multiSelections' as const], filters: [{ name: 'PNG images', extensions: ['png'] }] };
  const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
  return result.canceled ? [] : result.filePaths.map(toPosix);
}

async function chooseImageFolder(): Promise<string | null> {
  const options = { title: 'Folder with the PNG images of a skin', properties: ['openDirectory' as const] };
  const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
  return result.canceled || !result.filePaths[0] ? null : toPosix(result.filePaths[0]);
}

async function chooseExportPath(defaultPath?: string): Promise<string | null> {
  const options = { defaultPath, filters: [{ name: 'Spine skeleton JSON', extensions: ['json'] }] };
  const result = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options);
  return result.canceled || !result.filePath ? null : toPosix(result.filePath);
}

async function chooseFramesPath(defaultPath?: string): Promise<string | null> {
  const options = { defaultPath, filters: [{ name: 'PNG sequence prefix', extensions: ['png'] }] };
  const result = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options);
  return result.canceled || !result.filePath ? null : toPosix(result.filePath);
}

async function chooseMediaPath(format: MediaFormat, defaultPath?: string): Promise<string | null> {
  if (!['gif', 'mp4', 'mov'].includes(format)) throw new Error('Unsupported media format.');
  const options = { defaultPath, filters: [{ name: `${format.toUpperCase()} animation`, extensions: [format] }] };
  const result = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options);
  return result.canceled || !result.filePath ? null : toPosix(result.filePath);
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'Bonework',
    backgroundColor: '#1b1d21',
    // A desktop-app frame: the toolbar is the title bar; the OS keeps its own window buttons on the right (or traffic lights on macOS).
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 12, y: 11 } }
      : { titleBarOverlay: { color: '#1b1d21', symbolColor: '#aeb8c2', height: 36 } }),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  windowReady = false;
  // No browser behaviour: no zoom shortcuts, no reload, no developer tools shortcut in the packaged app.
  win.webContents.on('before-input-event', (event, input) => {
    const key = input.key.toLowerCase(), mod = input.control || input.meta;
    if (input.type !== 'keyDown') return;
    if (mod && ['=', '+', '-', '0'].includes(key)) event.preventDefault();
    if (app.isPackaged && (key === 'f5' || mod && key === 'r' || mod && input.shift && key === 'i' || key === 'f12')) event.preventDefault();
  });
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
  const ffmpegBin = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const mediaJobs = new MediaExportJobs(app.isPackaged ? join(process.resourcesPath, ffmpegBin)
    : join(import.meta.dirname, '../../node_modules', 'ffmpeg-static', ffmpegBin));
  registerFsHandlers(ipcMain, createNodeFs(), event => isAppUrl(event.senderFrame?.url ?? '', appBase));
  ipcMain.handle(CHANNELS.openDialog, () => chooseFile());
  ipcMain.handle(CHANNELS.importSpineProject, (event, projectPath: string) => {
    if (!isAppUrl(event.senderFrame?.url ?? '', appBase)) throw new Error('Blocked Spine import from an untrusted page.');
    if (typeof projectPath !== 'string' || !/\.spine$/i.test(projectPath)) throw new Error('Choose a .spine project.');
    return importNativeSpine(resolve(projectPath));
  });
  ipcMain.handle(CHANNELS.saveSpineProject, (event, payload) => {
    if (!isAppUrl(event.senderFrame?.url ?? '', appBase)) throw new Error('Blocked save from an untrusted page.');
    return saveNativeSpine38Project(payload);
  });
  ipcMain.handle(CHANNELS.saveDialog, (event, defaultPath?: string) => {
    if (!isAppUrl(event.senderFrame?.url ?? '', appBase)) throw new Error('Blocked save dialog from an untrusted page.');
    return chooseSavePath(defaultPath);
  });
  ipcMain.handle(CHANNELS.imageDialog, event => {
    if (!isAppUrl(event.senderFrame?.url ?? '', appBase)) throw new Error('Blocked image dialog from an untrusted page.');
    return chooseImages();
  });
  ipcMain.handle(CHANNELS.imageFolderDialog, event => {
    if (!isAppUrl(event.senderFrame?.url ?? '', appBase)) throw new Error('Blocked folder dialog from an untrusted page.');
    return chooseImageFolder();
  });
  ipcMain.handle(CHANNELS.exportDialog, (event, defaultPath?: string) => {
    if (!isAppUrl(event.senderFrame?.url ?? '', appBase)) throw new Error('Blocked export dialog from an untrusted page.');
    return chooseExportPath(defaultPath);
  });
  ipcMain.handle(CHANNELS.framesDialog, (event, defaultPath?: string) => {
    if (!isAppUrl(event.senderFrame?.url ?? '', appBase)) throw new Error('Blocked frame export dialog from an untrusted page.');
    return chooseFramesPath(defaultPath);
  });
  ipcMain.handle(CHANNELS.mediaDialog, async (event, format: MediaFormat, defaultPath?: string) => {
    if (!isAppUrl(event.senderFrame?.url ?? '', appBase)) throw new Error('Blocked media dialog from an untrusted page.');
    const path = await chooseMediaPath(format, defaultPath);
    return path ? mediaJobs.create(format, path) : null;
  });
  ipcMain.handle(CHANNELS.encodeMedia, (event, id: string, startFrame: number, fps: number) => {
    if (!isAppUrl(event.senderFrame?.url ?? '', appBase)) throw new Error('Blocked media export from an untrusted page.');
    return mediaJobs.encode(id, startFrame, fps);
  });
  ipcMain.handle(CHANNELS.cancelMedia, (event, id: string) => {
    if (!isAppUrl(event.senderFrame?.url ?? '', appBase)) throw new Error('Blocked media export from an untrusted page.');
    return mediaJobs.cancel(id);
  });
  if (process.platform === 'darwin') Menu.setApplicationMenu(Menu.buildFromTemplate(buildMenuTemplate(process.platform, {
    open: () => {
      void chooseFile().then(path => { if (path) sendOpenFile(path); });
    },
  })));
  else Menu.setApplicationMenu(null);
  mainWindow = createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
