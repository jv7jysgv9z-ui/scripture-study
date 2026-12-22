import { useEffect, useState } from 'react';

// Mirrors the status object sent by electron/updater.cjs.
export type UpdateStatus = {
  state: 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'downloaded' | 'error' | 'dev';
  version: string | null;
  percent: number;
  /** true where the app can't install updates itself (macOS): it links to the download instead. */
  manual: boolean;
  error: string | null;
};

export type DesktopUpdates = {
  get: () => Promise<UpdateStatus>;
  check: () => Promise<void>;
  install: () => Promise<void>;
  openDownload: () => Promise<void>;
  onStatus: (fn: (s: UpdateStatus) => void) => () => void;
};

export const updatesApi = (): DesktopUpdates | undefined => window.desktop?.updates;

/** Live update status, or null outside the desktop app (web/PWA). */
export function useUpdateStatus(): UpdateStatus | null {
  const [s, setS] = useState<UpdateStatus | null>(null);
  useEffect(() => {
    const api = updatesApi();
    if (!api) return;
    api.get().then(setS).catch(() => {});
    return api.onStatus(setS);
  }, []);
  return s;
}

export function useAppVersion(): string | null {
  const [v, setV] = useState<string | null>(null);
  useEffect(() => { window.desktop?.version?.().then(setV).catch(() => {}); }, []);
  return v;
}

export function describeStatus(s: UpdateStatus): string {
  switch (s.state) {
    case 'checking': return 'Checking for updates…';
    case 'none': return 'You have the latest version.';
    case 'downloading': return `Downloading version ${s.version}${s.percent ? ` (${s.percent}%)` : ''}…`;
    case 'downloaded': return `Version ${s.version} is ready. It installs when you restart the app.`;
    case 'available': return `Version ${s.version} is available.`;
    case 'error': return `Couldn't check for updates: ${s.error ?? 'unknown error'}`;
    case 'dev': return 'Updates are off in development builds.';
    default: return '';
  }
}
