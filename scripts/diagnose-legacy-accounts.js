'use strict';

const { resolve } = require('node:path');
const { inspectDatabaseFile } = require('../electron/storage/storage-location');
const { createSqliteStorage } = require('../electron/storage/sqlite-storage');
const { validateStorageData } = require('../js/storage/storage-validator');
const { diagnoseLegacyAccounts } = require('../js/storage/legacy-account-diagnostic');

if (process.argv.length !== 3 || !process.argv[2].trim()) {
  console.error('使い方: node scripts/diagnose-legacy-accounts.js "<管理用フォルダ>"');
  process.exitCode = 1;
} else {
  try {
    const directory = resolve(process.argv[2]);
    if (!inspectDatabaseFile(directory)) throw new Error('invoice.sqlite が見つかりません。');
    const snapshot = createSqliteStorage(directory, { validateStorageData }).load();
    if (snapshot.status !== 'ok') throw new Error('診断対象の保存済みデータがありません。');
    const report = diagnoseLegacyAccounts(snapshot.data);
    console.log(JSON.stringify(report, null, 2));
    if (!report.valid) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
