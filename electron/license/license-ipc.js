'use strict';

const { getTrustedStorageWindow } = require('../storage/storage-ipc');
const { createLicenseStore } = require('./license-store');

const STATUS_CHANNEL = 'invoice-license:status';
const UPDATED_CHANNEL = 'invoice-license:updated';
const messages = {
  ok: 'ライセンスを取り込みました。',
  invalid: 'このライセンスを検証できません。購入時に発行されたライセンスファイルを確認してください。',
  unreadable: 'ライセンスファイルを読み込めませんでした。',
  'save-failed': 'ライセンスを保存できませんでした。'
};

function registerLicenseIpc(ipcMain, { getWindow, pageUrl, dialog, userData, publicKey }) {
  const store = createLicenseStore(userData, publicKey);
  let purchased = store.isPurchased();
  let importing = false;

  ipcMain.handle(STATUS_CHANNEL, (event, ...args) =>
    args.length === 0 && !!getTrustedStorageWindow(event, getWindow, pageUrl) && purchased);

  return async function importFromMenu(window) {
    if (importing || window.isDestroyed() || getWindow() !== window) return;
    importing = true;
    try {
      let result;
      try {
        const selection = await dialog.showOpenDialog(window, {
          title: 'ライセンスファイルを選択',
          properties: ['openFile'],
          filters: [{ name: 'ライセンス', extensions: ['json'] }]
        });
        if (selection.canceled || window.isDestroyed() || getWindow() !== window) return;
        result = store.importLicense(selection.filePaths[0]);
      } catch {
        result = 'unreadable';
      }
      if (result === 'ok') {
        purchased = true;
        window.webContents.send(UPDATED_CHANNEL);
      }
      if (!window.isDestroyed()) {
        await dialog.showMessageBox(window, { type: result === 'ok' ? 'info' : 'error', message: messages[result] });
      }
    } finally {
      importing = false;
    }
  };
}

module.exports = { registerLicenseIpc };
