'use strict';

const { readFileSync } = require('node:fs');
const { createAccountMigrationCandidate } = require('../electron/storage/account-migration');

async function main(args) {
  if (args.length !== 2 || args.some(arg => !arg.trim())) {
    throw new Error('使い方: node scripts/create-account-migration-candidate.js "<元の管理用フォルダ>" "<所属先を確定したJSON>"');
  }
  const [source, assignments] = args;
  const plan = JSON.parse(readFileSync(assignments, 'utf8').replace(/^\uFEFF/, ''));
  const result = await createAccountMigrationCandidate(source, plan);
  console.log(JSON.stringify(result, null, 2));
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
