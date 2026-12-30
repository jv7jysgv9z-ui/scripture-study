const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  esv: (endpoint, params, key) => ipcRenderer.invoke('esv:get', { endpoint, params, key }),
  version: () => ipcRenderer.invoke('app:version'),
  print: {
    pdf: (opts) => ipcRenderer.invoke('print:pdf', opts),
    open: (file) => ipcRenderer.invoke('print:open', file),
    reveal: (file) => ipcRenderer.invoke('print:reveal', file),
  },
  updates: {
    get: () => ipcRenderer.invoke('update:get'),
    check: () => ipcRenderer.invoke('update:check'),
    install: () => ipcRenderer.invoke('update:install'),
    openDownload: () => ipcRenderer.invoke('update:open'),
    onStatus: (fn) => {
      const h = (_e, s) => fn(s);
      ipcRenderer.on('update:status', h);
      return () => ipcRenderer.removeListener('update:status', h);
    },
  },
});
