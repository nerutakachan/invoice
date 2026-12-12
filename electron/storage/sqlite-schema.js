'use strict';

const LEGACY_SQLITE_SCHEMA_VERSION = 1;
const ACCOUNT_SQLITE_SCHEMA_VERSION = 2;
const SQLITE_APPLICATION_ID = 0x494e5643; // INVC

function createSchema(version) {
  const accountScoped = version === ACCOUNT_SQLITE_SCHEMA_VERSION;
  return `
  CREATE TABLE storage_metadata (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    common_version INTEGER NOT NULL,
    extra_json TEXT NOT NULL
  ) STRICT;
  CREATE TABLE owners (
    id TEXT PRIMARY KEY,
    position INTEGER NOT NULL UNIQUE CHECK (position >= 0),
    payload_json TEXT NOT NULL
  ) STRICT;
  CREATE TABLE areas (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES owners(id),
    position INTEGER NOT NULL UNIQUE CHECK (position >= 0),
    payload_json TEXT NOT NULL
  ) STRICT;
  CREATE TABLE customers (
    id TEXT PRIMARY KEY,
    ${accountScoped ? 'area_id TEXT NOT NULL REFERENCES areas(id)' : 'owner_id TEXT NOT NULL REFERENCES owners(id)'},
    position INTEGER NOT NULL UNIQUE CHECK (position >= 0),
    payload_json TEXT NOT NULL
  ) STRICT;
  CREATE TABLE issuers (
    id TEXT PRIMARY KEY,
    area_id TEXT NOT NULL REFERENCES areas(id),
    position INTEGER NOT NULL UNIQUE CHECK (position >= 0),
    payload_json TEXT NOT NULL
  ) STRICT;
  CREATE TABLE invoices (
    id TEXT PRIMARY KEY,
    area_id TEXT NOT NULL REFERENCES areas(id),
    position INTEGER NOT NULL UNIQUE CHECK (position >= 0),
    payload_json TEXT NOT NULL
  ) STRICT;
  CREATE TABLE settings (
    scope TEXT PRIMARY KEY CHECK (${accountScoped ? "scope = 'userEnvironmentSettings'" : "scope IN ('businessSettings', 'userEnvironmentSettings')"}),
    payload_json TEXT NOT NULL
  ) STRICT;
  ${accountScoped ? `CREATE TABLE account_business_settings (
    area_id TEXT PRIMARY KEY NOT NULL REFERENCES areas(id),
    payload_json TEXT NOT NULL
  ) STRICT;` : ''}
`;
}

function sqliteStorageError(code, message, options) {
  const error = new Error(message, options);
  error.code = code;
  return error;
}

function requireSupportedSqliteVersion(version, expectedVersion = version) {
  if (![LEGACY_SQLITE_SCHEMA_VERSION, ACCOUNT_SQLITE_SCHEMA_VERSION].includes(version) || version !== expectedVersion) {
    throw sqliteStorageError('SQLITE_UNSUPPORTED_SCHEMA', `SQLiteのテーブル形式バージョン ${version} には対応していません。`);
  }
}

function initializeSqliteSchema(db, version = LEGACY_SQLITE_SCHEMA_VERSION) {
  requireSupportedSqliteVersion(version);
  db.exec(`
    ${createSchema(version)}
    PRAGMA application_id = ${SQLITE_APPLICATION_ID};
    PRAGMA user_version = ${version};
  `);
}

function verifySqliteSchema(db, expectedVersion) {
  const appId = db.prepare('PRAGMA application_id').get().application_id;
  if (appId !== SQLITE_APPLICATION_ID) {
    throw sqliteStorageError('SQLITE_UNRECOGNIZED_DATABASE', '請求書アプリのデータベースとして識別できません。');
  }
  const version = db.prepare('PRAGMA user_version').get().user_version;
  requireSupportedSqliteVersion(version, expectedVersion);
  const integrity = db.prepare('PRAGMA quick_check').all();
  if (integrity.length !== 1 || integrity[0].quick_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').get()) {
    throw sqliteStorageError('SQLITE_CORRUPT_STORAGE', 'データベースの整合性を確認できません。');
  }
  return version;
}

module.exports = {
  initializeSqliteSchema, verifySqliteSchema, sqliteStorageError, requireSupportedSqliteVersion,
  LEGACY_SQLITE_SCHEMA_VERSION, ACCOUNT_SQLITE_SCHEMA_VERSION
};
