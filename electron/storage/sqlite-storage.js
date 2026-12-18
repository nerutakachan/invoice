'use strict';

const { DatabaseSync } = require('node:sqlite');
const { closeSync, lstatSync, openSync, readSync, statSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const {
  initializeSqliteSchema, verifySqliteSchema, sqliteStorageError,
  requireSupportedSqliteVersion, LEGACY_SQLITE_SCHEMA_VERSION, ACCOUNT_SQLITE_SCHEMA_VERSION
} = require('./sqlite-schema');
const { createImageStore } = require('./image-storage');

// SQL identifiers come only from this fixed list, never from the data.
const COLLECTIONS = [
  { table: 'owners' },
  { table: 'areas', relation: 'ownerId', column: 'owner_id' },
  { table: 'customers', relation: 'ownerId', column: 'owner_id' },
  { table: 'issuers', relation: 'areaId', column: 'area_id' },
  { table: 'invoices', relation: 'areaId', column: 'area_id' }
];
const SETTINGS = ['businessSettings', 'userEnvironmentSettings'];
const ROOT_FIELDS = new Set(['schemaVersion', ...SETTINGS, 'businessSettingsByArea', ...COLLECTIONS.map(entry => entry.table)]);

function collectionsFor(version) {
  return version === ACCOUNT_SQLITE_SCHEMA_VERSION
    ? COLLECTIONS.map(entry => entry.table === 'customers' ? { ...entry, relation: 'areaId', column: 'area_id' } : entry)
    : COLLECTIONS;
}

function settingsFor(version) {
  return version === ACCOUNT_SQLITE_SCHEMA_VERSION ? ['userEnvironmentSettings'] : SETTINGS;
}

function withDatabase(filename, readOnly, run) {
  const db = new DatabaseSync(filename, { readOnly, enableForeignKeyConstraints: true, allowExtension: false });
  try {
    db.exec('PRAGMA trusted_schema = OFF');
    return run(db);
  } finally {
    db.close();
  }
}

function inTransaction(db, begin, run) {
  db.exec(begin);
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

function encodeJson(value, label) {
  const json = JSON.stringify(value, (_, entry) => Object.is(entry, -0) ? JSON.rawJSON('-0') : entry);
  // The common format can carry values (such as sparse arrays) that JSON would change.
  // Reject them before touching the database rather than silently altering the data.
  if (json === undefined || !isDeepStrictEqual(value, JSON.parse(json), { skipPrototype: true })) {
    throw sqliteStorageError('SQLITE_LOSSY_VALUE', `${label} を情報の欠落なく保存できません。`);
  }
  return json;
}

function decodeObject(json, label, reserved = []) {
  let value;
  try {
    value = JSON.parse(json);
  } catch (cause) {
    throw sqliteStorageError('SQLITE_CORRUPT_STORAGE', `${label} の保存データを読み取れません。`, { cause });
  }
  if (!value || typeof value !== 'object' || Array.isArray(value) || reserved.some(key => Object.hasOwn(value, key))) {
    throw sqliteStorageError('SQLITE_CORRUPT_STORAGE', `${label} の保存データの構造が不正です。`);
  }
  return value;
}

function requireMatchingVersion(commonVersion, sqliteVersion) {
  if (commonVersion !== sqliteVersion) {
    throw sqliteStorageError('SQLITE_UNSUPPORTED_COMMON_VERSION',
      `保存データの形式バージョン ${commonVersion} とSQLiteの形式 ${sqliteVersion} が一致しません。`);
  }
}

function checkCommonData(data, validateStorageData) {
  const result = validateStorageData(data);
  if (!result.valid) {
    const error = sqliteStorageError('SQLITE_INVALID_COMMON_DATA', '共通保存データの検証に失敗しました。');
    error.details = result.errors;
    throw error;
  }
}

function encodeData(data) {
  const collections = collectionsFor(data.schemaVersion).map(({ table, relation }) => data[table].map((record, position) => {
    const { id, ...payload } = record;
    if (!relation) return [id, position, encodeJson(payload, `${table}[${position}]`)];
    const relationId = payload[relation];
    delete payload[relation];
    return [id, relationId, position, encodeJson(payload, `${table}[${position}]`)];
  }));
  const extra = Object.fromEntries(Object.entries(data).filter(([key]) => !ROOT_FIELDS.has(key)));
  return {
    version: data.schemaVersion,
    extra: encodeJson(extra, '共通保存データの追加項目'),
    collections,
    settings: settingsFor(data.schemaVersion).map(scope => [scope, encodeJson(data[scope], scope)]),
    accountSettings: data.schemaVersion === ACCOUNT_SQLITE_SCHEMA_VERSION
      ? Object.entries(data.businessSettingsByArea).map(([areaId, settings]) => [areaId, encodeJson(settings, `businessSettingsByArea.${areaId}`)])
      : []
  };
}

function readSnapshot(db, version, validateStorageData, images, onImage, selectData, onRawSnapshot) {
  const metadata = db.prepare('SELECT common_version, extra_json FROM storage_metadata WHERE singleton = 1').get();
  if (metadata) requireMatchingVersion(metadata.common_version, version);
  const settings = db.prepare('SELECT scope, payload_json FROM settings').all();
  const accountSettings = version === ACCOUNT_SQLITE_SCHEMA_VERSION
    ? db.prepare('SELECT area_id, payload_json FROM account_business_settings').all()
    : [];
  const collections = collectionsFor(version);
  const data = metadata ? {
    ...decodeObject(metadata.extra_json, '共通保存データの追加項目', [...ROOT_FIELDS]),
    schemaVersion: metadata.common_version
  } : {};

  for (const { table, relation, column } of collections) {
    const rows = db.prepare(`SELECT id, payload_json${relation ? `, ${column}` : ''} FROM ${table} ORDER BY position`).all();
    data[table] = rows.map(row => {
      const reserved = relation ? ['id', relation] : ['id'];
      const payload = decodeObject(row.payload_json, `${table}/${row.id}`, reserved);
      return relation ? { id: row.id, [relation]: row[column], ...payload } : { id: row.id, ...payload };
    });
  }

  if (!metadata) {
    if (settings.length || accountSettings.length || collections.some(({ table }) => data[table].length)) {
      throw sqliteStorageError('SQLITE_CORRUPT_STORAGE', '保存データのバージョン情報がありません。');
    }
    return null;
  }
  for (const { scope, payload_json } of settings) {
    if (!settingsFor(version).includes(scope)) throw sqliteStorageError('SQLITE_CORRUPT_STORAGE', '不明な設定区分があります。');
    data[scope] = decodeObject(payload_json, scope);
  }
  if (version === ACCOUNT_SQLITE_SCHEMA_VERSION) {
    data.businessSettingsByArea = Object.fromEntries(accountSettings.map(({ area_id, payload_json }) =>
      [area_id, decodeObject(payload_json, `businessSettingsByArea.${area_id}`)]));
  }
  const selected = selectData ? selectData(data) : data;
  const snapshot = images.hydrate(selected, onImage);
  checkCommonData(snapshot, validateStorageData);
  onRawSnapshot?.(selected);
  return snapshot;
}

function writeSnapshot(db, snapshot) {
  // Replace the saved snapshot as a unit, dropping records deleted by the app.
  const collections = collectionsFor(snapshot.version);
  if (snapshot.version === ACCOUNT_SQLITE_SCHEMA_VERSION) db.exec('DELETE FROM account_business_settings');
  for (const { table } of [...collections].reverse()) db.exec(`DELETE FROM ${table}`);
  db.exec('DELETE FROM settings; DELETE FROM storage_metadata');
  for (const [index, { table, column }] of collections.entries()) {
    const sql = column ?
      `INSERT INTO ${table} (id, ${column}, position, payload_json) VALUES (?, ?, ?, ?)` :
      `INSERT INTO ${table} (id, position, payload_json) VALUES (?, ?, ?)`;
    const insert = db.prepare(sql);
    for (const values of snapshot.collections[index]) insert.run(...values);
  }
  const insertSetting = db.prepare('INSERT INTO settings (scope, payload_json) VALUES (?, ?)');
  for (const values of snapshot.settings) insertSetting.run(...values);
  if (snapshot.accountSettings.length) {
    const insert = db.prepare('INSERT INTO account_business_settings (area_id, payload_json) VALUES (?, ?)');
    for (const values of snapshot.accountSettings) insert.run(...values);
  }
  db.prepare('INSERT INTO storage_metadata (singleton, common_version, extra_json) VALUES (1, ?, ?)')
    .run(snapshot.version, snapshot.extra);
}

function isMissing(filename) {
  try {
    statSync(filename);
    return false;
  } catch (error) {
    if (error.code === 'ENOENT') return true;
    throw error;
  }
}

function inspectDatabaseFile(directory) {
  const filename = join(directory, 'invoice.sqlite');
  const entry = lstatSync(filename, { throwIfNoEntry: false });
  if (!entry) return false;
  if (!entry.isFile() || entry.nlink !== 1) {
    throw sqliteStorageError('INVALID_DATABASE_FILE', 'invoice.sqlite が通常のファイルではありません。');
  }

  // SQLite may create shared-memory files even with a read-only WAL connection.
  const header = Buffer.alloc(20);
  const fd = openSync(filename, 'r');
  let bytes;
  try { bytes = readSync(fd, header, 0, header.length, 0); } finally { closeSync(fd); }
  if (bytes === header.length && header.subarray(0, 16).toString() === 'SQLite format 3\0' && (header[18] === 2 || header[19] === 2)) {
    throw sqliteStorageError('UNSUPPORTED_DATABASE', 'WAL形式の invoice.sqlite はこの画面では読み取り専用で確認できません。');
  }
  if (['-journal', '-wal', '-shm'].some(suffix => lstatSync(filename + suffix, { throwIfNoEntry: false }))) {
    throw sqliteStorageError('DATABASE_IN_USE', 'invoice.sqlite に付随ファイルがあります。使用中のアプリを閉じてから確認してください。');
  }
  return true;
}

// Supply the shared validator from the caller so the SQLite layer has no browser globals.
function createSqliteStorage(directory, { validateStorageData } = {}) {
  if (typeof directory !== 'string' || !directory.trim()) throw new TypeError('管理用フォルダの指定が必要です。');
  if (typeof validateStorageData !== 'function') throw new TypeError('共通保存データの検証関数が必要です。');
  const filename = resolve(directory, 'invoice.sqlite');
  const images = createImageStore(dirname(filename));

  function initialize(version) {
    const newVersion = version ?? LEGACY_SQLITE_SCHEMA_VERSION;
    requireSupportedSqliteVersion(newVersion);
    let created = false;
    try {
      closeSync(openSync(filename, 'wx'));
      created = true;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    if (created) withDatabase(filename, false, db => inTransaction(db, 'BEGIN IMMEDIATE', () => initializeSqliteSchema(db, newVersion)));
    else withDatabase(filename, true, db => inTransaction(db, 'BEGIN', () => verifySqliteSchema(db, version)));
  }

  function load({ imageDirectory, onImage, selectData, onRawSnapshot } = {}) {
    if (isMissing(filename)) return { status: 'missing', data: null };
    return withDatabase(filename, true, db => inTransaction(db, 'BEGIN', () => {
      const version = verifySqliteSchema(db);
      const imageSource = imageDirectory ? createImageStore(imageDirectory) : images;
      const data = readSnapshot(db, version, validateStorageData, imageSource, onImage, selectData, onRawSnapshot);
      return data === null ? { status: 'empty', data: null, schemaVersion: version } : { status: 'ok', data };
    }));
  }

  function save(data, expectedPrevious = undefined) {
    checkCommonData(data, validateStorageData);
    function prepareSnapshot() {
      const prepared = images.prepare(data);
      const snapshot = encodeData(prepared.snapshot);
      prepared.publish();
      return snapshot;
    }
    let snapshot;
    if (isMissing(filename)) {
      if (expectedPrevious !== undefined && expectedPrevious !== null) {
        throw sqliteStorageError('SQLITE_STALE_SNAPSHOT', '別の操作で保存データが変更されています。');
      }
      snapshot = prepareSnapshot();
      initialize(data.schemaVersion);
    }
    withDatabase(filename, false, db => inTransaction(db, 'BEGIN IMMEDIATE', () => {
      const version = verifySqliteSchema(db);
      requireMatchingVersion(data.schemaVersion, version);
      // Validate the previous contents before doing anything that could replace them.
      const previous = readSnapshot(db, version, validateStorageData, images);
      if (expectedPrevious !== undefined && !isDeepStrictEqual(previous, expectedPrevious, { skipPrototype: true })) {
        throw sqliteStorageError('SQLITE_STALE_SNAPSHOT', '別の操作で保存データが変更されています。');
      }
      writeSnapshot(db, snapshot ?? prepareSnapshot());
    }));
  }

  return { initialize, load, save };
}

module.exports = { createSqliteStorage, inspectDatabaseFile };
