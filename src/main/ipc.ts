import type { FileAccess } from '../io/file-access';
import { CHANNELS, FS_METHODS } from '../shared/api';

/** The part of Electron's ipcMain this module needs, so it can be tested without Electron. */
export interface IpcLike {
  handle(channel: string, fn: (event: unknown, ...args: any[]) => unknown): void;
}

/**
 * Serves every FileAccess method on its own channel (`fs:<method>`). Calls whose event fails `trusted`
 * (a page that is not the app's own) are refused.
 */
export function registerFsHandlers(ipc: IpcLike, fs: FileAccess, trusted: (event: any) => boolean = () => true): void {
  for (const method of FS_METHODS) {
    const fn = fs[method] as (...args: unknown[]) => Promise<unknown>;
    const channel = CHANNELS.fs(method);
    ipc.handle(channel, async (event, ...args) => {
      if (!trusted(event)) throw new Error(`Blocked ${channel} from an untrusted page.`);
      return fn.apply(fs, args);
    });
  }
}
