const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  esv: (endpoint, params, key) => ipcRenderer.invoke('esv:get', { endpoint, params, key }),
});
