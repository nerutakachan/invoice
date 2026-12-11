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
  const context = createContext({ input: JSON.stringify(source) });
  const scripts = [
    'js/common/invoice-data.js', 'js/invoice/invoice-state.js', 'js/storage/storage-schema.js', 'js/storage/storage-validator.js',
    'js/management/owner-manager.js', 'js/management/area-manager.js', 'js/invoice/invoice-manager.js', 'js/invoice/invoice-ui.js',
    'js/customer/customer-manager.js', 'js/issuer/issuer.js', 'js/issuer/issuer-invoice.js', 'js/issuer/issuer-image.js', 'js/storage/storage-data.js',
    'js/storage/storage-restore.js'
  ];
  runInContext(`
    const pane = () => ({
      options: [], innerHTML: '', hidden: true, value: '', add(option) { this.options.push(option); },
      replaceChildren(...options) { this.options = options; }
    });
    const elements = Object.fromEntries([
      'management-area-select', 'management-area-control', 'invoice-list', 'company-settings-root',
      'meta-issuer-source', 'meta-issuer-bank-account', 'invoice-transition-backdrop'
    ].map(id => [id, pane()]));
    let editorOpen = false;
    const document = { addEventListener() {}, querySelector: () => editorOpen ? {} : null, querySelectorAll: () => [], getElementById: id => elements[id] };
    const window = { alert() {}, confirm: () => true };
    class Option { constructor(text, value) { this.textContent = text; this.value = value; } }
    const escapeHtml = value => String(value ?? '');
    const createManagementId = type => type + '_' + 'f'.repeat(32);
    const issuedManagementIds = new Set();
    let storagePersistenceMode = 'memory';
    let storageSaveInProgress = false;
    let saveResult = { status: 'ok' };
    const persistStorageSnapshot = () => Promise.resolve(saveResult);
    const storageFailureMessage = result => result.message;
    const restoreStorageCollection = (records, previous) => records.splice(0, records.length, ...previous);
    const syncFormControlsFromState = () => syncIssuerInvoiceSelectors();
    const renderAll = () => {};
    const syncMetaModalInputsFromState = () => syncIssuerInvoiceSelectors();
    const paginateAndRenderInvoice = () => {};
    const source = JSON.parse(input);
  `, context);
  for (const script of scripts) runInContext(fs.readFileSync(join(project, script), 'utf8'), context, { filename: script });
  return expression => {
    const result = runInContext(expression, context);
    return result?.then ? result.then(value => structuredClone(value)) : structuredClone(result);
  };
}

function connectStorage(current, backup, restoreLocations, restoreJournal, recoveryPending) {
  const handlers = new Map();
  const pageUrl = 'file:///areas-test.html';
  const frame = { url: pageUrl };
  const webContents = { mainFrame: frame, executeJavaScript: async () => null };
  const window = { isDestroyed: () => false, webContents };
  const dialog = {
    showOpenDialog: async () => ({ canceled: false, filePaths: [backup] }),
    showMessageBox: async () => ({ response: 1 })
  };
  registerStorageIpc({ handle: (name, callback) => handlers.set(name, callback) }, {
    getWindow: () => window, pageUrl, dialog, inspectDatabaseFile, startupLocation: { status: 'ok', directory: current },
    activity: { choosingLocation: false }, onRestoreCompleted: async () => {},
    restoreLocations, restoreJournal, recoveryPending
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

  assert.equal(render('restoreStorageDataAtStartup(source)').valid, true);
  const outgoing = render('buildStorageDataForSave()');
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

test('複数領域の起動後は選択中の請求書と発行者のみ表示し、顧客と全領域の保存データを保持する', async t => {
  const { current } = tempDirectories(t);
  const original = snapshot(2);
  storage(current).save(original);
  const ipc = connectStorage(current);
  const loaded = await ipc('startup-load');
  assert.equal(loaded.status, 'ok');
  const render = renderer(loaded.data);
  assert.equal(render('restoreStorageDataAtStartup(source)').valid, true);
  render('renderManagementAreaSelector(); renderInvoiceList(); renderCompanySettings(); syncIssuerInvoiceSelectors()');
  assert.equal(render('elements["management-area-control"].hidden'), false);
  assert.equal(render('elements["management-area-select"].value'), original.areas[0].id);
  assert.match(render('elements["invoice-list"].innerHTML'), new RegExp(original.invoices[0].id));
  assert.doesNotMatch(render('elements["invoice-list"].innerHTML'), new RegExp(original.invoices[1].id));
  assert.match(render('elements["company-settings-root"].innerHTML'), /発行者 1/);
  assert.doesNotMatch(render('elements["company-settings-root"].innerHTML'), /発行者 2/);
  assert.deepEqual(render('elements["meta-issuer-source"].options.map(option => option.value)'), ['', original.issuers[0].id]);
  assert.equal(render('requestManagementAreaSwitch(source.areas[1].id)'), true);
  assert.deepEqual(render('listInvoiceRecords().map(record => record.id)'), [original.invoices[1].id]);
  assert.deepEqual(render('listActiveIssuers().map(issuer => issuer.id)'), [original.issuers[1].id]);
  assert.equal(render('listCustomers("")[0].id'), original.customers[0].id);
  assert.deepEqual(render('buildStorageDataForSave().data'), original);
  assert.equal((await ipc('startup-confirm', loaded.startupToken, true)).status, 'ok');
  assert.equal((await ipc('save', render('buildStorageDataForSave().data'))).status, 'ok');
});

test('通常の復元操作と再起動確認で、複数領域のバックアップを利用できる', async t => {
  const { profile, current, source, backups } = tempDirectories(t);
  const previous = snapshot(1);
  const multiple = snapshot(2);
  storage(current).save(previous);
  storage(source).save(multiple);
  const backup = (await createStorageBackup(source, backups)).directory;
  const locations = createRestoreLocationSettings(profile, project);
  locations.commit({ directory: current }, null);
  const journal = createRestoreJournal(profile, locations, inspectDatabaseFile);
  const ipc = connectStorage(current, backup, locations, journal);
  const initial = await ipc('startup-load');
  assert.equal(initial.status, 'ok');
  assert.equal((await ipc('startup-confirm', initial.startupToken, true)).status, 'ok');
  assert.equal((await ipc('backup-validate')).invoiceCount, 2);
  assert.equal((await ipc('backup-restore')).status, 'ok');
  const restarted = connectStorage(current, backup, locations, journal, await journal.recoverAtStartup());
  const loaded = await restarted('startup-load');
  assert.deepEqual(loaded.data, multiple);
  assert.equal(renderer(loaded.data)('restoreStorageDataAtStartup(source)').valid, true);
  assert.equal((await restarted('startup-confirm', loaded.startupToken, true)).status, 'ok');
  assert.equal(journal.hasJob(), false);
});

test('別領域の請求書IDでは開く・更新・削除ができず、新規登録は表示中の領域に属する', () => {
  const original = snapshot(2);
  const render = renderer(original);
  assert.equal(render('restoreStorageDataAtStartup(source)').valid, true);
  assert.deepEqual(render(`[
    getInvoiceRecord(source.invoices[1].id),
    saveInvoiceRecord(source.invoices[1].id, createNewInvoiceState()),
    removeInvoiceRecord(source.invoices[1].id)
  ]`), [null, null, false]);
  assert.equal(render('openInvoiceRecord(source.invoices[1].id); currentInvoiceId'), null);
  assert.equal(render('requestManagementAreaSwitch(source.areas[1].id)'), true);
  assert.equal(render('saveInvoiceRecord(null, createNewInvoiceState()).areaId'), original.areas[1].id);
  assert.deepEqual(render('invoiceRecords.slice(0, 2)'), original.invoices);
});

test('別領域の発行者や口座のID指定を拒否し、過去の請求書のスナップショットは保持する', () => {
  const original = snapshot(2);
  const render = renderer(original);
  assert.equal(render('restoreStorageDataAtStartup(source)').valid, true);
  assert.equal(render('createIssuerRecord().areaId'), original.areas[0].id);
  render(`
    const click = (dataset, attr) => handleCompanyClick({
      target: { closest: () => ({ dataset, hasAttribute: name => name === attr }) }
    });
    click({ issuerSelect: source.issuers[1].id });
    click({}, 'data-issuer-delete');
  `);
  assert.equal(render('selectedIssuerId'), null);
  assert.deepEqual(render('companyIssuers'), original.issuers);
  render(`
    applyInvoiceIssuerSelection(source.issuers[0].id);
    applyInvoiceIssuerBankAccount(source.issuers[0].bankAccounts[0].id);
    applyInvoiceIssuerSelection(source.issuers[1].id);
    applyInvoiceIssuerBankAccount(source.issuers[1].bankAccounts[0].id);
  `);
  assert.equal(render('appState.meta.issuerSourceId'), original.issuers[0].id);
  assert.equal(render('appState.meta.issuerBankAccountId'), original.issuers[0].bankAccounts[0].id);
  assert.deepEqual(render('elements["meta-issuer-bank-account"].options.map(option => option.value)'), ['', original.issuers[0].bankAccounts[0].id]);
  assert.deepEqual(render('invoiceRecords'), original.invoices);
  render(`
    click({ issuerSelect: source.issuers[0].id });
    click({ bankDelete: source.issuers[1].bankAccounts[0].id });
    handleCompanyInput({ target: { dataset: { issuerField: 'areaId' }, value: source.areas[1].id, hasAttribute: () => false } });
  `);
  assert.deepEqual(render('companyIssuers'), original.issuers);
});

test('画像の読み込み中に領域が変わると、古い領域の画像編集を開始しない', () => {
  const original = snapshot(2);
  const render = renderer(original);
  assert.equal(render('restoreStorageDataAtStartup(source)').valid, true);
  const opened = render(`(() => {
    let pendingImage;
    let opened = false;
    globalThis.Image = class { constructor() { pendingImage = this; } };
    createCropDialog = () => { opened = true; };
    selectedIssuerId = source.issuers[0].id;
    openImageCropper(source.issuers[0].logo.dataUrl, 'logo', 'image.gif');
    requestManagementAreaSwitch(source.areas[1].id);
    selectedIssuerId = source.issuers[1].id;
    pendingImage.onload();
    return opened;
  })()`);
  assert.equal(opened, false);
  assert.deepEqual(render('companyIssuers'), original.issuers);
});

test('領域切り替えでキャンセル・保存失敗は編集を保持し、保存成功は元の領域へ保存する', async () => {
  const original = snapshot(2);
  const render = renderer(original);
  assert.equal(render('restoreStorageDataAtStartup(source)').valid, true);
  render(`renderManagementAreaSelector(); setInvoiceBaseline(); appState.meta.subject = '編集中';`);
  const switchArea = `elements['management-area-select'].value = source.areas[1].id;
    handleManagementAreaSelection(elements['management-area-select']);`;
  render(switchArea);
  assert.equal(render('elements["management-area-select"].value'), original.areas[0].id);
  render('cancelInvoiceTransition()');
  assert.deepEqual(render('[activeManagementAreaId, appState.meta.subject]'), [original.areas[0].id, '編集中']);
  render(switchArea);
  render('storagePersistenceMode = "ready"; saveResult = { status: "error", message: "failed" }');
  await render('saveAndContinueInvoiceTransition()');
  assert.deepEqual(render('[activeManagementAreaId, appState.meta.subject]'), [original.areas[0].id, '編集中']);
  assert.deepEqual(render('invoiceRecords'), original.invoices);
  render('saveResult = { status: "ok" }');
  await render('saveAndContinueInvoiceTransition()');
  assert.equal(render('activeManagementAreaId'), original.areas[1].id);
  assert.equal(render('invoiceRecords.at(-1).areaId'), original.areas[0].id);
  assert.equal(render('invoiceRecords.at(-1).appState.meta.subject'), '編集中');
  assert.equal(render('appState.meta.subject'), '');
});

test('発行者や入力フォームの編集中は切替を止め、請求書の破棄を選ぶと切り替える', () => {
  const original = snapshot(2);
  const render = renderer(original);
  assert.equal(render('restoreStorageDataAtStartup(source)').valid, true);
  render('storagePersistenceMode = "ready"; beginIssuerStorageEdit(); companyIssuers[0].name = "編集中"');
  assert.equal(render('requestManagementAreaSwitch(source.areas[1].id)'), false);
  render('discardIssuerStorageChanges(); editorOpen = true');
  assert.equal(render('requestManagementAreaSwitch(source.areas[1].id)'), false);
  render('editorOpen = false; setInvoiceBaseline(); appState.meta.subject = "破棄する";');
  assert.equal(render('requestManagementAreaSwitch(source.areas[1].id)'), true);
  render('discardAndContinueInvoiceTransition()');
  assert.deepEqual(render('[activeManagementAreaId, appState.meta.subject, selectedIssuerId]'), [original.areas[1].id, '', null]);
  assert.deepEqual(render('invoiceRecords'), original.invoices);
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
