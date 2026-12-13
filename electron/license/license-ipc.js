'use strict';

const { getTrustedStorageWindow } = require('../storage/storage-ipc');
const { createLicenseStore } = require('./license-store');

const STATUS_CHANNEL = 'invoice-license:status';
const ACTIVATE_CHANNEL = 'invoice-license:activate';
const UPDATED_CHANNEL = 'invoice-license:updated';

function registerLicenseIpc(ipcMain, { getWindow, pageUrl, userData, publicKey }) {
  const store = createLicenseStore(userData, publicKey);
  let purchased = store.isPurchased();

  ipcMain.handle(STATUS_CHANNEL, (event, ...args) =>
    args.length === 0 && !!getTrustedStorageWindow(event, getWindow, pageUrl) && purchased);

  ipcMain.handle(ACTIVATE_CHANNEL, (event, ...args) => {
    const window = getTrustedStorageWindow(event, getWindow, pageUrl);
    if (!window || args.length !== 1) return 'invalid';
    const result = store.activateProductKey(args[0]);
    if (result === 'ok') {
      purchased = true;
      window.webContents.send(UPDATED_CHANNEL);
    }
    return result;
  });
  return () => purchased;
}

module.exports = { registerLicenseIpc };
