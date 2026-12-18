const { contextBridge, ipcRenderer } = require('electron');

function subscribeToEvent(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = () => callback();
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('electronAPI', {
  print: () => ipcRenderer.send('print-invoice'),
  onOpenEnvironmentSettings: callback => subscribeToEvent('open-environment-settings', callback),
  onOpenAccountMenu: callback => subscribeToEvent('open-account-menu', callback),
  onOpenUsageHelp: callback => subscribeToEvent('open-usage-help', callback),
  license: {
    onOpenProductKey: callback => subscribeToEvent('open-product-key', callback),
    activateProductKey: key => ipcRenderer.invoke('invoice-license:activate', key),
    isPurchased: () => ipcRenderer.invoke('invoice-license:status'),
    onUpdated: callback => subscribeToEvent('invoice-license:updated', callback)
  },
  storage: {
    save: (data) => ipcRenderer.invoke('invoice-storage:save', data),
    load: () => ipcRenderer.invoke('invoice-storage:load'),
    loadAtStartup: () => ipcRenderer.invoke('invoice-storage:startup-load'),
    confirmStartup: (token, restored) => ipcRenderer.invoke('invoice-storage:startup-confirm', token, restored)
  },
  images: {
    stage: (areaId, original) => ipcRenderer.invoke('invoice-storage:image-stage', areaId, original),
    register: (areaId, role, original, cropped, name) => ipcRenderer.invoke('invoice-storage:image-register', areaId, role, original, cropped, name),
    get: (areaId, imageRef, kind) => ipcRenderer.invoke('invoice-storage:image-get', areaId, imageRef, kind)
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
