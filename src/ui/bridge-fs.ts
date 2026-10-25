import type { FileAccess } from '../io/file-access';

/** File access for the renderer: every call goes to the main process over IPC. */
export function rendererFs(): FileAccess {
  return window.bonework.fs;
}
