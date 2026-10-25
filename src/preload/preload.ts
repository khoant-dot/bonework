import { contextBridge } from 'electron';

contextBridge.exposeInMainWorld('bonework', {
  platform: process.platform,
});
