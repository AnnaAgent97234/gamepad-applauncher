// Sandbox-safe bridge: the renderer only ever sees this frozen surface.
import { contextBridge, ipcRenderer } from "electron";

interface ScanStatus {
  kodi: boolean;
  steam: boolean;
  youtube: boolean;
  brave: boolean;
  eglantine: boolean;
  pass_through: boolean;
  any_target: boolean;
}

interface TileMeta {
  id: string;
  label: string;
  iconUrl: string;
}

interface InitPayload {
  apps: TileMeta[];
  hasWallpaper: boolean;
  status: ScanStatus;
}

contextBridge.exposeInMainWorld("api", Object.freeze({
  init: (): Promise<InitPayload | null> => ipcRenderer.invoke("launcher:init"),
  onState: (cb: (status: ScanStatus) => void): void => {
    ipcRenderer.on("launcher:state", (_event, status: ScanStatus) => cb(status));
  },
  launch: (id: string): Promise<void> => ipcRenderer.invoke("launcher:launch", id),
  toggleFullscreen: (): Promise<void> => ipcRenderer.invoke("launcher:toggle-fullscreen"),
  quit: (): Promise<void> => ipcRenderer.invoke("launcher:quit"),
  onToast: (cb: (message: string) => void): void => {
    ipcRenderer.on("launcher:toast", (_event, message: string) => cb(message));
  },
}));