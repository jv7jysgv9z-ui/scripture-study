import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { initBooks } from './lib/data';
import { initCatalog, refreshImported } from './lib/translations';
import { applyTheme } from './themes';
import { loadSetting } from './lib/store';
import { initUserData } from './lib/userdata';
import { registerServiceWorker } from './lib/offline';
import { initSync } from './lib/sync';
import './styles.css';

applyTheme(loadSetting<{ theme?: string }>('prefs', {}).theme ?? 'dark');
registerServiceWorker();
const root = createRoot(document.getElementById('root')!);
Promise.all([initBooks(), initCatalog(), refreshImported().catch(() => []), initUserData()])
  .then(() => { initSync(); root.render(<StrictMode><App /></StrictMode>); })
  .catch((e) => root.render(<div style={{ padding: 40 }}>Failed to start: {String(e)}</div>));
