import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import { CHANNELS, FS_METHODS, type BoneworkApi } from '../shared/api';

const fs = Object.fromEntries(
  FS_METHODS.map(m => [m, (...args: unknown[]) => ipcRenderer.invoke(CHANNELS.fs(m), ...args)]),
) as unknown as BoneworkApi['fs'];

const api: BoneworkApi = {
  fs,
  openDialog: () => ipcRenderer.invoke(CHANNELS.openDialog),
  onOpenFile(cb) {
    const listener = (_e: IpcRendererEvent, path: string) => cb(path);
    ipcRenderer.on(CHANNELS.openFile, listener);
    return () => { ipcRenderer.removeListener(CHANNELS.openFile, listener); };
  },
  pathForFile: file => webUtils.getPathForFile(file).split(String.fromCharCode(92)).join('/'),
  platform: process.platform as BoneworkApi['platform'],
};

contextBridge.exposeInMainWorld('bonework', api);
