'use strict';

const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { dirname, isAbsolute, join, relative, resolve, sep } = require('node:path');
const { backup, DatabaseSync } = require('node:sqlite');
const { createSqliteStorage } = require('./sqlite-storage');
const { verifySqliteSchema, sqliteStorageError } = require('./sqlite-schema');
const { validateStorageData } = require('../../js/storage/storage-validator');

const BACKUP_FORMAT_VERSION = 1;
const DATABASE_FILE = 'invoice.sqlite';

function regularDirectory(path) {
  const absolute = resolve(path);
  const canonical = fs.realpathSync(absolute);
  if (relative(absolute, canonical) || !fs.lstatSync(absolute).isDirectory()) {
    throw sqliteStorageError('INVALID_BACKUP_DIRECTORY', 'リンク先は指定できません。通常のフォルダを選択してください。');
  }
  return canonical;
}

async function describeDatabase(directory) {
  const filename = join(directory, DATABASE_FILE);
  const hash = createHash('sha256');
  let size = 0;
  for await (const bytes of fs.createReadStream(filename)) {
    size += bytes.length;
    hash.update(bytes);
  }
  return { path: DATABASE_FILE, size, sha256: hash.digest('hex') };
}

function checkBackupDatabase(directory) {
  const db = new DatabaseSync(join(directory, DATABASE_FILE), { readOnly: true });
  try {
    db.exec('PRAGMA trusted_schema = OFF');
    const result = db.prepare('PRAGMA integrity_check').all();
    if (result.length !== 1 || result[0].integrity_check !== 'ok') {
      throw sqliteStorageError('SQLITE_CORRUPT_STORAGE', 'バックアップDBの整合性を確認できません。');
    }
  } finally {
    db.close();
  }
}

async function createStorageBackup(sourceDirectory, destinationDirectory) {
  const source = regularDirectory(sourceDirectory);
  const destination = regularDirectory(destinationDirectory);
  const fromSource = relative(source, destination);
  if (!fromSource || (!isAbsolute(fromSource) && fromSource !== '..' && !fromSource.startsWith(`..${sep}`))) {
    throw sqliteStorageError('BACKUP_INSIDE_STORAGE', '管理用フォルダの外にバックアップ先を指定してください。');
  }

  const sourceFile = join(source, DATABASE_FILE);
  const entry = fs.lstatSync(sourceFile, { throwIfNoEntry: false });
  if (!entry) throw sqliteStorageError('NO_BACKUP_DATA', 'バックアップできる保存済みデータがありません。');
  if (!entry.isFile() || entry.nlink !== 1) {
    throw sqliteStorageError('INVALID_BACKUP_SOURCE', '元のDBが通常のファイルではありません。');
  }

  const createdAt = new Date().toISOString();
  const stamp = createdAt.replace(/[:.]/g, '-');
  let directory;
  let completed = false;
  try {
    const db = new DatabaseSync(sourceFile, { readOnly: true, allowExtension: false });
    try {
      db.exec('PRAGMA trusted_schema = OFF');
      verifySqliteSchema(db);
      directory = fs.mkdtempSync(join(destination, `invoice-backup-${stamp}-`));
      await backup(db, join(directory, DATABASE_FILE));
    } finally {
      db.close();
    }

    const files = [];
    const copy = createSqliteStorage(directory, { validateStorageData });
    const result = copy.load({ imageDirectory: source, onImage(path, bytes) {
      // The image store has already checked the relative path, size and checksum.
      const filename = join(directory, ...path.split('/'));
      try {
        fs.mkdirSync(dirname(filename), { recursive: true });
        fs.writeFileSync(filename, bytes, { flag: 'wx' });
      } catch (cause) {
        throw sqliteStorageError('BACKUP_IMAGE_WRITE_FAILED', 'バックアップ先に画像を書き込めませんでした。', { cause });
      }
      files.push({ path, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
    } });
    if (result.status !== 'ok') throw sqliteStorageError('NO_BACKUP_DATA', 'バックアップできる保存済みデータがありません。');
    checkBackupDatabase(directory);
    copy.load(); // Verify the completed copy against its own images, not the source directory.

    files.sort((a, b) => a.path.localeCompare(b.path));
    files.unshift(await describeDatabase(directory));
    const manifest = { backupFormatVersion: BACKUP_FORMAT_VERSION, createdAt, schemaVersion: result.data.schemaVersion, files };
    const temporary = join(directory, 'manifest.json.tmp');
    fs.writeFileSync(temporary, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
    // A backup is complete only once its manifest has been published.
    fs.renameSync(temporary, join(directory, 'manifest.json'));
    completed = true;
    return { directory, fileCount: files.length };
  } catch (error) {
    if (error.cause?.code === 'BACKUP_IMAGE_WRITE_FAILED') throw error.cause;
    throw error;
  } finally {
    if (directory && !completed) {
      try { fs.rmSync(directory, { recursive: true, force: true }); } catch { /* No completed manifest was published. */ }
    }
  }
}

module.exports = { createStorageBackup };
