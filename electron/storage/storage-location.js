'use strict';

const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { isAbsolute, join, relative, sep } = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { createSqliteStorage } = require('./sqlite-storage');
const { getTrustedStorageWindow } = require('./storage-ipc');
const { validateStorageData } = require('../../js/storage/storage-validator');

const SETTINGS_FILE = 'storage-location.json';

function locationError(code, message) {
  return Object.assign(new Error(message), { code });
}

function failure(code, message, directory) {
  return { status: 'error', code, message, ...(directory ? { directory } : {}) };
}

function readLocationSettings(filename) {
  let content;
  try {
    content = fs.readFileSync(filename, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw locationError('SETTINGS_READ_FAILED', '管理用フォルダの端末設定を読み込めませんでした。');
  }
  let settings;
  try { settings = JSON.parse(content); } catch { /* Report the same error as an invalid setting. */ }
  if (typeof settings?.directory !== 'string' || !isAbsolute(settings.directory)) {
    throw locationError('INVALID_SETTINGS', '管理用フォルダの端末設定が不正です。フォルダを選び直してください。');
  }
  return settings;
}

function writeLocation(filename, directory, previousDirectory) {
  const temporary = `${filename}.${randomUUID()}.tmp`;
  let created = false;
  try {
    const fd = fs.openSync(temporary, 'wx', 0o600);
    created = true;
    try {
      fs.writeFileSync(fd, JSON.stringify({ directory, ...(previousDirectory ? { previousDirectory } : {}) }));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, filename);
    created = false;
  } catch {
    throw locationError('SETTINGS_WRITE_FAILED', '管理用フォルダの端末設定を保存できませんでした。');
  } finally {
    if (created) {
      try { fs.unlinkSync(temporary); } catch { /* Preserve the original write error. */ }
    }
  }
}

function inspectDatabaseFile(directory) {
  const filename = join(directory, 'invoice.sqlite');
  const entry = fs.lstatSync(filename, { throwIfNoEntry: false });
  if (!entry) return false;
  if (!entry.isFile() || entry.nlink !== 1) {
    throw locationError('INVALID_DATABASE_FILE', 'invoice.sqlite が通常のファイルではありません。');
  }

  // SQLite may create shared-memory files even with a read-only WAL connection.
  const header = Buffer.alloc(20);
  const fd = fs.openSync(filename, 'r');
  let bytes;
  try { bytes = fs.readSync(fd, header, 0, header.length, 0); } finally { fs.closeSync(fd); }
  if (bytes === header.length && header.subarray(0, 16).toString() === 'SQLite format 3\0' && (header[18] === 2 || header[19] === 2)) {
    throw locationError('UNSUPPORTED_DATABASE', 'WAL形式の invoice.sqlite はこの画面では読み取り専用で確認できません。');
  }
  if (['-journal', '-wal', '-shm'].some(suffix => fs.lstatSync(filename + suffix, { throwIfNoEntry: false }))) {
    throw locationError('DATABASE_IN_USE', 'invoice.sqlite に付随ファイルがあります。使用中のアプリを閉じてから確認してください。');
  }
  return true;
}

function checkDatabase(directory) {
  if (!inspectDatabaseFile(directory)) return;
  try {
    const result = createSqliteStorage(directory, { validateStorageData }).load();
    if (result.status === 'missing') throw new Error('The database disappeared.');
  } catch (error) {
    if (error.code === 'SQLITE_UNSUPPORTED_SCHEMA' || error.code === 'SQLITE_UNSUPPORTED_COMMON_VERSION' ||
        (error.code === 'SQLITE_INVALID_COMMON_DATA' && error.details?.some(issue => issue.path === 'schemaVersion'))) {
      throw locationError('UNSUPPORTED_DATABASE', 'invoice.sqlite の保存形式バージョンに対応していません。');
    }
    throw locationError('DATABASE_READ_FAILED', 'invoice.sqlite を読み取り専用で確認できませんでした。破損、アクセス権、または請求書アプリのDBかどうかを確認してください。');
  }
}

function validateDirectory(candidate, applicationRoot) {
  if (typeof candidate !== 'string' || !isAbsolute(candidate)) {
    throw locationError('INVALID_DIRECTORY', '有効なフォルダを選んでください。');
  }
  try {
    const directory = fs.realpathSync(candidate);
    if (!fs.statSync(directory).isDirectory()) throw locationError('INVALID_DIRECTORY', '選択した場所はフォルダではありません。');
    const fromApplication = relative(applicationRoot, directory);
    if (!fromApplication || (!isAbsolute(fromApplication) && fromApplication !== '..' && !fromApplication.startsWith(`..${sep}`))) {
      throw locationError('APPLICATION_DIRECTORY', 'アプリのソースやインストール先の中は管理用フォルダに指定できません。');
    }
    fs.accessSync(directory, fs.constants.R_OK | fs.constants.W_OK);
    return directory;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      throw locationError('DIRECTORY_MISSING', '指定した管理用フォルダが見つかりません。');
    }
    if (error.code === 'EACCES' || error.code === 'EPERM') {
      throw locationError('ACCESS_DENIED', '管理用フォルダまたは既存DBへのアクセス権がありません。');
    }
    throw error;
  }
}

function getStartupStorageLocation(userData, applicationRoot) {
  let directory;
  try {
    directory = readLocationSettings(join(userData, SETTINGS_FILE))?.directory;
    if (!directory) return { status: 'unconfigured' };
    return { status: 'ok', directory: validateDirectory(directory, fs.realpathSync(applicationRoot)) };
  } catch (error) {
    return failure(error.code || 'LOCATION_CHECK_FAILED', error.message, directory);
  }
}

function createRestoreLocationSettings(userData, applicationRoot) {
  const filename = join(userData, SETTINGS_FILE);
  const root = fs.realpathSync(applicationRoot);
  function read() {
    const value = readLocationSettings(filename);
    if (!value) return null;
    const previous = value.previousDirectory;
    return { directory: value.directory, ...(typeof previous === 'string' && isAbsolute(previous) ? { previousDirectory: previous } : {}) };
  }
  return {
    read,
    validate: candidate => validateDirectory(candidate, root),
    commit(next, expected) {
      if (!isDeepStrictEqual(read(), expected)) {
        throw locationError('RESTORE_LOCATION_CHANGED', '管理用フォルダの設定が変更されたため、復元を中止しました。');
      }
      if (next) writeLocation(filename, next.directory, next.previousDirectory);
      else {
        try { fs.unlinkSync(filename); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
    }
  };
}

function registerStorageLocationIpc(ipcMain, { getWindow, pageUrl, dialog, userData, applicationRoot, activity, isRestorePending }) {
  const filename = join(userData, SETTINGS_FILE);
  const root = fs.realpathSync(applicationRoot);

  function handle(channel, operation) {
    ipcMain.handle(channel, async (event, ...args) => {
      const win = getTrustedStorageWindow(event, getWindow, pageUrl);
      if (!win) return failure('UNTRUSTED_SENDER', '管理用フォルダ設定の呼び出し元を確認できません。');
      if (args.length) return failure('INVALID_ARGUMENTS', '管理用フォルダ設定の引数が不正です。');
      return operation(event, win);
    });
  }

  handle('invoice-storage-location:get', () => {
    let directory;
    let previous;
    try {
      const settings = readLocationSettings(filename);
      directory = settings?.directory;
      if (!directory) return { status: 'unconfigured' };
      previous = settings.previousDirectory;
      if (typeof previous !== 'string' || !isAbsolute(previous)) previous = undefined;
      checkDatabase(validateDirectory(directory, root));
      return { status: 'ok', directory, ...(previous ? { previousDirectory: previous } : {}) };
    } catch (error) {
      return { ...failure(error.code || 'LOCATION_CHECK_FAILED', error.message, directory), ...(previous ? { previousDirectory: previous } : {}) };
    }
  });

  handle('invoice-storage-location:choose', async (event, win) => {
    if (activity.choosingLocation) return failure('DIALOG_BUSY', 'フォルダ選択ダイアログをすでに開いています。');
    if (activity.restoring || isRestorePending()) return failure('RESTORE_PENDING', '復元の確認が終わるまで管理用フォルダを変更できません。');
    activity.choosingLocation = true;
    try {
      const result = await dialog.showOpenDialog(win, { title: '管理用フォルダを選択', properties: ['openDirectory'] });
      if (result.canceled) return { status: 'canceled' };
      if (!getTrustedStorageWindow(event, getWindow, pageUrl)) {
        return failure('UNTRUSTED_SENDER', '管理用フォルダ設定の呼び出し元を確認できません。');
      }
      const directory = validateDirectory(result.filePaths[0], root);
      checkDatabase(directory);
      writeLocation(filename, directory);
      return { status: 'ok', directory };
    } catch (error) {
      return failure(error.code || 'LOCATION_CHECK_FAILED', error.message);
    } finally {
      activity.choosingLocation = false;
    }
  });
}

module.exports = { registerStorageLocationIpc, getStartupStorageLocation, inspectDatabaseFile, createRestoreLocationSettings };
