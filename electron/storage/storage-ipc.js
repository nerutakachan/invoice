'use strict';

const { lstatSync, realpathSync, statSync } = require('node:fs');
const { isAbsolute, join, relative, sep } = require('node:path');
const { createSqliteStorage } = require('./sqlite-storage');
const { validateStorageData } = require('../../js/storage/storage-validator');

const MAX_PAYLOAD_BYTES = 16 * 1024 * 1024;
const MAX_PAYLOAD_DEPTH = 64;
const MAX_PAYLOAD_VALUES = 100000;

function failure(code, message, errors) {
  return errors ? { status: 'error', code, message, errors } : { status: 'error', code, message };
}

function checkSavePayload(data) {
  if (!data || Object.getPrototypeOf(data) !== Object.prototype) return 'INVALID_DATA';
  let bytes = 0;
  let values = 0;
  const ancestors = new Set();

  function addBytes(count) {
    bytes += count;
    return bytes <= MAX_PAYLOAD_BYTES;
  }

  function visit(value, depth) {
    if (++values > MAX_PAYLOAD_VALUES || depth > MAX_PAYLOAD_DEPTH) return 'PAYLOAD_LIMIT';
    if (typeof value === 'string') {
      if (value.length > MAX_PAYLOAD_BYTES - bytes) return 'PAYLOAD_LIMIT';
      return addBytes(Buffer.byteLength(JSON.stringify(value))) ? null : 'PAYLOAD_LIMIT';
    }
    if (value === null || typeof value === 'boolean' || Number.isFinite(value)) {
      return addBytes(String(value).length) ? null : 'PAYLOAD_LIMIT';
    }
    if (typeof value !== 'object' || ancestors.has(value)) return 'INVALID_DATA';
    const array = Array.isArray(value);
    if (!array && Object.getPrototypeOf(value) !== Object.prototype) return 'INVALID_DATA';
    if ((array && value.length > MAX_PAYLOAD_VALUES - values) || !addBytes(2)) return 'PAYLOAD_LIMIT';

    ancestors.add(value);
    let count = 0;
    for (const key of Object.keys(value)) {
      if (count && !addBytes(1)) return 'PAYLOAD_LIMIT';
      if (array) {
        if (key !== String(count)) return 'INVALID_DATA';
      } else {
        const keyError = visit(key, depth + 1);
        if (keyError) return keyError;
        if (!addBytes(1)) return 'PAYLOAD_LIMIT';
      }
      const valueError = visit(value[key], depth + 1);
      if (valueError) return valueError;
      count++;
    }
    ancestors.delete(value);
    return array && count !== value.length ? 'INVALID_DATA' : null;
  }

  return visit(data, 0);
}

function resolveTestDirectory(directory, tempDirectory) {
  if (!isAbsolute(directory)) throw new Error('A test directory must be absolute.');
  const resolved = realpathSync(directory);
  const fromTemp = relative(realpathSync(tempDirectory), resolved);
  if (!fromTemp || fromTemp === '..' || fromTemp.startsWith(`..${sep}`) || isAbsolute(fromTemp) || !statSync(resolved).isDirectory()) {
    throw new Error('A separate directory under the system temp directory is required.');
  }
  return resolved;
}

function getTrustedStorageWindow(event, getWindow, pageUrl) {
  const win = getWindow();
  if (!win || win.isDestroyed() || event.sender !== win.webContents) return null;
  const frame = event.senderFrame;
  return frame && frame === win.webContents.mainFrame && frame.url === pageUrl ? win : null;
}

function registerStorageIpc(ipcMain, { getWindow, pageUrl, testDirectory, tempDirectory }) {
  let queue = Promise.resolve();
  let storage;
  let directory;
  let readFailed = false;

  function handle(channel, argumentCount, operation) {
    ipcMain.handle(channel, (event, ...args) => {
      if (!getTrustedStorageWindow(event, getWindow, pageUrl)) return failure('UNTRUSTED_SENDER', '保存APIの呼び出し元を確認できません。');
      if (args.length !== argumentCount) return failure('INVALID_ARGUMENTS', '保存APIの引数が不正です。');
      if (!testDirectory) return { status: 'unconfigured' };

      const request = queue.then(() => {
        if (!getTrustedStorageWindow(event, getWindow, pageUrl)) return failure('UNTRUSTED_SENDER', '保存APIの呼び出し元を確認できません。');
        try {
          if (!directory) directory = resolveTestDirectory(testDirectory, tempDirectory);
          if (realpathSync(testDirectory) !== directory) throw new Error('The test directory changed.');
          const file = lstatSync(join(directory, 'invoice.sqlite'), { throwIfNoEntry: false });
          if (file && (!file.isFile() || file.nlink !== 1)) throw new Error('The database must be a regular test file.');
          if (!storage) storage = createSqliteStorage(directory, { validateStorageData });
        } catch {
          return failure('INVALID_STORAGE_LOCATION', 'テスト用の保存先を利用できません。');
        }
        return operation(...args);
      });
      queue = request.then(() => undefined, () => undefined);
      return request;
    });
  }

  handle('invoice-storage:load', 0, () => {
    try {
      const result = storage.load();
      if (result.status !== 'missing') readFailed = false;
      return result;
    } catch (error) {
      readFailed = true;
      return failure('LOAD_FAILED', '保存済みデータを読み込めませんでした。', error.details);
    }
  });

  handle('invoice-storage:save', 1, data => {
    if (readFailed) return failure('LOAD_REQUIRED', '読み込みに失敗したため、読み込みが正常に完了するまで保存できません。');
    try {
      const invalid = checkSavePayload(data);
      if (invalid) return failure(invalid, invalid === 'PAYLOAD_LIMIT' ? '保存データがサイズまたは構造の上限を超えています。' : '保存データの形式が不正です。');
      storage.save(data);
      return { status: 'ok' };
    } catch (error) {
      if (error.code === 'SQLITE_INVALID_COMMON_DATA' || error.code === 'SQLITE_LOSSY_VALUE') {
        return failure('INVALID_DATA', '保存データの検証に失敗しました。', error.details);
      }
      return failure('SAVE_FAILED', 'データを保存できませんでした。');
    }
  });
}

module.exports = { registerStorageIpc, getTrustedStorageWindow };
