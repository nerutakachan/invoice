'use strict';

const { DatabaseSync } = require('node:sqlite');
const { closeSync, openSync, statSync } = require('node:fs');
const { dirname, resolve } = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { initializeSqliteSchema, verifySqliteSchema, sqliteStorageError } = require('./sqlite-schema');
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
const SUPPORTED_COMMON_VERSION = 1;
const ROOT_FIELDS = new Set(['schemaVersion', ...SETTINGS, ...COLLECTIONS.map(entry => entry.table)]);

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

function requireSupportedCommonVersion(version) {
  if (version !== SUPPORTED_COMMON_VERSION) {
    throw sqliteStorageError('SQLITE_UNSUPPORTED_COMMON_VERSION', `このSQLite保存処理は共通保存データの形式バージョン ${version} に対応していません。`);
  }
}

function checkCommonData(data, validateStorageData) {
  const result = validateStorageData(data);
  if (!result.valid) {
    const error = sqliteStorageError('SQLITE_INVALID_COMMON_DATA', '共通保存データの検証に失敗しました。');
    error.details = result.errors;
    throw error;
  }
  requireSupportedCommonVersion(data.schemaVersion);
}

function encodeData(data) {
  const collections = COLLECTIONS.map(({ table, relation }) => data[table].map((record, position) => {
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
    settings: SETTINGS.map(scope => [scope, encodeJson(data[scope], scope)])
  };
}

function readSnapshot(db, validateStorageData, images, onImage) {
  const metadata = db.prepare('SELECT common_version, extra_json FROM storage_metadata WHERE singleton = 1').get();
  if (metadata) requireSupportedCommonVersion(metadata.common_version);
  const settings = db.prepare('SELECT scope, payload_json FROM settings').all();
  const data = metadata ? {
    ...decodeObject(metadata.extra_json, '共通保存データの追加項目', [...ROOT_FIELDS]),
    schemaVersion: metadata.common_version
  } : {};

  for (const { table, relation, column } of COLLECTIONS) {
    const rows = db.prepare(`SELECT id, payload_json${relation ? `, ${column}` : ''} FROM ${table} ORDER BY position`).all();
    data[table] = rows.map(row => {
      const reserved = relation ? ['id', relation] : ['id'];
      const payload = decodeObject(row.payload_json, `${table}/${row.id}`, reserved);
      return relation ? { id: row.id, [relation]: row[column], ...payload } : { id: row.id, ...payload };
    });
  }

  if (!metadata) {
    if (settings.length || COLLECTIONS.some(({ table }) => data[table].length)) {
      throw sqliteStorageError('SQLITE_CORRUPT_STORAGE', '保存データのバージョン情報がありません。');
    }
    return null;
  }
  for (const { scope, payload_json } of settings) {
    if (!SETTINGS.includes(scope)) throw sqliteStorageError('SQLITE_CORRUPT_STORAGE', '不明な設定区分があります。');
    data[scope] = decodeObject(payload_json, scope);
  }
  const snapshot = images.hydrate(data, onImage);
  checkCommonData(snapshot, validateStorageData);
  return snapshot;
}

function writeSnapshot(db, snapshot) {
  // Replace the saved snapshot as a unit, dropping records deleted by the app.
  for (const { table } of [...COLLECTIONS].reverse()) db.exec(`DELETE FROM ${table}`);
  db.exec('DELETE FROM settings; DELETE FROM storage_metadata');
  for (const [index, { table, column }] of COLLECTIONS.entries()) {
    const sql = column ?
      `INSERT INTO ${table} (id, ${column}, position, payload_json) VALUES (?, ?, ?, ?)` :
      `INSERT INTO ${table} (id, position, payload_json) VALUES (?, ?, ?)`;
    const insert = db.prepare(sql);
    for (const values of snapshot.collections[index]) insert.run(...values);
  }
  const insertSetting = db.prepare('INSERT INTO settings (scope, payload_json) VALUES (?, ?)');
  for (const values of snapshot.settings) insertSetting.run(...values);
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

// Supply the shared validator from the caller so the SQLite layer has no browser globals.
function createSqliteStorage(directory, { validateStorageData } = {}) {
  if (typeof directory !== 'string' || !directory.trim()) throw new TypeError('管理用フォルダの指定が必要です。');
  if (typeof validateStorageData !== 'function') throw new TypeError('共通保存データの検証関数が必要です。');
  const filename = resolve(directory, 'invoice.sqlite');
  const images = createImageStore(dirname(filename));

  function initialize() {
    let created = false;
    try {
      closeSync(openSync(filename, 'wx'));
      created = true;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    if (created) withDatabase(filename, false, db => inTransaction(db, 'BEGIN IMMEDIATE', () => initializeSqliteSchema(db)));
    else withDatabase(filename, true, db => inTransaction(db, 'BEGIN', () => verifySqliteSchema(db)));
  }

  function load({ imageDirectory, onImage } = {}) {
    if (isMissing(filename)) return { status: 'missing', data: null };
    return withDatabase(filename, true, db => inTransaction(db, 'BEGIN', () => {
      verifySqliteSchema(db);
      const imageSource = imageDirectory ? createImageStore(imageDirectory) : images;
      const data = readSnapshot(db, validateStorageData, imageSource, onImage);
      return data === null ? { status: 'empty', data: null } : { status: 'ok', data };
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
      initialize();
    }
    withDatabase(filename, false, db => inTransaction(db, 'BEGIN IMMEDIATE', () => {
      verifySqliteSchema(db);
      // Validate the previous contents before doing anything that could replace them.
      const previous = readSnapshot(db, validateStorageData, images);
      if (expectedPrevious !== undefined && !isDeepStrictEqual(previous, expectedPrevious, { skipPrototype: true })) {
        throw sqliteStorageError('SQLITE_STALE_SNAPSHOT', '別の操作で保存データが変更されています。');
      }
      writeSnapshot(db, snapshot ?? prepareSnapshot());
    }));
  }

  return { initialize, load, save };
}

module.exports = { createSqliteStorage };
