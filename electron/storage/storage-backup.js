'use strict';

const fs = require('node:fs');
const { createHash, randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { dirname, isAbsolute, join, relative, resolve, sep } = require('node:path');
const { backup, DatabaseSync } = require('node:sqlite');
const { createSqliteStorage } = require('./sqlite-storage');
const { isStorageImagePath } = require('./image-storage');
const { verifySqliteSchema, sqliteStorageError } = require('./sqlite-schema');
const { validateStorageData } = require('../../js/storage/storage-validator');

const BACKUP_FORMAT_VERSION = 1;
const DATABASE_FILE = 'invoice.sqlite';
const MAX_MANIFEST_BYTES = 8 * 1024 * 1024;

function regularDirectory(path) {
  const absolute = resolve(path);
  const canonical = fs.realpathSync(absolute);
  if (relative(absolute, canonical) || !fs.lstatSync(absolute).isDirectory()) {
    throw sqliteStorageError('INVALID_BACKUP_DIRECTORY', 'リンク先は指定できません。通常のフォルダを選択してください。');
  }
  return canonical;
}

async function describeFile(filename, path) {
  const hash = createHash('sha256');
  let size = 0;
  for await (const bytes of fs.createReadStream(filename)) {
    size += bytes.length;
    hash.update(bytes);
  }
  return { path, size, sha256: hash.digest('hex') };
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

function getBackupFile(directory, path) {
  const segments = path.split('/');
  let current = directory;
  for (const [index, segment] of segments.entries()) {
    current = join(current, segment);
    const entry = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!entry) throw sqliteStorageError('BACKUP_FILE_MISSING', `バックアップのファイルが見つかりません：${path}`);
    if (index === segments.length - 1 ? !entry.isFile() : !entry.isDirectory()) {
      throw sqliteStorageError('INVALID_BACKUP_PATH', `リンクまたは不正なファイル・フォルダが含まれています：${path}`);
    }
    if (index === segments.length - 1) return { filename: current, size: entry.size };
  }
}

function readBackupManifest(directory) {
  let file;
  try {
    file = getBackupFile(directory, 'manifest.json');
  } catch (error) {
    if (error.code !== 'BACKUP_FILE_MISSING') throw error;
    throw sqliteStorageError('BACKUP_INCOMPLETE', 'manifest.json がありません。未完成のバックアップか、バックアップ用のフォルダではありません。');
  }
  if (file.size > MAX_MANIFEST_BYTES) {
    throw sqliteStorageError('INVALID_BACKUP_MANIFEST', 'manifest.json が大きすぎます。');
  }
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(file.filename, 'utf8')); } catch (cause) {
    throw sqliteStorageError('INVALID_BACKUP_MANIFEST', 'manifest.json を読み取れませんでした。', { cause });
  }
  if (!manifest || !Number.isSafeInteger(manifest.backupFormatVersion)) {
    throw sqliteStorageError('INVALID_BACKUP_MANIFEST', 'manifest.json の形式バージョンが不正です。');
  }
  if (manifest.backupFormatVersion !== BACKUP_FORMAT_VERSION) {
    throw sqliteStorageError('UNSUPPORTED_BACKUP_FORMAT', 'このバックアップの形式バージョンには対応していません。');
  }
  const createdAt = typeof manifest.createdAt === 'string' ? new Date(manifest.createdAt) : null;
  if (!createdAt || !Number.isFinite(createdAt.getTime()) || manifest.createdAt !== createdAt.toISOString() ||
      !Number.isSafeInteger(manifest.schemaVersion) || manifest.schemaVersion < 1 || !Array.isArray(manifest.files)) {
    throw sqliteStorageError('INVALID_BACKUP_MANIFEST', 'manifest.json の作成日時、データ形式またはファイル一覧が不正です。');
  }

  const files = new Map();
  for (const file of manifest.files) {
    if (!file || (file.path !== DATABASE_FILE && !isStorageImagePath(file.path))) {
      throw sqliteStorageError('INVALID_BACKUP_PATH', 'manifest.json に許可されていないファイルパスがあります。');
    }
    if (files.has(file.path)) throw sqliteStorageError('INVALID_BACKUP_MANIFEST', `ファイルパスが重複しています：${file.path}`);
    if (!Number.isSafeInteger(file.size) || file.size <= 0 || typeof file.sha256 !== 'string' ||
        file.sha256.length !== 64 || !/^[a-f0-9]{64}$/.test(file.sha256)) {
      throw sqliteStorageError('INVALID_BACKUP_MANIFEST', `ファイルサイズまたはSHA-256の記録が不正です：${file.path}`);
    }
    files.set(file.path, file);
  }
  if (!files.has(DATABASE_FILE)) throw sqliteStorageError('INVALID_BACKUP_MANIFEST', 'manifest.json に invoice.sqlite の記録がありません。');
  return { createdAt: manifest.createdAt, schemaVersion: manifest.schemaVersion, files };
}

async function inspectStorageBackup(selectedDirectory, inspectDatabaseFile) {
  const directory = regularDirectory(selectedDirectory);
  const manifest = readBackupManifest(directory);
  for (const [path, entry] of manifest.files) {
    const { filename, size } = getBackupFile(directory, path);
    if (size !== entry.size) throw sqliteStorageError('BACKUP_SIZE_MISMATCH', `ファイルサイズが一致しません：${path}`);
    const actual = await describeFile(filename, path);
    if (actual.size !== entry.size || actual.sha256 !== entry.sha256) {
      throw sqliteStorageError('BACKUP_HASH_MISMATCH', `ファイルのSHA-256が一致しません：${path}`);
    }
  }

  if (!inspectDatabaseFile(directory)) throw sqliteStorageError('BACKUP_FILE_MISSING', 'invoice.sqlite が見つかりません。');
  const referencedImages = new Set();
  let result;
  try {
    checkBackupDatabase(directory);
    result = createSqliteStorage(directory, { validateStorageData }).load({ onImage: path => referencedImages.add(path) });
  } catch (error) {
    if (error.code === 'ERR_SQLITE_ERROR') {
      throw sqliteStorageError('BACKUP_DATABASE_UNREADABLE', 'バックアップのSQLite DBを読み取れません。破損やアクセス権を確認してください。', { cause: error });
    }
    throw error;
  }
  if (result.status !== 'ok') throw sqliteStorageError('NO_BACKUP_DATA', 'このバックアップには保存済みデータがありません。');
  if (result.data.schemaVersion !== manifest.schemaVersion) {
    throw sqliteStorageError('BACKUP_SCHEMA_MISMATCH', 'manifest.json とDBのデータ形式バージョンが一致しません。');
  }
  for (const path of referencedImages) {
    if (!manifest.files.has(path)) throw sqliteStorageError('BACKUP_IMAGES_MISMATCH', `参照画像がファイル一覧にありません：${path}`);
  }
  for (const path of manifest.files.keys()) {
    if (path !== DATABASE_FILE && !referencedImages.has(path)) {
      throw sqliteStorageError('BACKUP_IMAGES_MISMATCH', `DBが参照していない画像がファイル一覧にあります：${path}`);
    }
  }

  return { directory, manifest, ownerCount: result.data.owners.length, areaCount: result.data.areas.length, summary: {
    createdAt: manifest.createdAt,
    invoiceCount: result.data.invoices.length,
    customerCount: result.data.customers.length,
    issuerCount: result.data.issuers.length
  } };
}

function isInside(root, directory) {
  const rel = relative(root, directory);
  return !rel || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`));
}

function planStorageRestore(parentDirectory, protectedDirectories) {
  const parent = regularDirectory(parentDirectory);
  for (const directory of protectedDirectories.filter(Boolean)) {
    const canonical = fs.existsSync(directory) ? fs.realpathSync(directory) : resolve(directory);
    if (isInside(canonical, parent)) {
      throw sqliteStorageError('INVALID_RESTORE_DESTINATION', '現在の管理用フォルダやバックアップ元の外を復元先に指定してください。');
    }
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return { parent, directory: join(parent, `invoice-restored-${stamp}-${randomUUID()}`) };
}

async function restoreStorageBackup(checked, target, inspectDatabaseFile, commit) {
  const source = await inspectStorageBackup(checked.directory, inspectDatabaseFile);
  if (!isDeepStrictEqual(source.manifest, checked.manifest)) {
    throw sqliteStorageError('BACKUP_CHANGED', 'バックアップが変更されました。選択し直してください。');
  }
  regularDirectory(target.parent);
  fs.mkdirSync(target.directory); // Exclusive: never copy into an existing directory.
  let completed = false;
  try {
    for (const path of source.manifest.files.keys()) {
      const filename = join(target.directory, ...path.split('/'));
      fs.mkdirSync(dirname(filename), { recursive: true });
      fs.copyFileSync(getBackupFile(source.directory, path).filename, filename, fs.constants.COPYFILE_EXCL);
    }
    const manifestPath = join(target.directory, 'manifest.json');
    const { createdAt, schemaVersion, files } = source.manifest;
    fs.writeFileSync(manifestPath, JSON.stringify({ backupFormatVersion: BACKUP_FORMAT_VERSION, createdAt, schemaVersion, files: [...files.values()] }), { flag: 'wx' });
    await inspectStorageBackup(target.directory, inspectDatabaseFile);
    fs.unlinkSync(manifestPath); // The destination is a management folder, not a backup.
    commit(target.directory);
    completed = true;
  } finally {
    if (!completed) {
      try { fs.rmSync(target.directory, { recursive: true, force: true }); } catch { /* Never remove anything outside this newly created folder. */ }
    }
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
    files.unshift(await describeFile(join(directory, DATABASE_FILE), DATABASE_FILE));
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

module.exports = { createStorageBackup, inspectStorageBackup, planStorageRestore, restoreStorageBackup };
