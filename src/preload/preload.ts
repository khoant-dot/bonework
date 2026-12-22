import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import { CHANNELS, FS_METHODS, type BoneworkApi } from '../shared/api';

const fs = Object.fromEntries(
  FS_METHODS.map(m => [m, (...args: unknown[]) => ipcRenderer.invoke(CHANNELS.fs(m), ...args)]),
) as unknown as BoneworkApi['fs'];

const api: BoneworkApi = {
  fs,
  openDialog: () => ipcRenderer.invoke(CHANNELS.openDialog),
  importSpineProject: path => ipcRenderer.invoke(CHANNELS.importSpineProject, path),
  saveSpineProject: payload => ipcRenderer.invoke(CHANNELS.saveSpineProject, payload),
  saveDialog: defaultPath => ipcRenderer.invoke(CHANNELS.saveDialog, defaultPath),
  imageDialog: () => ipcRenderer.invoke(CHANNELS.imageDialog),
  imageFolderDialog: () => ipcRenderer.invoke(CHANNELS.imageFolderDialog),
  exportDialog: defaultPath => ipcRenderer.invoke(CHANNELS.exportDialog, defaultPath),
  framesDialog: defaultPath => ipcRenderer.invoke(CHANNELS.framesDialog, defaultPath),
  mediaDialog: (format, defaultPath) => ipcRenderer.invoke(CHANNELS.mediaDialog, format, defaultPath),
  encodeMedia: (id, startFrame, fps) => ipcRenderer.invoke(CHANNELS.encodeMedia, id, startFrame, fps),
  cancelMedia: id => ipcRenderer.invoke(CHANNELS.cancelMedia, id),
  onOpenFile(cb) {
    const listener = (_e: IpcRendererEvent, path: string) => cb(path);
    ipcRenderer.on(CHANNELS.openFile, listener);
    return () => { ipcRenderer.removeListener(CHANNELS.openFile, listener); };
  },
  pathForFile: file => webUtils.getPathForFile(file).split(String.fromCharCode(92)).join('/'),
  platform: process.platform as BoneworkApi['platform'],
};

contextBridge.exposeInMainWorld('bonework', api);
