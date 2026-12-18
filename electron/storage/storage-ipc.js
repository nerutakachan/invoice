'use strict';

const { lstatSync, realpathSync, statSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { isAbsolute, join, relative, sep } = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { createSqliteStorage } = require('./sqlite-storage');
const { createImageSession } = require('./image-ipc');
const { createStorageBackup, inspectStorageBackup, isBackupAreaId, ACCOUNT_BACKUP_FORMAT_VERSION } = require('./storage-backup');
const { planStorageRestore, sameDirectory } = require('./storage-restore');
const { sqliteStorageError } = require('./sqlite-schema');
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

function registerStorageIpc(ipcMain, {
  getWindow, pageUrl, testDirectory, tempDirectory, startupLocation, inspectDatabaseFile, dialog,
  restoreLocations, restoreJournal, activity, recoveryPending, recoveryFailure, onRestoreCompleted, canUseSavedData, decodeImage
}) {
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
  const imageSession = createImageSession(decodeImage);

  const restartRequired = () => failure('RESTART_REQUIRED', '復元後のデータを使うにはアプリの再起動が必要です。');
  function stopAfterRecoveryError(error) {
    console.error(error);
    recoveryFailure = failure(error.code, error.message);
    return recoveryFailure;
  }

  async function undoAfterStartupFailure() {
    try {
      await restoreJournal.confirmStartup(false);
      recoveryPending = false;
      restoreCompleted = true;
      return failure('RESTART_REQUIRED', '復元したデータを読み込めなかったため、復元前の状態に戻しました。アプリを再起動してください。');
    } catch (error) {
      return stopAfterRecoveryError(error);
    }
  }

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
        if (!canUseSavedData?.()) return failure('LICENSE_REQUIRED', '保存・読込には製品キーの認証が必要です。');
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
    let rawData;
    const result = storage.load({ onRawSnapshot: data => { rawData = data; } });
    if (!testDirectory && result.status === 'missing' && databaseExpected) throw new Error('The database disappeared.');
    return { result, rawData };
  }

  function loadFailure(error) {
    if (error.code === 'SQLITE_IMAGE_READ_FAILED') return failure('LOAD_FAILED', error.message);
    const unsupported = error.code === 'SQLITE_UNSUPPORTED_SCHEMA' || error.code === 'SQLITE_UNSUPPORTED_COMMON_VERSION' ||
      error.details?.some(issue => issue.path === 'schemaVersion');
    return failure('LOAD_FAILED', unsupported ? '保存済みデータの形式バージョンに対応していません。' :
      '保存済みデータを読み込めませんでした。管理用フォルダとDBの状態を確認してください。', error.details);
  }

  function accessFailure() {
    if (recoveryFailure) return recoveryFailure;
    if (restoreCompleted) return restartRequired();
    if (testDirectory) return null;
    if (startupLocation.status === 'unconfigured') return { status: 'unconfigured' };
    if (startupState === 'failed') return failure('LOAD_REQUIRED', '起動時の読み込みまたは復元に失敗したため、保存データを保護しています。');
    if (startupState !== 'ready') return failure('STARTUP_PENDING', '起動時のデータ復元が完了していません。');
    return null;
  }

  handle('invoice-storage:startup-load', 0, async () => {
    if (recoveryFailure) return recoveryFailure;
    if (restoreCompleted) return restartRequired();
    if (testDirectory) return { status: 'test_mode' };
    if (startupLocation.status !== 'ok') {
      if (recoveryPending) return undoAfterStartupFailure();
      if (startupLocation.status === 'error') startupState = 'failed';
      return startupLocation;
    }
    if (startupState !== 'pending') return failure('STARTUP_ALREADY_REQUESTED', '起動時の読み込みはすでに開始されています。');
    try {
      const { result, rawData } = loadStorage();
      if (recoveryPending && result.status !== 'ok') return undoAfterStartupFailure();
      expectedPrevious = result.data;
      const data = imageSession.load(rawData ?? null);
      startupToken = randomUUID();
      startupState = 'awaiting_confirmation';
      return { ...result, data, startupToken };
    } catch (error) {
      startupState = 'failed';
      if (recoveryPending) return undoAfterStartupFailure();
      return loadFailure(error);
    }
  });

  handle('invoice-storage:startup-confirm', 2, async (_, token, restored) => {
    if (startupState !== 'awaiting_confirmation' || token !== startupToken || typeof restored !== 'boolean') {
      return failure('INVALID_STARTUP_CONFIRMATION', '起動時復元の確認情報が不正です。');
    }
    startupToken = undefined;
    if (recoveryPending) {
      if (!restored) return undoAfterStartupFailure();
      try {
        await restoreJournal.confirmStartup(true);
        recoveryPending = false;
      } catch (error) {
        startupState = 'failed';
        return stopAfterRecoveryError(error);
      }
    }
    startupState = restored ? 'ready' : 'failed';
    return { status: 'ok' };
  });

  handle('invoice-storage:load', 0, () => {
    const blocked = accessFailure();
    if (blocked) return blocked;
    try {
      const { result, rawData } = loadStorage();
      if (result.status !== 'missing') readFailed = false;
      return { ...result, data: imageSession.load(rawData ?? null) };
    } catch (error) {
      readFailed = true;
      if (!testDirectory) startupState = 'failed';
      return loadFailure(error);
    }
  });

  handle('invoice-storage:image-stage', 2, async ({ isCurrent }, areaId, original) => {
    const blocked = accessFailure();
    if (blocked) return blocked;
    if (readFailed) return failure('LOAD_REQUIRED', '読み込みに失敗したため画像を登録できません。');
    try {
      openStorage();
      return { status: 'ok', ...await imageSession.stage(areaId, original, isCurrent) };
    } catch (error) {
      return failure(error.code || 'INVALID_IMAGE', error.code ? error.message : '原画像を読み込めませんでした。');
    }
  });

  handle('invoice-storage:image-register', 5, async ({ isCurrent }, areaId, role, original, cropped, name) => {
    const blocked = accessFailure();
    if (blocked) return blocked;
    if (readFailed) return failure('LOAD_REQUIRED', '読み込みに失敗したため画像を登録できません。');
    try {
      openStorage();
      return { status: 'ok', ...await imageSession.register(directory, areaId, role, original, cropped, name, isCurrent) };
    } catch (error) {
      return failure(error.code || 'IMAGE_WRITE_FAILED', error.code ? error.message : '画像を登録できませんでした。');
    }
  });

  handle('invoice-storage:image-get', 3, (_, areaId, imageRef, kind) => {
    const blocked = accessFailure();
    if (blocked && blocked.code !== 'STARTUP_PENDING') return blocked;
    if (startupState !== 'awaiting_confirmation' && blocked) return blocked;
    try {
      openStorage();
      return { status: 'ok', ...imageSession.get(directory, areaId, imageRef, kind) };
    } catch (error) {
      return failure(error.code || 'IMAGE_READ_FAILED', error.code ? error.message : '画像を取得できませんでした。');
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
      const restored = imageSession.restore(directory, data);
      storage.save(restored, testDirectory ? undefined : expectedPrevious);
      imageSession.saved(restored);
      if (!testDirectory) {
        databaseExpected = true;
        expectedPrevious = restored;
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
      if (error.code === 'INVALID_IMAGE') return failure(error.code, error.message);
      return failure('SAVE_FAILED', 'データを保存できませんでした。');
    }
  });

  async function createBackup({ window, isCurrent }, areaId) {
    const blocked = accessFailure();
    if (blocked) return blocked;
    try {
      openStorage();
      if (!inspectDatabaseFile(directory)) return failure('NO_BACKUP_DATA', 'バックアップできる保存済みデータがありません。');
      const selected = await dialog.showOpenDialog(window, { title: 'バックアップの保存先を選択（管理用フォルダの外）', properties: ['openDirectory'] });
      if (selected.canceled) return { status: 'canceled' };
      if (!isCurrent()) return failure('UNTRUSTED_SENDER', 'バックアップの呼び出し元を確認できません。');
      openStorage();
      if (!inspectDatabaseFile(directory)) return failure('NO_BACKUP_DATA', 'バックアップできる保存済みデータがありません。');
      return { status: 'ok', ...await createStorageBackup(directory, selected.filePaths[0], areaId) };
    } catch (error) {
      if (error.code === 'INVALID_BACKUP_AREA') return failure(error.code, error.message);
      const messages = {
        SQLITE_IMAGE_READ_FAILED: '参照画像が見つからないか、内容が破損しています。',
        SQLITE_CORRUPT_STORAGE: '保存済みDBの整合性を確認できませんでした。',
        SQLITE_INVALID_COMMON_DATA: 'DB内の保存データが不正です。',
        SQLITE_UNSUPPORTED_SCHEMA: 'DBの形式バージョンに対応していません。',
        SQLITE_UNSUPPORTED_COMMON_VERSION: '保存データの形式バージョンに対応していません。'
      };
      const known = ['NO_BACKUP_DATA', 'BACKUP_INSIDE_STORAGE', 'INVALID_BACKUP_DIRECTORY', 'INVALID_BACKUP_SOURCE',
        'BACKUP_IMAGE_WRITE_FAILED', 'SQLITE_IMAGE_WRITE_FAILED', 'INVALID_DATABASE_FILE', 'UNSUPPORTED_DATABASE', 'DATABASE_IN_USE'];
      const message = messages[error.code] || (known.includes(error.code) ? error.message :
        'バックアップを作成できませんでした。元のデータと保存先の空き容量・アクセス権を確認してください。');
      return failure('BACKUP_FAILED', message);
    }
  }

  handle('invoice-storage:backup', 0, createBackup);
  handle('invoice-storage:backup-account', 1, (request, areaId) => {
    if (!isBackupAreaId(areaId)) return failure('INVALID_BACKUP_AREA', 'バックアップするアカウントIDが不正です。');
    return createBackup(request, areaId);
  });

  function backupValidationFailure(error, fallback = 'バックアップを読み取れませんでした。フォルダのアクセス権とDBの状態を確認してください。') {
    const readable = ['INVALID_BACKUP_DIRECTORY', 'INVALID_BACKUP_PATH', 'BACKUP_FILE_MISSING', 'BACKUP_INCOMPLETE',
      'INVALID_BACKUP_MANIFEST', 'UNSUPPORTED_BACKUP_FORMAT', 'BACKUP_SIZE_MISMATCH', 'BACKUP_HASH_MISMATCH',
      'BACKUP_SCHEMA_MISMATCH', 'BACKUP_AREA_MISMATCH', 'BACKUP_IMAGES_MISMATCH', 'BACKUP_UNLISTED_ENTRY', 'INVALID_DATABASE_FILE', 'UNSUPPORTED_DATABASE',
      'DATABASE_IN_USE', 'BACKUP_DATABASE_UNREADABLE', 'SQLITE_CORRUPT_STORAGE', 'SQLITE_UNSUPPORTED_SCHEMA', 'SQLITE_UNSUPPORTED_COMMON_VERSION',
      'SQLITE_UNRECOGNIZED_DATABASE', 'SQLITE_IMAGE_READ_FAILED', 'NO_BACKUP_DATA', 'BACKUP_CHANGED',
      'INVALID_RESTORE_DESTINATION', 'RESTORE_DESTINATION_HAS_DATABASE', 'RESTORE_DESTINATION_NOT_EMPTY',
      'RESTORE_TARGET_CHANGED', 'RESTORE_IMAGE_CONFLICT',
      'RESTORE_LOCATION_CHANGED', 'RESTORE_RECOVERY_REQUIRED', 'UNTRUSTED_SENDER', 'SETTINGS_WRITE_FAILED', 'SETTINGS_READ_FAILED',
      'INVALID_SETTINGS', 'APPLICATION_DIRECTORY', 'ACCESS_DENIED', 'DIRECTORY_MISSING', 'INVALID_DIRECTORY'];
    if (readable.includes(error.code)) return failure(error.code, error.message);
    if (error.code === 'SQLITE_INVALID_COMMON_DATA') {
      return failure(error.code, 'バックアップDB内の共通保存データが不正か、未対応の形式です。');
    }
    return failure('BACKUP_VALIDATION_FAILED', fallback);
  }

  handle('invoice-storage:backup-validate', 0, async ({ window, isCurrent }) => {
    if (restoreCompleted) return restartRequired();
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
    if (recoveryFailure) return recoveryFailure;
    if (restoreCompleted) return restartRequired();
    if (activity.choosingLocation) return failure('DIALOG_BUSY', '管理用フォルダの設定を閉じてから復元してください。');
    if (!selectedBackup) return failure('NO_SELECTED_BACKUP', '復元するバックアップを選択して検証してください。');
    const checked = selectedBackup;
    const accountBackup = checked.manifest.backupFormatVersion === ACCOUNT_BACKUP_FORMAT_VERSION;
    activity.restoring = true;
    let completed;
    try {
      if (restoreJournal.hasJob()) return failure('RESTORE_PENDING', '前回の復元の確認が残っています。アプリを再起動してください。');
      const checkEditor = () => window.webContents.executeJavaScript('getBackupRestoreBlockReason()');
      const blocked = await checkEditor();
      if (blocked) return failure('RESTORE_UNSAVED', blocked);
      if (!isCurrent()) return failure('UNTRUSTED_SENDER', '復元の呼び出し元を確認できません。');
      const previous = restoreLocations.read();
      const current = startupLocation.directory;
      if ((previous || current) && !sameDirectory(previous?.directory, current)) {
        return failure('RESTART_REQUIRED', '管理用フォルダの変更を適用するため、アプリを再起動してから復元してください。');
      }
      let destination;
      if (current && !accountBackup) {
        const choice = await dialog.showMessageBox(window, {
          type: 'question', title: '復元先を選択', message: 'どのフォルダに復元しますか？',
          detail: `現在の管理用フォルダ\n${current}`,
          buttons: ['キャンセル', '現在のフォルダを使う', '別のフォルダを選ぶ…'], defaultId: 1, cancelId: 0, noLink: true
        });
        if (choice.response === 0) return { status: 'canceled' };
        if (choice.response === 1) destination = current;
      }
      if (!isCurrent()) return failure('UNTRUSTED_SENDER', '復元の呼び出し元を確認できません。');
      if (!destination) {
        const selected = await dialog.showOpenDialog(window, {
          title: accountBackup ? '復元先の空のフォルダを選択' : '復元するフォルダを選択',
          defaultPath: current, properties: ['openDirectory', 'createDirectory']
        });
        if (selected.canceled) return { status: 'canceled' };
        destination = selected.filePaths[0];
      }
      if (!isCurrent()) return failure('UNTRUSTED_SENDER', '復元の呼び出し元を確認できません。');
      const target = planStorageRestore(destination, current, checked.directory, { emptyOnly: accountBackup });
      restoreLocations.validate(target.directory);
      const { createdAt, invoiceCount, customerCount, issuerCount } = checked.summary;
      const previousDirectory = sameDirectory(target.directory, current) ? undefined : current;
      const confirmation = await dialog.showMessageBox(window, {
        type: 'warning', title: 'バックアップの復元',
        message: target.overwrite ? 'このフォルダの請求書データを上書きしますか？' : '選んだフォルダにバックアップを復元しますか？',
        detail: `作成日時：${new Date(createdAt).toLocaleString('ja-JP')}\n請求書：${invoiceCount}件 ／ 顧客：${customerCount}件 ／ 発行者：${issuerCount}件\n\n復元先：${target.directory}\n\n復元したデータはアプリを再起動すると表示されます。`,
        buttons: ['キャンセル', target.overwrite ? '上書きして復元' : '復元する'], defaultId: 0, cancelId: 0, noLink: true
      });
      if (confirmation.response !== 1) return { status: 'canceled' };
      if (!isCurrent()) return failure('UNTRUSTED_SENDER', '復元の呼び出し元を確認できません。');
      const changed = await checkEditor();
      if (changed) return failure('RESTORE_UNSAVED', changed);
      await restoreJournal.restore(checked, target, previous, () => {
        if (!isCurrent()) throw sqliteStorageError('UNTRUSTED_SENDER', '復元の呼び出し元を確認できません。');
        if (!isDeepStrictEqual(restoreLocations.read(), previous)) {
          throw sqliteStorageError('RESTORE_LOCATION_CHANGED', '管理用フォルダの設定が変わったため復元を中止しました。');
        }
      });
      restoreCompleted = true;
      completed = { status: 'ok', directory: target.directory, previousDirectory, overwrite: target.overwrite };
    } catch (error) {
      if (error.code === 'RESTORE_RECOVERY_REQUIRED') return stopAfterRecoveryError(error);
      return backupValidationFailure(error, 'バックアップを復元できませんでした。空き容量やアクセス権を確認してください。');
    } finally {
      activity.restoring = false;
    }
    await onRestoreCompleted(window, completed.directory);
    return completed;
  });

  return () => {
    documentGeneration++;
    startupState = 'pending';
    startupToken = undefined;
    expectedPrevious = undefined;
    imageSession.reset();
    selectedBackup = undefined;
  };
}

module.exports = { registerStorageIpc, getTrustedStorageWindow };
