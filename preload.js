const { contextBridge, ipcRenderer } = require('electron');

function subscribeToMenu(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = () => callback();
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('electronAPI', {
  print: () => ipcRenderer.send('print-invoice'),
  onOpenEnvironmentSettings: callback => subscribeToMenu('open-environment-settings', callback),
  onOpenAccountMenu: callback => subscribeToMenu('open-account-menu', callback),
  onOpenUsageHelp: callback => subscribeToMenu('open-usage-help', callback),
  storage: {
    save: (data) => ipcRenderer.invoke('invoice-storage:save', data),
    load: () => ipcRenderer.invoke('invoice-storage:load'),
    loadAtStartup: () => ipcRenderer.invoke('invoice-storage:startup-load'),
    confirmStartup: (token, restored) => ipcRenderer.invoke('invoice-storage:startup-confirm', token, restored)
  },
  storageLocation: {
    get: () => ipcRenderer.invoke('invoice-storage-location:get'),
    choose: () => ipcRenderer.invoke('invoice-storage-location:choose')
  },
  backup: {
    create: areaId => areaId === undefined ? ipcRenderer.invoke('invoice-storage:backup') :
      ipcRenderer.invoke('invoice-storage:backup-account', areaId),
    validate: () => ipcRenderer.invoke('invoice-storage:backup-validate'),
    restore: () => ipcRenderer.invoke('invoice-storage:backup-restore')
  }
});
