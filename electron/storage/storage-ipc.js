'use strict';

const { lstatSync, realpathSync, statSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { isAbsolute, join, relative, sep } = require('node:path');
const { createSqliteStorage } = require('./sqlite-storage');
const { createStorageBackup, inspectStorageBackup, planStorageRestore, restoreStorageBackup } = require('./storage-backup');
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

function registerStorageIpc(ipcMain, { getWindow, pageUrl, testDirectory, tempDirectory, startupLocation, inspectDatabaseFile, dialog, restoreLocations }) {
  let queue = Promise.resolve();
  let storage;
  let directory;
  let readFailed = false;
  let startupState = 'pending';
  let startupToken;
  let documentGeneration = 0;
  let databaseExpected = false;
  let expectedPrevious;
  let selectedBackup;
  let restoreCompleted = false;

  const restartRequired = () => failure('RESTART_REQUIRED', '復元先を記憶しました。再起動するまで元の管理用フォルダには保存できません。');

  function handle(channel, argumentCount, operation) {
    ipcMain.handle(channel, (event, ...args) => {
      const window = getTrustedStorageWindow(event, getWindow, pageUrl);
      if (!window) return failure('UNTRUSTED_SENDER', '保存APIの呼び出し元を確認できません。');
      if (args.length !== argumentCount) return failure('INVALID_ARGUMENTS', '保存APIの引数が不正です。');
      const generation = documentGeneration;
      const isCurrent = () => generation === documentGeneration && getTrustedStorageWindow(event, getWindow, pageUrl) === window;
      const request = queue.then(() => {
        if (!isCurrent()) {
          return failure('UNTRUSTED_SENDER', '保存APIの呼び出し元を確認できません。');
        }
        return operation({ window, isCurrent }, ...args);
      });
      queue = request.then(() => undefined, () => undefined);
      return request;
    });
  }

  function openStorage() {
    if (testDirectory) {
      if (!directory) directory = resolveTestDirectory(testDirectory, tempDirectory);
      if (realpathSync(testDirectory) !== directory) throw new Error('The test directory changed.');
      const file = lstatSync(join(directory, 'invoice.sqlite'), { throwIfNoEntry: false });
      if (file && (!file.isFile() || file.nlink !== 1)) throw new Error('The database must be a regular test file.');
    } else {
      directory = startupLocation.directory;
      if (realpathSync(directory) !== directory || !statSync(directory).isDirectory()) {
        throw new Error('The storage directory changed.');
      }
      const exists = inspectDatabaseFile(directory);
      if (!exists && databaseExpected) throw new Error('The database disappeared.');
      if (exists) databaseExpected = true;
    }
    if (!storage) storage = createSqliteStorage(directory, { validateStorageData });
  }

  function loadStorage() {
    openStorage();
    const result = storage.load();
    if (!testDirectory && result.status === 'missing' && databaseExpected) throw new Error('The database disappeared.');
    return result;
  }

  function loadFailure(error) {
    if (error.code === 'SQLITE_IMAGE_READ_FAILED') return failure('LOAD_FAILED', error.message);
    const unsupported = error.code === 'SQLITE_UNSUPPORTED_SCHEMA' || error.code === 'SQLITE_UNSUPPORTED_COMMON_VERSION' ||
      error.details?.some(issue => issue.path === 'schemaVersion');
    return failure('LOAD_FAILED', unsupported ? '保存済みデータの形式バージョンに対応していません。' :
      '保存済みデータを読み込めませんでした。管理用フォルダとDBの状態を確認してください。', error.details);
  }

  function accessFailure() {
    if (restoreCompleted) return restartRequired();
    if (testDirectory) return null;
    if (startupLocation.status === 'unconfigured') return { status: 'unconfigured' };
    if (startupState === 'failed') return failure('LOAD_REQUIRED', '起動時の読み込みまたは復元に失敗したため、保存データを保護しています。');
    if (startupState !== 'ready') return failure('STARTUP_PENDING', '起動時のデータ復元が完了していません。');
    return null;
  }

  handle('invoice-storage:startup-load', 0, () => {
    if (restoreCompleted) return restartRequired();
    if (testDirectory) return { status: 'test_mode' };
    if (startupLocation.status !== 'ok') {
      if (startupLocation.status === 'error') startupState = 'failed';
      return startupLocation;
    }
    if (startupState !== 'pending') return failure('STARTUP_ALREADY_REQUESTED', '起動時の読み込みはすでに開始されています。');
    try {
      const result = loadStorage();
      expectedPrevious = result.data;
      startupToken = randomUUID();
      startupState = 'awaiting_confirmation';
      return { ...result, startupToken };
    } catch (error) {
      startupState = 'failed';
      return loadFailure(error);
    }
  });

  handle('invoice-storage:startup-confirm', 2, (_, token, restored) => {
    if (startupState !== 'awaiting_confirmation' || token !== startupToken || typeof restored !== 'boolean') {
      return failure('INVALID_STARTUP_CONFIRMATION', '起動時復元の確認情報が不正です。');
    }
    startupToken = undefined;
    startupState = restored ? 'ready' : 'failed';
    return { status: 'ok' };
  });

  handle('invoice-storage:load', 0, () => {
    const blocked = accessFailure();
    if (blocked) return blocked;
    try {
      const result = loadStorage();
      if (result.status !== 'missing') readFailed = false;
      return result;
    } catch (error) {
      readFailed = true;
      if (!testDirectory) startupState = 'failed';
      return loadFailure(error);
    }
  });

  handle('invoice-storage:save', 1, (_, data) => {
    const blocked = accessFailure();
    if (blocked) return blocked;
    if (readFailed) return failure('LOAD_REQUIRED', '読み込みに失敗したため、読み込みが正常に完了するまで保存できません。');
    try {
      const invalid = checkSavePayload(data);
      if (invalid) return failure(invalid, invalid === 'PAYLOAD_LIMIT' ? '保存データがサイズまたは構造の上限を超えています。' : '保存データの形式が不正です。');
      openStorage();
      storage.save(data, testDirectory ? undefined : expectedPrevious);
      if (!testDirectory) {
        databaseExpected = true;
        expectedPrevious = data;
      }
      return { status: 'ok' };
    } catch (error) {
      if (error.code === 'SQLITE_STALE_SNAPSHOT') {
        return failure('STORAGE_CONFLICT', '別のアプリや操作で保存データが変更されました。上書きを中止しました。アプリを再起動して最新のデータを読み込んでください。');
      }
      if (error.code === 'SQLITE_INVALID_COMMON_DATA' || error.code === 'SQLITE_LOSSY_VALUE') {
        return failure('INVALID_DATA', '保存データの検証に失敗しました。', error.details);
      }
      if (['SQLITE_IMAGE_READ_FAILED', 'SQLITE_IMAGE_WRITE_FAILED', 'SQLITE_INVALID_IMAGE_DATA'].includes(error.code)) {
        return failure(error.code, error.message);
      }
      return failure('SAVE_FAILED', 'データを保存できませんでした。');
    }
  });

  handle('invoice-storage:backup', 0, async ({ window, isCurrent }) => {
    const blocked = accessFailure();
    if (blocked) return blocked;
    try {
      openStorage();
      if (!inspectDatabaseFile(directory)) return failure('NO_BACKUP_DATA', 'バックアップできる保存済みデータがありません。');
      const selected = await dialog.showOpenDialog(window, { title: 'バックアップの保存先を選択', properties: ['openDirectory'] });
      if (selected.canceled) return { status: 'canceled' };
      if (!isCurrent()) return failure('UNTRUSTED_SENDER', 'バックアップの呼び出し元を確認できません。');
      openStorage();
      if (!inspectDatabaseFile(directory)) return failure('NO_BACKUP_DATA', 'バックアップできる保存済みデータがありません。');
      return { status: 'ok', ...await createStorageBackup(directory, selected.filePaths[0]) };
    } catch (error) {
      const messages = {
        SQLITE_IMAGE_READ_FAILED: '参照画像が見つからないか、内容が破損しています。',
        SQLITE_CORRUPT_STORAGE: '保存済みDBの整合性を確認できませんでした。',
        SQLITE_INVALID_COMMON_DATA: 'DB内の保存データが不正です。',
        SQLITE_UNSUPPORTED_SCHEMA: 'DBの形式バージョンに対応していません。',
        SQLITE_UNSUPPORTED_COMMON_VERSION: '保存データの形式バージョンに対応していません。'
      };
      const known = ['NO_BACKUP_DATA', 'BACKUP_INSIDE_STORAGE', 'INVALID_BACKUP_DIRECTORY', 'INVALID_BACKUP_SOURCE',
        'BACKUP_IMAGE_WRITE_FAILED', 'INVALID_DATABASE_FILE', 'UNSUPPORTED_DATABASE', 'DATABASE_IN_USE'];
      const message = messages[error.code] || (known.includes(error.code) ? error.message :
        'バックアップを作成できませんでした。元のデータと保存先の空き容量・アクセス権を確認してください。');
      return failure('BACKUP_FAILED', message);
    }
  });

  function backupValidationFailure(error, fallback = 'バックアップを読み取れませんでした。フォルダのアクセス権とDBの状態を確認してください。') {
    const readable = ['INVALID_BACKUP_DIRECTORY', 'INVALID_BACKUP_PATH', 'BACKUP_FILE_MISSING', 'BACKUP_INCOMPLETE',
      'INVALID_BACKUP_MANIFEST', 'UNSUPPORTED_BACKUP_FORMAT', 'BACKUP_SIZE_MISMATCH', 'BACKUP_HASH_MISMATCH',
      'BACKUP_SCHEMA_MISMATCH', 'BACKUP_IMAGES_MISMATCH', 'INVALID_DATABASE_FILE', 'UNSUPPORTED_DATABASE',
      'DATABASE_IN_USE', 'BACKUP_DATABASE_UNREADABLE', 'SQLITE_CORRUPT_STORAGE', 'SQLITE_UNSUPPORTED_SCHEMA', 'SQLITE_UNSUPPORTED_COMMON_VERSION',
      'SQLITE_UNRECOGNIZED_DATABASE', 'SQLITE_IMAGE_READ_FAILED', 'NO_BACKUP_DATA', 'BACKUP_CHANGED',
      'INVALID_RESTORE_DESTINATION', 'RESTORE_LOCATION_CHANGED', 'SETTINGS_WRITE_FAILED', 'SETTINGS_READ_FAILED',
      'INVALID_SETTINGS', 'APPLICATION_DIRECTORY', 'ACCESS_DENIED', 'DIRECTORY_MISSING', 'INVALID_DIRECTORY'];
    if (readable.includes(error.code)) return failure(error.code, error.message);
    if (error.code === 'SQLITE_INVALID_COMMON_DATA') {
      return failure(error.code, 'バックアップDB内の共通保存データが不正か、未対応の形式です。');
    }
    return failure('BACKUP_VALIDATION_FAILED', fallback);
  }

  handle('invoice-storage:backup-validate', 0, async ({ window, isCurrent }) => {
    selectedBackup = undefined;
    try {
      const selected = await dialog.showOpenDialog(window, { title: '検証するバックアップフォルダを選択', properties: ['openDirectory'] });
      if (selected.canceled) return { status: 'canceled' };
      if (!isCurrent()) return failure('UNTRUSTED_SENDER', 'バックアップの呼び出し元を確認できません。');
      const checked = await inspectStorageBackup(selected.filePaths[0], inspectDatabaseFile);
      if (!isCurrent()) return failure('UNTRUSTED_SENDER', 'バックアップの呼び出し元を確認できません。');
      selectedBackup = checked;
      return { status: 'ok', ...checked.summary };
    } catch (error) {
      return backupValidationFailure(error);
    }
  });

  handle('invoice-storage:backup-restore', 0, async ({ window, isCurrent }) => {
    if (testDirectory) return failure('RESTORE_TEST_MODE', 'テスト用保存先の設定中は復元できません。');
    if (restoreCompleted) return restartRequired();
    if (!selectedBackup) return failure('NO_SELECTED_BACKUP', '復元するバックアップを選択して検証してください。');
    const checked = selectedBackup;
    if (checked.ownerCount !== 1 || checked.areaCount !== 1) {
      return failure('UNSUPPORTED_RESTORE_SCOPE', '復元にはオーナーと管理領域がそれぞれ1件必要です。');
    }
    try {
      const checkEditor = () => window.webContents.executeJavaScript('getBackupRestoreBlockReason()');
      const blocked = await checkEditor();
      if (blocked) return failure('RESTORE_UNSAVED', blocked);
      if (!isCurrent()) return failure('UNTRUSTED_SENDER', '復元の呼び出し元を確認できません。');
      const selected = await dialog.showOpenDialog(window, { title: '復元先の親フォルダを選択', properties: ['openDirectory'] });
      if (selected.canceled) return { status: 'canceled' };
      if (!isCurrent()) return failure('UNTRUSTED_SENDER', '復元の呼び出し元を確認できません。');
      const pendingDirectory = restoreLocations.read();
      const activeDirectory = startupLocation.directory;
      const previousDirectory = activeDirectory || pendingDirectory;
      const target = planStorageRestore(selected.filePaths[0], [checked.directory, activeDirectory, pendingDirectory]);
      restoreLocations.validateParent(target.parent);
      const { createdAt, invoiceCount, customerCount, issuerCount } = checked.summary;
      const confirmation = await dialog.showMessageBox(window, {
        type: 'warning', title: 'バックアップの復元', message: 'このバックアップを新しい管理用フォルダに復元しますか？',
        detail: `作成日時：${new Date(createdAt).toLocaleString('ja-JP')}\n請求書：${invoiceCount}件 ／ 顧客：${customerCount}件 ／ 発行者：${issuerCount}件\n\n復元先：${target.directory}\n元の管理用フォルダ：${previousDirectory || '未設定'}\n\n復元先はアプリを再起動したときに使用します。`,
        buttons: ['キャンセル', '復元する'], defaultId: 0, cancelId: 0, noLink: true
      });
      if (confirmation.response !== 1) return { status: 'canceled' };
      if (!isCurrent()) return failure('UNTRUSTED_SENDER', '復元の呼び出し元を確認できません。');
      const changed = await checkEditor();
      if (changed) return failure('RESTORE_UNSAVED', changed);
      await restoreStorageBackup(checked, target, inspectDatabaseFile, restored => {
        if (!isCurrent()) throw new Error('The window changed during restore.');
        restoreLocations.commit(restored, pendingDirectory, previousDirectory);
        restoreCompleted = true;
      });
      return { status: 'ok', directory: target.directory, previousDirectory };
    } catch (error) {
      return backupValidationFailure(error, 'バックアップを復元できませんでした。保存先設定は変更していません。空き容量やアクセス権を確認してください。');
    }
  });

  return () => {
    documentGeneration++;
    startupState = 'pending';
    startupToken = undefined;
    expectedPrevious = undefined;
    selectedBackup = undefined;
  };
}

module.exports = { registerStorageIpc, getTrustedStorageWindow };
