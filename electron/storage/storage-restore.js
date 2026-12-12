'use strict';

const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { isAbsolute, join, relative, dirname, basename } = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { DatabaseSync } = require('node:sqlite');
const {
  inspectStorageBackup, regularDirectory, isInside, describeFile, getBackupFile,
  checkBackupDatabase, checkAccountBackup, isBackupAreaId, BACKUP_FORMAT_VERSION, ACCOUNT_BACKUP_FORMAT_VERSION
} = require('./storage-backup');
const { createSqliteStorage } = require('./sqlite-storage');
const { verifySqliteSchema, sqliteStorageError, LEGACY_SQLITE_SCHEMA_VERSION, ACCOUNT_SQLITE_SCHEMA_VERSION } = require('./sqlite-schema');
const { isStorageImagePath } = require('./image-storage');
const { validateStorageData } = require('../../js/storage/storage-validator');

const DATABASE = 'invoice.sqlite';
const SAVED_DATABASE = 'original.sqlite';
const SIDECARS = ['-journal', '-wal', '-shm'];
const IMAGE_DIRECTORIES = ['images', 'images/originals', 'images/cropped'];
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const SHA256 = /^[a-f0-9]{64}$/;

function stat(filename) {
  return fs.lstatSync(filename, { bigint: true, throwIfNoEntry: false });
}

function identity(entry) {
  return entry ? `${entry.dev}:${entry.ino}` : null;
}

function sameDirectory(left, right) {
  return !!left && !!right && relative(left, right) === '';
}

function abort(code, message) {
  throw sqliteStorageError(code, message);
}

function changed() {
  abort('RESTORE_TARGET_CHANGED', '復元先の内容が変わったため、処理を中止しました。');
}

function recoveryError(cause) {
  return sqliteStorageError('RESTORE_RECOVERY_REQUIRED',
    '復元前の状態に戻す処理が残っています。管理用フォルダにアクセスできることを確認し、アプリを再起動してください。', { cause });
}

function getDestinationDatabase(directory) {
  const filename = join(directory, DATABASE);
  if (SIDECARS.some(suffix => stat(filename + suffix))) {
    abort('DATABASE_IN_USE', 'データベースの付随ファイルがあります。使用中のアプリを閉じてください。');
  }
  const entry = stat(filename);
  if (entry && (!entry.isFile() || entry.nlink !== 1n)) {
    abort('INVALID_DATABASE_FILE', '復元先の invoice.sqlite が通常のファイルではありません。');
  }
  return entry;
}

function requireEmptyDestination(directory, ownedStage) {
  if (fs.readdirSync(directory).some(name => name !== ownedStage)) {
    abort('RESTORE_DESTINATION_NOT_EMPTY', '形式2のバックアップを復元するには、空のフォルダを選んでください。');
  }
}

function planStorageRestore(candidate, current, backupDirectory, { emptyOnly = false } = {}) {
  const directory = regularDirectory(candidate);
  const sameAsCurrent = sameDirectory(current, directory);
  const overwrite = sameAsCurrent && !emptyOnly;
  const overlaps = root => root && (isInside(root, directory) || isInside(directory, root));
  if (overlaps(backupDirectory) || (!sameAsCurrent && overlaps(current))) {
    abort('INVALID_RESTORE_DESTINATION', 'バックアップ元や現在の管理用フォルダと重ならないフォルダを選んでください。');
  }
  if (emptyOnly) requireEmptyDestination(directory);
  const database = getDestinationDatabase(directory);
  if (!overwrite && database) {
    abort('RESTORE_DESTINATION_HAS_DATABASE', '選んだフォルダには請求書データベースがあります。別のフォルダを選んでください。');
  }
  return { directory, overwrite, directoryId: identity(stat(directory)), databaseId: identity(database) };
}

function syncDirectory(directory) {
  if (process.platform === 'win32') return; // Node cannot open a Windows directory for fsync.
  const fd = fs.openSync(directory, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

function flushFile(filename) {
  const fd = fs.openSync(filename, 'r+');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

function copyFile(source, destination) {
  fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
  flushFile(destination);
}

function imageEntry(directory, path, createdDirectories) {
  let filename = directory;
  const segments = path.split('/');
  for (const [index, segment] of segments.entries()) {
    filename = join(filename, segment);
    const entry = stat(filename);
    if (!entry) return null;
    if (index === segments.length - 1) {
      if (createdDirectories && !entry.isFile()) return null;
      if (!entry.isFile()) changed();
      return entry;
    }
    if (createdDirectories && !createdDirectories.some(dir => dir.path === segments.slice(0, index + 1).join('/') &&
      dir.id === identity(entry))) return null;
    if (!entry.isDirectory()) changed();
  }
}

async function matches(filename, expected) {
  const entry = stat(filename);
  if (!entry?.isFile() || entry.size !== BigInt(expected.size)) return false;
  const actual = await describeFile(filename, expected.path);
  return actual.sha256 === expected.sha256 && actual.size === expected.size &&
    identity(entry) === identity(stat(filename));
}

function ensureTarget(job) {
  regularDirectory(job.directory);
  if (identity(stat(job.directory)) !== job.directoryId) changed();
}

function stageDirectory(job) {
  return join(job.directory, `.invoice-restore-${job.id}`);
}

function ensureStage(job) {
  const stage = stageDirectory(job);
  const entry = stat(stage);
  if (!entry?.isDirectory() || identity(entry) !== job.stageId) changed();
  return stage;
}

function validateRecord(job) {
  const validFile = entry => entry && Number.isSafeInteger(entry.size) && entry.size > 0 && SHA256.test(entry.sha256);
  const validId = id => typeof id === 'string' && /^\d+:\d+$/.test(id);
  const validLocation = value => value === null || (value && typeof value.directory === 'string' &&
    isAbsolute(value.directory) && (value.previousDirectory === undefined ||
      (typeof value.previousDirectory === 'string' && isAbsolute(value.previousDirectory))));
  if (job?.version !== 1 || typeof job.id !== 'string' || !UUID.test(job.id) ||
      typeof job.directory !== 'string' || !isAbsolute(job.directory) || typeof job.overwrite !== 'boolean' ||
      !validId(job.directoryId) || (job.databaseId !== null && !validId(job.databaseId)) ||
      (job.stageId !== undefined && !validId(job.stageId)) || !validLocation(job.previous) ||
      !validLocation(job.next) || !job.next || !sameDirectory(job.next.directory, job.directory) ||
      !['preparing', 'applying', 'ready', 'cleanup'].includes(job.phase)) changed();
  const { backupFormatVersion = BACKUP_FORMAT_VERSION, schemaVersion = LEGACY_SQLITE_SCHEMA_VERSION, areaId } = job;
  if (backupFormatVersion === ACCOUNT_BACKUP_FORMAT_VERSION) {
    if (schemaVersion !== ACCOUNT_SQLITE_SCHEMA_VERSION || !isBackupAreaId(areaId) || job.overwrite || job.databaseId !== null) changed();
  } else if (backupFormatVersion !== BACKUP_FORMAT_VERSION || schemaVersion !== LEGACY_SQLITE_SCHEMA_VERSION || areaId !== undefined) changed();
  if (['applying', 'ready'].includes(job.phase) &&
      (!validId(job.stageId) || !validId(job.incomingId) || !validFile(job.incoming) ||
       (job.databaseId !== null && !validFile(job.original)) ||
       !Array.isArray(job.addedImages) || !job.addedImages.every(file => validFile(file) && isStorageImagePath(file.path)) ||
       !Array.isArray(job.createdDirectories) || !job.createdDirectories.every(entry =>
         IMAGE_DIRECTORIES.includes(entry.path) && validId(entry.id)))) changed();
  return job;
}

function createRestoreJournal(userData, locations, inspectDatabaseFile) {
  const filename = join(userData, 'storage-restore.json');
  const temporary = filename + '.tmp';

  function removeTemporary() {
    const entry = stat(temporary);
    if (!entry) return;
    if (!entry.isFile() || entry.nlink !== 1n) changed();
    fs.unlinkSync(temporary);
  }

  function read() {
    const entry = stat(filename);
    if (!entry) return null;
    if (!entry.isFile() || entry.nlink !== 1n) changed();
    return validateRecord(JSON.parse(fs.readFileSync(filename, 'utf8')));
  }

  function write(job) {
    removeTemporary();
    const fd = fs.openSync(temporary, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(job));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, filename);
    syncDirectory(userData);
  }

  function cleanup(job) {
    ensureTarget(job);
    const stage = stageDirectory(job);
    if (stat(stage)) {
      if (job.stageId) {
        ensureStage(job);
        fs.rmSync(stage, { recursive: true });
      } else {
        // A crash between mkdir and recording ownership can only leave an empty directory.
        if (!stat(stage)?.isDirectory()) changed();
        fs.rmdirSync(stage);
      }
      syncDirectory(job.directory);
    }
    removeTemporary();
    fs.unlinkSync(filename);
    syncDirectory(userData);
  }

  async function verifyInstalled(job) {
    ensureTarget(job);
    if (identity(getDestinationDatabase(job.directory)) !== job.incomingId ||
        !await matches(join(job.directory, DATABASE), job.incoming)) changed();
    const { schemaVersion = LEGACY_SQLITE_SCHEMA_VERSION, areaId } = job;
    checkBackupDatabase(job.directory, schemaVersion);
    const result = createSqliteStorage(job.directory, { validateStorageData }).load();
    if (result.status !== 'ok' || result.data.schemaVersion !== schemaVersion) changed();
    if (areaId) checkAccountBackup(result.data, areaId);
  }

  async function rollback(job) {
    ensureTarget(job);
    if (job.phase !== 'preparing') {
      const stage = ensureStage(job);
      const destination = join(job.directory, DATABASE);
      const current = stat(destination);
      const installed = identity(current) === job.incomingId;
      const accountBackup = job.backupFormatVersion === ACCOUNT_BACKUP_FORMAT_VERSION;
      if ((!accountBackup || installed) && SIDECARS.some(suffix => stat(destination + suffix))) changed();
      if (installed) {
        if (!await matches(destination, job.incoming) || identity(stat(destination)) !== job.incomingId) changed();
        if (job.original) {
          const original = join(stage, SAVED_DATABASE);
          if (!await matches(original, job.original) || identity(stat(destination)) !== job.incomingId) changed();
          fs.renameSync(original, destination);
        } else {
          fs.unlinkSync(destination);
        }
        syncDirectory(job.directory);
      } else if (!accountBackup && (job.original ? !await matches(destination, job.original) : !!current)) {
        changed();
      }
      for (const file of job.addedImages) {
        const path = join(job.directory, ...file.path.split('/'));
        const staged = imageEntry(stage, file.path);
        const ownedDirectories = accountBackup ? job.createdDirectories : undefined;
        const final = imageEntry(job.directory, file.path, ownedDirectories);
        if (staged && identity(final) === identity(staged) && await matches(path, file) &&
            identity(imageEntry(job.directory, file.path, ownedDirectories)) === identity(staged)) {
          fs.unlinkSync(path);
          syncDirectory(dirname(path));
        }
      }
      for (const { path, id } of [...job.createdDirectories].reverse()) {
        const directory = join(job.directory, ...path.split('/'));
        if (identity(stat(directory)) !== id || !stat(directory)?.isDirectory() || !sameDirectory(regularDirectory(directory), directory)) continue;
        try { fs.rmdirSync(directory); } catch (error) { if (error.code !== 'ENOTEMPTY' && error.code !== 'EEXIST') throw error; }
      }
      const setting = locations.read();
      if (!job.overwrite && isDeepStrictEqual(setting, job.next)) locations.commit(job.previous, setting);
    }
    // Once rolled back, a cleanup retry must never touch the restored live files.
    write({ ...job, phase: 'cleanup' });
    cleanup(job);
  }

  function tryCleanup(job) {
    try { cleanup(job); } catch (error) {
      console.warn('復元用の一時ファイルの削除を次回起動時に再試行します。', error.code);
    }
  }

  return {
    hasJob: () => !!read(),
    blocksLocationChange: () => {
      const job = read();
      return !!job && job.phase !== 'cleanup';
    },

    async restore(checked, target, previous, authorize) {
      if (read()) throw recoveryError();
      const source = await inspectStorageBackup(checked.directory, inspectDatabaseFile);
      if (!isDeepStrictEqual(source.manifest, checked.manifest)) {
        abort('BACKUP_CHANGED', 'バックアップが変更されました。選択し直してください。');
      }
      const { backupFormatVersion, schemaVersion, areaId, createdAt, files } = source.manifest;
      const accountBackup = backupFormatVersion === ACCOUNT_BACKUP_FORMAT_VERSION;
      if (accountBackup && (target.overwrite || target.databaseId !== null)) {
        abort('RESTORE_DESTINATION_NOT_EMPTY', '形式2のバックアップを復元するには、空のフォルダを選んでください。');
      }
      const next = target.overwrite || sameDirectory(previous?.directory, target.directory) ? previous : {
        directory: target.directory, ...(previous ? { previousDirectory: previous.directory } : {})
      };
      if (!next || !sameDirectory(next.directory, target.directory)) changed();
      const format = { backupFormatVersion, schemaVersion, ...(accountBackup ? { areaId } : {}) };
      const job = { ...target, ...format, id: randomUUID(), version: 1, previous, next, phase: 'preparing' };
      const stage = stageDirectory(job);
      ensureTarget(job);
      if (accountBackup) requireEmptyDestination(job.directory);
      if (stat(stage) || identity(getDestinationDatabase(job.directory)) !== job.databaseId) changed();
      authorize();
      try {
        write(job);
        fs.mkdirSync(stage, { mode: 0o700 });
        job.stageId = identity(stat(stage));
        write(job);
        for (const file of source.manifest.files.values()) {
          const to = join(stage, ...file.path.split('/'));
          fs.mkdirSync(dirname(to), { recursive: true });
          copyFile(getBackupFile(source.directory, file.path).filename, to);
        }
        const manifest = join(stage, 'manifest.json');
        fs.writeFileSync(manifest, JSON.stringify({ ...format, createdAt, files: [...files.values()] }), { flag: 'wx' });
        await inspectStorageBackup(stage, inspectDatabaseFile);
        job.incoming = files.get(DATABASE);
        job.incomingId = identity(stat(join(stage, DATABASE)));
        const destination = join(job.directory, DATABASE);
        if (identity(getDestinationDatabase(job.directory)) !== job.databaseId) changed();
        if (job.databaseId) {
          inspectDatabaseFile(job.directory);
          const db = new DatabaseSync(destination, { readOnly: true, allowExtension: false });
          try {
            db.exec('PRAGMA trusted_schema = OFF');
            verifySqliteSchema(db, LEGACY_SQLITE_SCHEMA_VERSION);
          } finally { db.close(); }
          const original = join(stage, SAVED_DATABASE);
          job.original = await describeFile(destination, DATABASE);
          copyFile(destination, original);
          if (!await matches(original, job.original)) changed();
        }
        job.addedImages = [];
        job.createdDirectories = [];
        for (const file of files.values()) {
          if (file.path === DATABASE) continue;
          if (accountBackup || !imageEntry(job.directory, file.path)) job.addedImages.push(file);
          else if (!await matches(join(job.directory, ...file.path.split('/')), file)) {
            abort('RESTORE_IMAGE_CONFLICT', '復元先に同名で内容の異なる画像があります。別のフォルダを選んでください。');
          }
        }
        for (const path of [...IMAGE_DIRECTORIES].reverse()) {
          const directory = join(stage, ...path.split('/'));
          if (stat(directory)) syncDirectory(directory);
        }
        syncDirectory(stage);
        syncDirectory(job.directory);
        ensureTarget(job);
        authorize();
        job.phase = 'applying';
        write(job);
        if (accountBackup) requireEmptyDestination(job.directory, basename(ensureStage(job)));
        for (const file of job.addedImages) {
          let path = job.directory;
          const segments = file.path.split('/');
          for (const [index, segment] of segments.slice(0, -1).entries()) {
            const parent = path;
            path = join(path, segment);
            const entry = stat(path);
            const relativePath = segments.slice(0, index + 1).join('/');
            if (!entry) {
              fs.mkdirSync(path);
              job.createdDirectories.push({ path: relativePath, id: identity(stat(path)) });
              write(job);
              syncDirectory(parent);
            } else if (accountBackup && !job.createdDirectories.some(dir => dir.path === relativePath && dir.id === identity(entry))) {
              changed();
            }
            if (!stat(path)?.isDirectory()) changed();
          }
          fs.linkSync(join(stage, ...segments), join(path, segments.at(-1)));
          syncDirectory(path);
        }
        if (job.original && !await matches(destination, job.original)) changed();
        ensureTarget(job);
        ensureStage(job);
        if (identity(getDestinationDatabase(job.directory)) !== job.databaseId) changed();
        authorize();
        const incoming = join(stage, DATABASE);
        if (job.databaseId) fs.renameSync(incoming, destination);
        else {
          fs.linkSync(incoming, destination);
          fs.unlinkSync(incoming);
        }
        syncDirectory(stage);
        syncDirectory(job.directory);
        await verifyInstalled(job);
        authorize();
        job.phase = 'ready';
        write(job);
        if (!job.overwrite) locations.commit(job.next, job.previous);
      } catch (error) {
        try {
          const saved = read();
          if (saved) await rollback(saved);
        } catch (cause) {
          throw recoveryError(cause);
        }
        throw error;
      }
    },

    async recoverAtStartup() {
      try {
        const job = read();
        if (!job) {
          removeTemporary();
          return false;
        }
        if (job.phase === 'cleanup') {
          tryCleanup(job);
          return false;
        }
        if (job.phase === 'ready' && isDeepStrictEqual(locations.read(), job.next)) {
          try {
            await verifyInstalled(job);
            return true;
          } catch { /* A failed installation must be rolled back before reading user data. */ }
        }
        await rollback(job);
        return false;
      } catch (error) {
        throw recoveryError(error);
      }
    },

    async confirmStartup(restored) {
      try {
        const job = read();
        if (job?.phase !== 'ready') changed();
        if (!restored) {
          await rollback(job);
          return;
        }
        await verifyInstalled(job);
        job.phase = 'cleanup';
        write(job);
        tryCleanup(job);
      } catch (error) {
        throw recoveryError(error);
      }
    }
  };
}

module.exports = { createRestoreJournal, planStorageRestore, sameDirectory };
