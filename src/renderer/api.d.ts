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

interface LauncherApi {
  init(): Promise<InitPayload | null>;
  onState(cb: (status: ScanStatus) => void): void;
  launch(id: string): Promise<void>;
  toggleFullscreen(): Promise<void>;
  quit(): Promise<void>;
  onToast(cb: (message: string) => void): void;
}

declare interface Window {
  api: LauncherApi;
}