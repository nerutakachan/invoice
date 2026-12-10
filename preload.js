const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  print: () => ipcRenderer.send('print-invoice'),
  onOpenEnvironmentSettings: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = () => callback();
    ipcRenderer.on('open-environment-settings', listener);
    return () => ipcRenderer.removeListener('open-environment-settings', listener);
  }
});
