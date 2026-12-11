'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createContext, runInContext } = require('node:vm');
const { test } = require('node:test');
const { createSqliteStorage } = require('../electron/storage/sqlite-storage');
const { createStorageBackup, inspectStorageBackup } = require('../electron/storage/storage-backup');
const { createRestoreJournal, planStorageRestore } = require('../electron/storage/storage-restore');
const { createRestoreLocationSettings, inspectDatabaseFile } = require('../electron/storage/storage-location');
const { registerStorageIpc } = require('../electron/storage/storage-ipc');
const { validateStorageData } = require('../js/storage/storage-validator');

const project = join(__dirname, '..');
const time = '2026-01-01T00:00:00.000Z';
const id = (prefix, n) => prefix + '_' + n.toString(16).padStart(32, '0');
const logo = { dataUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' };
const storage = directory => createSqliteStorage(directory, { validateStorageData });

function snapshot(areaCount) {
  const owner = { id: id('owner', 1) };
  const customer = { id: id('customer', 1), ownerId: owner.id, name: '共有顧客', createdAt: time, updatedAt: time };
  const areas = Array.from({ length: areaCount }, (_, i) => ({ id: id('area', i + 1), ownerId: owner.id }));
  const issuers = areas.map(({ id: areaId }, i) => ({
    id: id('issuer', i + 1), areaId, name: `発行者 ${i + 1}`, logo, bankAccounts: [{ id: id('bank', i + 1) }]
  }));
  const invoices = issuers.map((issuer, i) => ({
    id: id('inv', i + 1), areaId: issuer.areaId, createdAt: time, updatedAt: time,
    appState: { items: [], meta: {
      clientName: '作成時の顧客名', customerId: customer.id, issuerSourceId: issuer.id,
      issuerBankAccountId: issuer.bankAccounts[0].id, issuerLogo: logo
    } }
  }));
  return { schemaVersion: 1, owners: [owner], areas, customers: [customer], issuers, invoices,
    businessSettings: { defaultTax: 10 }, userEnvironmentSettings: {} };
}

function tempDirectories(t) {
  const root = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), 'invoice-area-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return Object.fromEntries(['profile', 'source', 'backups', 'current', 'restored'].map(name => {
    const path = join(root, name);
    fs.mkdirSync(path);
    return [name, path];
  }));
}

function renderer(source) {
  const context = createContext({ input: JSON.stringify(source), document: { querySelector: () => null } });
  const scripts = [
    'js/common/invoice-data.js', 'js/storage/storage-schema.js', 'js/storage/storage-validator.js',
    'js/management/owner-manager.js', 'js/management/area-manager.js', 'js/storage/storage-data.js',
    'js/storage/storage-restore.js'
  ];
  runInContext(`
    const appState = {};
    const getInvoiceSnapshotKey = () => '';
    const getInvoiceIsDirty = () => false;
    const createManagementId = type => type + '_' + 'f'.repeat(32);
    const issuedManagementIds = new Set();
    const customerRecords = [];
    let companyIssuers = [];
    const invoiceRecords = [];
    const currentInvoiceId = null;
    const invoiceSaveInProgress = false;
    const pendingInvoiceTransition = null;
    const currentInvoiceBaseline = null;
    const source = JSON.parse(input);
  `, context);
  for (const script of scripts) runInContext(fs.readFileSync(join(project, script), 'utf8'), context, { filename: script });
  return expression => structuredClone(runInContext(expression, context));
}

function connectStorage(current, backup) {
  const handlers = new Map();
  const pageUrl = 'file:///areas-test.html';
  const frame = { url: pageUrl };
  const webContents = { mainFrame: frame };
  const window = { isDestroyed: () => false, webContents };
  const dialog = {
    showOpenDialog: async () => ({ canceled: false, filePaths: [backup] }),
    showMessageBox: async () => assert.fail('A blocked backup must never open a restore dialog')
  };
  registerStorageIpc({ handle: (name, callback) => handlers.set(name, callback) }, {
    getWindow: () => window, pageUrl, dialog, inspectDatabaseFile, startupLocation: { status: 'ok', directory: current },
    activity: { choosingLocation: false }, onRestoreCompleted: () => assert.fail('An unsupported restore must never commit')
  });
  return (channel, ...args) => handlers.get('invoice-storage:' + channel)({ sender: webContents, senderFrame: frame }, ...args);
}

test('従来の1領域データを同じ形式で保存し、起動時に読み込む', t => {
  const { current } = tempDirectories(t);
  const original = snapshot(1);
  storage(current).save(original);
  const { data } = storage(current).load();
  assert.deepEqual(data, original);
  const render = renderer(data);
  assert.equal(render('restoreStorageDataAtStartup(source)').valid, true);
  assert.deepEqual(render('buildStorageDataForSave().data'), original);
});

test('3領域を含む保存スナップショットと起動時の準備でID・所属・共通顧客を維持する', t => {
  const { current } = tempDirectories(t);
  const original = snapshot(3);
  const render = renderer(original);
  const prepared = render('prepareStorageRestore(source)');
  assert.equal(prepared.valid, true);
  assert.deepEqual(prepared.data, original);
  for (const { id: areaId } of original.areas) assert.ok(prepared.reservedIds.includes(areaId));

  // Seed the test context without exposing a multiple-area session to the production editor.
  const outgoing = render(`(() => {
    const { data } = prepareStorageRestore(source);
    sessionOwner = data.owners[0];
    managementAreas = data.areas;
    customerRecords.push(...data.customers);
    companyIssuers = data.issuers;
    invoiceRecords.push(...data.invoices);
    restoredStorageSettings = data;
    return buildStorageDataForSave();
  })()`);
  assert.equal(outgoing.valid, true);
  storage(current).save(outgoing.data);
  assert.deepEqual(storage(current).load().data, original);
});

test('複数領域のバックアップと復元ジャーナルでDBと画像を往復できる', async t => {
  const { profile, source, backups, restored } = tempDirectories(t);
  const original = snapshot(2);
  storage(source).save(original);
  const backup = (await createStorageBackup(source, backups)).directory;
  const checked = await inspectStorageBackup(backup, inspectDatabaseFile);
  assert.equal(checked.ownerCount, 1);
  assert.equal(checked.areaCount, 2);
  assert.equal(checked.summary.customerCount, 1);
  assert.equal(checked.summary.invoiceCount, 2);
  const locations = createRestoreLocationSettings(profile, project);
  const journal = createRestoreJournal(profile, locations, inspectDatabaseFile);
  await journal.restore(checked, planStorageRestore(restored, null, backup), null, () => {});
  const restarted = createRestoreJournal(profile, locations, inspectDatabaseFile);
  assert.equal(await restarted.recoverAtStartup(), true);
  assert.deepEqual(storage(restored).load().data, original);
  await restarted.confirmStartup(true);
  assert.equal(restarted.hasJob(), false);
});

test('通常画面へ複数領域データを渡さず、起動できないDBを上書きしない', async t => {
  const { current } = tempDirectories(t);
  const original = snapshot(2);
  storage(current).save(original);
  const ipc = connectStorage(current);
  const rejected = await ipc('startup-load');
  assert.equal(rejected.code, 'MULTI_AREA_UNAVAILABLE');
  assert.equal(Object.hasOwn(rejected, 'data'), false);
  assert.equal((await ipc('save', snapshot(1))).code, 'LOAD_REQUIRED');
  assert.deepEqual(storage(current).load().data, original);

  const render = renderer(original);
  assert.equal(render('restoreStorageDataAtStartup(source)').valid, false);
  assert.deepEqual(render('[managementAreas.length, customerRecords.length, companyIssuers.length, invoiceRecords.length]'), [1, 0, 0, 0]);
});

test('1領域で起動した通常画面から複数領域の保存やバックアップ復元を実行できない', async t => {
  const { current, source, backups } = tempDirectories(t);
  const previous = snapshot(1);
  const multiple = snapshot(2);
  storage(current).save(previous);
  storage(source).save(multiple);
  const backup = (await createStorageBackup(source, backups)).directory;
  const ipc = connectStorage(current, backup);
  const initial = await ipc('startup-load');
  assert.equal(initial.status, 'ok');
  assert.equal((await ipc('startup-confirm', initial.startupToken, true)).status, 'ok');
  assert.equal((await ipc('save', multiple)).code, 'MULTI_AREA_UNAVAILABLE');
  assert.deepEqual(await ipc('backup-validate'), { status: 'ok', canRestore: false });
  assert.equal((await ipc('backup-restore')).code, 'UNSUPPORTED_RESTORE_SCOPE');
  assert.deepEqual(storage(current).load().data, previous);
});

test('複数オーナーと登録先が存在しないデータを拒否する', () => {
  const multipleOwners = snapshot(2);
  multipleOwners.owners.push({ id: id('owner', 2) });
  assert.ok(validateStorageData(multipleOwners).errors.some(error => error.path === 'owners'));
  const wrongOwner = snapshot(2);
  wrongOwner.customers[0].ownerId = id('owner', 2);
  assert.ok(validateStorageData(wrongOwner).errors.some(error => error.path === 'customers[0].ownerId'));
  const wrongArea = snapshot(2);
  wrongArea.invoices[1].areaId = id('area', 4);
  assert.ok(validateStorageData(wrongArea).errors.some(error => error.path === 'invoices[1].areaId'));
});
