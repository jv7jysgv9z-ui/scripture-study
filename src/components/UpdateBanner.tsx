import { useState } from 'react';
import { updatesApi, useUpdateStatus } from '../lib/updates';

// Small corner notice: shows when an update is downloaded (Windows/Linux) or available to download (macOS).
export function UpdateBanner() {
  const s = useUpdateStatus();
  const [dismissed, setDismissed] = useState<string | null>(null);
  if (!s || !s.version || dismissed === s.version) return null;
  const ready = s.state === 'downloaded';
  const manual = s.state === 'available' && s.manual;
  if (!ready && !manual) return null;
  return (
    <div className="update-banner" role="status">
      <div className="grow">
        <strong>Version {s.version} {ready ? 'is ready' : 'is available'}</strong>
        <div className="muted">{ready ? 'Restart to finish updating, or it will install next time you close the app.' : 'Download it from GitHub and install it over this version.'}</div>
      </div>
      {ready
        ? <button className="btn primary" onClick={() => updatesApi()?.install()}>Restart now</button>
        : <button className="btn primary" onClick={() => updatesApi()?.openDownload()}>Download</button>}
      <button className="btn ghost" title="Later" onClick={() => setDismissed(s.version)}>✕</button>
    </div>
  );
}
