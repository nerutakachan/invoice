'use strict';

const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { createSqliteStorage } = require('./sqlite-storage');
const { regularDirectory, isInside, describeFile } = require('./storage-backup');
const { inspectDatabaseFile } = require('./storage-location');
const { sqliteStorageError } = require('./sqlite-schema');
const { validateStorageData } = require('../../js/storage/storage-validator');

const databaseFile = 'invoice.sqlite';

async function fingerprint(directory) {
  if (!inspectDatabaseFile(directory)) throw new Error('invoice.sqlite が見つかりません。');
  return (await describeFile(join(directory, databaseFile), databaseFile)).sha256;
}

function requireUnchanged(actual, expected) {
  if (actual !== expected) {
    throw sqliteStorageError('MIGRATION_SOURCE_CHANGED', '元のDBが診断時から変わりました。再診断して所属を確認してください。');
  }
}

async function readLegacyMigrationSource(sourceDirectory) {
  const source = regularDirectory(sourceDirectory);
  const sourceSha256 = await fingerprint(source);
  const { status, data } = createSqliteStorage(source, { validateStorageData }).load();
  if (status !== 'ok' || data.schemaVersion !== 1) {
    throw sqliteStorageError('MIGRATION_SOURCE_NOT_LEGACY', '旧形式の保存済みDBを指定してください。');
  }
  requireUnchanged(await fingerprint(source), sourceSha256);
  return { source, sourceSha256, data };
}

function buildCandidate(data, plan) {
  const fail = message => { throw sqliteStorageError('INVALID_MIGRATION_ASSIGNMENTS', message); };
  if (!plan || !Array.isArray(plan.customerAssignments)) fail('顧客の所属先一覧を指定してください。');
  const areaIds = new Set(data.areas.map(area => area.id));
  const customerIds = new Set(data.customers.map(customer => customer.id));
  const assignments = new Map();
  for (const entry of plan.customerAssignments) {
    const { customerId, areaId } = entry ?? {};
    if (!customerIds.has(customerId) || !areaIds.has(areaId)) fail('顧客IDまたは所属先IDが存在しません。');
    if (assignments.has(customerId)) fail(`顧客の所属先が重複しています：${customerId}`);
    assignments.set(customerId, areaId);
  }
  if (assignments.size !== customerIds.size) {
    const missing = [...customerIds].filter(id => !assignments.has(id));
    fail(`所属先が未確定の顧客があります：${missing.join(', ')}`);
  }

  const { businessSettings, ...legacy } = data;
  const settingsAreaId = plan.businessSettingsAreaId;
  const businessSettingsByArea = {};
  if (Object.keys(businessSettings).length) {
    if (!areaIds.has(settingsAreaId)) fail('共通の業務設定を引き継ぐアカウントを指定してください。');
    businessSettingsByArea[settingsAreaId] = businessSettings;
  } else if (settingsAreaId != null) {
    fail('引き継ぐ共通の業務設定がありません。');
  }
  return {
    ...legacy,
    schemaVersion: 2,
    customers: data.customers.map(({ ownerId, ...customer }) => ({ ...customer, areaId: assignments.get(customer.id) })),
    businessSettingsByArea
  };
}

async function createAccountMigrationCandidate(sourceDirectory, plan, { temporaryRoot = tmpdir() } = {}) {
  const { source, sourceSha256, data } = await readLegacyMigrationSource(sourceDirectory);
  requireUnchanged(sourceSha256, plan?.sourceSha256);
  const candidate = buildCandidate(data, plan);
  const parent = fs.realpathSync(temporaryRoot);
  if (isInside(source, parent)) {
    throw sqliteStorageError('INVALID_MIGRATION_DESTINATION', '元DBの外に一時領域を指定してください。');
  }
  const workspace = fs.mkdtempSync(join(parent, 'invoice-account-migration-'));
  const staging = join(workspace, 'working');
  const directory = join(workspace, 'candidate');
  try {
    fs.mkdirSync(staging);
    const storage = createSqliteStorage(staging, { validateStorageData });
    storage.save(candidate, null);
    const saved = storage.load();
    if (saved.status !== 'ok' || !isDeepStrictEqual(saved.data, candidate)) {
      throw sqliteStorageError('MIGRATION_VERIFICATION_FAILED', '候補DBと参照画像の読み戻し結果が一致しません。');
    }
    requireUnchanged(await fingerprint(source), sourceSha256);
    fs.renameSync(staging, directory);
    return { directory, sourceSha256, customerCount: candidate.customers.length };
  } catch (error) {
    try {
      if (regularDirectory(workspace) === workspace) fs.rmSync(workspace, { recursive: true, force: true });
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], `移行候補の作成と一時領域の後片付けに失敗しました：${workspace}`);
    }
    throw error;
  }
}

module.exports = { readLegacyMigrationSource, createAccountMigrationCandidate };
