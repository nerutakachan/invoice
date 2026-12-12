'use strict';

const { readLegacyMigrationSource } = require('../electron/storage/account-migration');
const { diagnoseLegacyAccounts } = require('../js/storage/legacy-account-diagnostic');

if (process.argv.length !== 3 || !process.argv[2].trim()) {
  console.error('使い方: node scripts/diagnose-legacy-accounts.js "<管理用フォルダ>"');
  process.exitCode = 1;
} else {
  readLegacyMigrationSource(process.argv[2]).then(({ data, sourceSha256 }) => {
    const report = diagnoseLegacyAccounts(data);
    console.log(JSON.stringify({
      ...report,
      assignmentTemplate: {
        sourceSha256,
        customerAssignments: report.customers.map(({ customerId }) => ({ customerId, areaId: null })),
        businessSettingsAreaId: null
      }
    }, null, 2));
    if (!report.valid) process.exitCode = 1;
  }).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
