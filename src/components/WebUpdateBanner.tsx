import { useUpdateReady } from '../lib/offline';

/** Shown in the web app after a new version has been downloaded in the background. */
export function WebUpdateBanner() {
  const ready = useUpdateReady();
  if (!ready) return null;
  return (
    <div className="update-banner web-update" role="status">
      A new version of Scripture Study is ready.
      <button className="btn primary small" onClick={() => location.reload()}>Reload</button>
    </div>
  );
}
