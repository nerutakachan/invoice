'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { webcrypto } = require('node:crypto');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { join } = require('node:path');
const { createContext, runInContext } = require('node:vm');
const { test } = require('node:test');
const { createSqliteStorage } = require('../electron/storage/sqlite-storage');
const { createStorageBackup, describeFile, inspectStorageBackup } = require('../electron/storage/storage-backup');
const { createRestoreJournal, planStorageRestore } = require('../electron/storage/storage-restore');
const { createRestoreLocationSettings, getStartupStorageLocation, inspectDatabaseFile } = require('../electron/storage/storage-location');
const { registerStorageIpc } = require('../electron/storage/storage-ipc');
const { validateStorageData } = require('../js/storage/storage-validator');
const { diagnoseLegacyAccounts } = require('../js/storage/legacy-account-diagnostic');
const { createAccountMigrationCandidate, readLegacyMigrationSource } = require('../electron/storage/account-migration');
const { mapImages } = require('../electron/storage/image-storage');
const { imageDimensions } = require('../electron/storage/image-ipc');

const project = join(__dirname, '..');
const time = '2026-01-01T00:00:00.000Z';
const id = (prefix, n) => prefix + '_' + n.toString(16).padStart(32, '0');
const logo = { dataUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' };
const storage = directory => createSqliteStorage(directory, { validateStorageData });

function fileHashes(directory) {
  return Object.fromEntries(fs.readdirSync(directory, { recursive: true }).sort()
    .filter(path => fs.lstatSync(join(directory, path)).isFile())
    .map(path => [path, createHash('sha256').update(fs.readFileSync(join(directory, path))).digest('hex')]));
}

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

function renderer(source, saveThrough, references = false) {
  const context = createContext({
    input: JSON.stringify(source), crypto: webcrypto,
    saveThrough: saveThrough && (data => saveThrough(structuredClone(data))), references
  });
  const scripts = [
    'js/storage/storage-startup.js',
    'js/common/invoice-data.js', 'js/common/seal-dimensions.js', 'js/invoice/invoice-state.js', 'js/storage/storage-schema.js', 'js/storage/storage-validator.js',
    'js/common/id.js',
    'js/management/owner-manager.js', 'js/management/area-manager.js', 'js/invoice/invoice-manager.js', 'js/invoice/invoice-ui.js',
    'js/customer/customer-manager.js', 'js/customer/customer-ui.js', 'js/issuer/issuer.js', 'js/issuer/issuer-invoice.js', 'js/issuer/issuer-image.js', 'js/storage/storage-data.js',
    'js/storage/storage-images.js', 'js/storage/storage-persistence.js', 'js/storage/storage-restore.js'
  ];
  runInContext(`
    const pane = () => ({
      options: [], innerHTML: '', hidden: true, value: '', add(option) { this.options.push(option); },
      replaceChildren(...options) { this.options = options; },
      addEventListener() {}, querySelector: () => null, querySelectorAll: () => []
    });
    const elements = Object.fromEntries([
      'invoice-list', 'company-settings-root', 'meta-issuer-source', 'meta-issuer-bank-account',
      'invoice-transition-backdrop', 'customer-manager-list', 'customer-picker-list'
    ].map(id => [id, pane()]));
    const document = { body: { inert: false }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], getElementById: id => elements[id] };
    const window = {
      alert() {}, confirm: () => true, addEventListener() {},
      electronAPI: { images: references ? {} : undefined, storage: { save(data) {
        return saveThrough ? saveThrough(data) : Promise.resolve({ status: 'ok' });
      } } }
    };
    class Option { constructor(text, value) { this.textContent = text; this.value = value; } }
    const escapeHtml = value => String(value ?? '');
    const syncFormControlsFromState = () => syncIssuerInvoiceSelectors();
    const renderAll = () => {};
    const syncMetaModalInputsFromState = () => syncIssuerInvoiceSelectors();
    const getInvoiceEditMeta = () => appState.meta;
    const noteInvoiceMetaEdit = () => { paginateAndRenderInvoice(); scheduleSave(); };
    const paginateAndRenderInvoice = () => {};
    const source = JSON.parse(input);
  `, context);
  for (const script of scripts) runInContext(fs.readFileSync(join(project, script), 'utf8'), context, { filename: script });
  runInContext('savedDataEnabled = true', context);
  return expression => {
    const result = runInContext(expression, context);
    return result?.then ? result.then(value => structuredClone(value)) : structuredClone(result);
  };
}

async function hydrateFixtureImages(ipc, data) {
  const area = data.areas.find(area => area.id === data.userEnvironmentSettings.lastManagementAreaId) ?? data.areas[0];
  const images = [];
  mapImages(data, (image, areaId) => { if (areaId === area.id) images.push(image); return image; });
  for (const image of images) {
    assert.ok(image.imageRef);
    const result = await ipc('image-get', area.id, image.imageRef, 'cropped');
    assert.equal(result.status, 'ok');
    const encoded = Buffer.from(result.bytes).toString('base64');
    image.dataUrl = result.header + (result.unpadded ? encoded.replace(/=+$/, '') : encoded);
  }
  return data;
}

const wireSnapshot = data => mapImages(data, image => ({ imageRef: image.imageRef }));

function connectStorage(current, backup, restoreLocations, restoreJournal, recoveryPending, dialogOverrides) {
  const handlers = new Map();
  const pageUrl = 'file:///areas-test.html';
  const frame = { url: pageUrl };
  const webContents = { mainFrame: frame, executeJavaScript: async () => null };
  const window = { isDestroyed: () => false, webContents };
  const dialog = {
    showOpenDialog: async () => ({ canceled: false, filePaths: [backup] }),
    showMessageBox: async () => ({ response: 1 }),
    ...dialogOverrides
  };
  registerStorageIpc({ handle: (name, callback) => handlers.set(name, callback) }, {
    canUseSavedData: () => true,
    decodeImage: imageDimensions,
    getWindow: () => window, pageUrl, dialog, inspectDatabaseFile,
    startupLocation: current ? { status: 'ok', directory: current } : { status: 'unconfigured' },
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

test('画像IPCは所属と用途を確認し、不正参照や旧画像本体の保存を拒否する', async t => {
  const { current } = tempDirectories(t);
  const original = snapshot(2);
  storage(current).save(original);
  const before = fileHashes(current);
  const ipc = connectStorage(current);
  const startup = await ipc('startup-load');
  const [a, b] = startup.data.areas;
  const [first, second] = startup.data.issuers;
  assert.equal((await ipc('image-get', a.id, first.logo.imageRef, 'cropped')).status, 'ok');
  assert.equal((await ipc('image-get', b.id, second.logo.imageRef, 'cropped')).code, 'INVALID_IMAGE');
  assert.equal((await ipc('image-get', a.id, second.logo.imageRef, 'cropped')).code, 'INVALID_IMAGE');
  assert.equal((await ipc('startup-confirm', startup.startupToken, true)).status, 'ok');
  const changed = wireSnapshot(startup.data);
  changed.issuers[0].logo = { imageRef: second.logo.imageRef };
  assert.equal((await ipc('save', changed)).code, 'INVALID_IMAGE');
  changed.issuers[0].logo = { imageRef: first.logo.imageRef };
  changed.issuers[0].seal = changed.issuers[0].logo;
  assert.equal((await ipc('save', changed)).code, 'INVALID_IMAGE');
  const removed = wireSnapshot(startup.data);
  removed.issuers[1].logo = null;
  assert.equal((await ipc('save', removed)).code, 'INVALID_IMAGE');
  assert.equal((await ipc('save', original)).code, 'INVALID_IMAGE');
  assert.equal((await ipc('save', { ...wireSnapshot(startup.data), extra: 'x'.repeat(16 * 1024 * 1024) })).code, 'PAYLOAD_LIMIT');
  const png = { mime: 'image/png', bytes: new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJesAAAAASUVORK5CYII=', 'base64')) };
  const staged = await ipc('image-stage', a.id, png);
  assert.equal(staged.status, 'ok');
  const failWrite = t.mock.method(fs, 'linkSync', () => { throw new Error('Simulated image write failure'); });
  try {
    assert.equal((await ipc('image-register', a.id, 'logo', staged.sourceRef, png, 'fixture.png')).code, 'SQLITE_IMAGE_WRITE_FAILED');
  } finally { failWrite.mock.restore(); }
  assert.deepEqual(fileHashes(current), before);
});

test('旧SQLiteの埋め込みDataURLを読み取り専用で開き、明示保存で従来の画像参照へ変換する', async t => {
  const { current } = tempDirectories(t);
  const original = snapshot(1);
  storage(current).save(original);
  const db = new DatabaseSync(join(current, 'invoice.sqlite'));
  try {
    for (const table of ['issuers', 'invoices']) {
      const row = db.prepare('SELECT id, payload_json FROM ' + table).get();
      const payload = JSON.parse(row.payload_json);
      if (table === 'issuers') payload.logo = logo;
      else payload.appState.meta.issuerLogo = logo;
      db.prepare('UPDATE ' + table + ' SET payload_json = ? WHERE id = ?').run(JSON.stringify(payload), row.id);
    }
  } finally { db.close(); }
  const before = fileHashes(current);
  const ipc = connectStorage(current);
  const loaded = await ipc('startup-load');
  const data = await hydrateFixtureImages(ipc, loaded.data);
  assert.equal(data.issuers[0].logo.dataUrl, logo.dataUrl);
  assert.equal(data.invoices[0].appState.meta.issuerLogo.dataUrl, logo.dataUrl);
  assert.deepEqual(fileHashes(current), before);
  assert.equal((await ipc('startup-confirm', loaded.startupToken, true)).status, 'ok');
  assert.equal((await ipc('save', wireSnapshot(data))).status, 'ok');
  assert.deepEqual(storage(current).load().data, original);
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
  assert.equal(checked.summary.backupFormatVersion, 1);
  assert.equal(checked.summary.areaId, undefined);
  const locations = createRestoreLocationSettings(profile, project);
  const journal = createRestoreJournal(profile, locations, inspectDatabaseFile);
  await journal.restore(checked, planStorageRestore(restored, null, backup), null, () => {});
  const restarted = createRestoreJournal(profile, locations, inspectDatabaseFile);
  assert.equal(await restarted.recoverAtStartup(), true);
  assert.deepEqual(storage(restored).load().data, original);
  await restarted.confirmStartup(true);
  assert.equal(restarted.hasJob(), false);
});

test('旧形式の複数領域では所属不明の顧客を操作せず、保存データ自体を保持する', async t => {
  const { current } = tempDirectories(t);
  const original = snapshot(2);
  original.userEnvironmentSettings.lastManagementAreaId = original.areas[1].id;
  storage(current).save(original);
  const ipc = connectStorage(current);
  const loaded = await ipc('startup-load');
  assert.equal(loaded.status, 'ok');
  const render = renderer(await hydrateFixtureImages(ipc, loaded.data), undefined, true);
  assert.equal(render('restoreStorageDataAtStartup(source)').valid, true);
  render('renderInvoiceList(); renderCompanySettings(); syncIssuerInvoiceSelectors()');
  assert.equal(render('activeManagementAreaId'), original.areas[1].id);
  assert.match(render('elements["invoice-list"].innerHTML'), new RegExp(original.invoices[1].id));
  assert.doesNotMatch(render('elements["invoice-list"].innerHTML'), new RegExp(original.invoices[0].id));
  assert.match(render('elements["company-settings-root"].innerHTML'), /発行者 2/);
  assert.doesNotMatch(render('elements["company-settings-root"].innerHTML'), /発行者 1/);
  assert.deepEqual(render('elements["meta-issuer-source"].options.map(option => option.value)'), ['', original.issuers[1].id]);
  assert.deepEqual(render('listInvoiceRecords().map(record => record.id)'), [original.invoices[1].id]);
  assert.deepEqual(render('listActiveIssuers().map(issuer => issuer.id)'), [original.issuers[1].id]);
  assert.deepEqual(render('listCustomers("")'), []);
  assert.deepEqual(render(`[getCustomerById(source.customers[0].id), updateCustomer(source.customers[0].id, {name:'変更'}),
    deleteCustomer(source.customers[0].id), createCustomer({name:'新規'})]`), [null, null, false, null]);
  assert.deepEqual(wireSnapshot(render('buildStorageDataForSave().data')), wireSnapshot(loaded.data));
  assert.equal((await ipc('startup-confirm', loaded.startupToken, true)).status, 'ok');
  assert.equal((await ipc('save', wireSnapshot(render('buildStorageDataForSave().data')))).status, 'ok');
  assert.deepEqual(storage(current).load().data, original);
});

test('通常の復元操作と再起動確認で、複数領域のバックアップを利用できる', async t => {
  const { profile, current, source, backups } = tempDirectories(t);
  const previous = snapshot(1);
  const multiple = snapshot(2);
  multiple.userEnvironmentSettings.lastManagementAreaId = multiple.areas[1].id;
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
  const journalFile = join(profile, 'storage-restore.json');
  const { backupFormatVersion, schemaVersion, ...legacyJob } = JSON.parse(fs.readFileSync(journalFile, 'utf8'));
  fs.writeFileSync(journalFile, JSON.stringify(legacyJob));
  const restarted = connectStorage(current, backup, locations, journal, await journal.recoverAtStartup());
  const loaded = await restarted('startup-load');
  assert.deepEqual(storage(current).load().data, multiple);
  const render = renderer(await hydrateFixtureImages(restarted, loaded.data), undefined, true);
  assert.equal(render('restoreStorageDataAtStartup(source)').valid, true);
  assert.equal(render('activeManagementAreaId'), multiple.areas[1].id);
  assert.equal((await restarted('startup-confirm', loaded.startupToken, true)).status, 'ok');
  assert.equal(journal.hasJob(), false);
});

test('別領域の請求書IDでは開く・更新・削除ができず、新規登録は表示中の領域に属する', () => {
  const original = snapshot(2);
  let render = renderer(original);
  assert.equal(render('restoreStorageDataAtStartup(source)').valid, true);
  assert.deepEqual(render(`[
    getInvoiceRecord(source.invoices[1].id),
    saveInvoiceRecord(source.invoices[1].id, createNewInvoiceState()),
    removeInvoiceRecord(source.invoices[1].id)
  ]`), [null, null, false]);
  assert.equal(render('openInvoiceRecord(source.invoices[1].id); currentInvoiceId'), null);
  original.userEnvironmentSettings.lastManagementAreaId = original.areas[1].id;
  render = renderer(original);
  assert.equal(render('restoreStorageDataAtStartup(source)').valid, true);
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
    activeManagementAreaId = source.areas[1].id;
    selectedIssuerId = source.issuers[1].id;
    pendingImage.onload();
    return opened;
  })()`);
  assert.equal(opened, false);
  assert.deepEqual(render('companyIssuers'), original.issuers);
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

test('記憶した領域が存在しない場合は最初の領域を選び、他の利用者設定を保持する', () => {
  const original = snapshot(2);
  original.userEnvironmentSettings = { lastManagementAreaId: id('area', 99), locale: 'ja' };
  const render = renderer(original);
  assert.equal(render('restoreStorageDataAtStartup(source)').valid, true);
  assert.equal(render('activeManagementAreaId'), original.areas[0].id);
  assert.deepEqual(render('buildStorageDataForSave().data.userEnvironmentSettings'),
    { lastManagementAreaId: original.areas[0].id, locale: 'ja' });
});

test('メモリ内では顧客の一覧・検索・取得・更新・削除・請求書への適用を所属で制限する', () => {
  const render = renderer(snapshot(1));
  const first = render(`(() => {
    const customer = createCustomer({name:'甲の顧客'});
    renderCustomerManager();
    renderCustomerPicker();
    return customer;
  })()`);
  assert.match(render('elements["customer-manager-list"].innerHTML'), /甲の顧客/);
  render(`const secondArea = { id: createManagementId('area'), ownerId: sessionOwner.id };
    managementAreas.push(secondArea);
    activeManagementAreaId = secondArea.id;
    renderCustomerManager();
    renderCustomerPicker();`);
  assert.doesNotMatch(render('elements["customer-manager-list"].innerHTML'), /甲の顧客/);
  assert.doesNotMatch(render('elements["customer-picker-list"].innerHTML'), /甲の顧客/);
  render('const otherId = ' + JSON.stringify(first.id));
  assert.deepEqual(render(`[listCustomers("甲"), getCustomerById(otherId),
    updateCustomer(otherId, {name:'侵入'}), deleteCustomer(otherId)]`), [[], null, null, false]);
  render('applyCustomerToInvoice(otherId)');
  assert.equal(render('appState.meta.customerId'), '');
  const second = render('createCustomer({name:"乙の顧客",areaId:managementAreas[0].id})');
  assert.notEqual(second.areaId, first.areaId);
  assert.equal(render('listCustomers("乙")[0].id'), second.id);
  render('updateCustomer(listCustomers("乙")[0].id, {name:"乙の更新"}); applyCustomerToInvoice(listCustomers("乙")[0].id)');
  assert.equal(render('appState.meta.clientName'), '乙の更新');
  assert.equal(render('deleteCustomer(listCustomers("乙")[0].id)'), true);
  assert.equal(render('customerRecords[0].name'), first.name);
});

test('新形式は領域別の業務設定を保持し、旧形式との混在を拒否する', () => {
  const render = renderer(snapshot(1));
  render(`businessSettingsByArea[activeManagementAreaId] = { rate: 10 };
    const secondArea = { id: createManagementId('area'), ownerId: sessionOwner.id };
    managementAreas.push(secondArea);
    activeManagementAreaId = secondArea.id;
    businessSettingsByArea[activeManagementAreaId] = { rate: 8 };
    createCustomer({name:'テスト顧客'});`);
  const { valid, data } = render('buildStorageDataForSave()');
  assert.equal(valid, true);
  assert.equal(data.schemaVersion, 2);
  assert.deepEqual(data.areas.map(area => data.businessSettingsByArea[area.id].rate), [10, 8]);
  const mixed = structuredClone(data);
  mixed.customers[0].ownerId = mixed.owners[0].id;
  mixed.businessSettings = {};
  mixed.businessSettingsByArea[id('area', 99)] = {};
  assert.equal(validateStorageData(mixed).valid, false);
  const legacy = snapshot(1);
  legacy.customers[0].areaId = legacy.areas[0].id;
  assert.equal(validateStorageData(legacy).valid, false);
});

test('旧形式の診断は参照先・未割当・履歴のIDを報告し、元DBと画像を書き換えない', t => {
  const { current } = tempDirectories(t);
  const legacy = snapshot(3);
  const [shared] = legacy.customers;
  const single = { ...shared, id: id('customer', 2), name: '単一参照' };
  const unused = { ...shared, id: id('customer', 3), name: '未参照' };
  legacy.customers.push(single, unused);
  legacy.invoices[2].appState.meta.customerId = single.id;
  const removedCustomerId = id('customer', 9);
  legacy.invoices.push({ ...legacy.invoices[0], id: id('inv', 9),
    appState: { items: [], meta: { customerId: removedCustomerId } } });
  storage(current).save(legacy);
  const before = fileHashes(current);
  const command = spawnSync(process.execPath, [join(project, 'scripts/diagnose-legacy-accounts.js'), current], { encoding: 'utf8' });
  assert.equal(command.status, 0, command.stderr);
  const { assignmentTemplate, ...report } = JSON.parse(command.stdout);
  assert.deepEqual(report, diagnoseLegacyAccounts(legacy));
  assert.equal(assignmentTemplate.sourceSha256, before['invoice.sqlite']);
  assert.deepEqual(assignmentTemplate.customerAssignments, legacy.customers.map(customer => ({ customerId: customer.id, areaId: null })));
  assert.deepEqual(report.customers.map(row => row.candidateAreaId), [null, legacy.areas[2].id, null]);
  assert.ok(report.customers.every(row => row.requiresConfirmation));
  assert.deepEqual(report.historicalCustomerReferences, [{ customerId: removedCustomerId, areaIds: [legacy.areas[0].id] }]);
  assert.equal(report.businessSettings.candidateAreaId, null);
  assert.deepEqual(fileHashes(current), before);
  assert.deepEqual(storage(current).load().data, legacy);
});

test('異なる形式への書き込みと形式2のDBからの全体バックアップは拒否する', async t => {
  const { current, backups, source } = tempDirectories(t);
  const legacy = snapshot(1);
  const { businessSettings, ...data } = legacy;
  const scoped = { ...data, schemaVersion: 2, customers: [], businessSettingsByArea: { [legacy.areas[0].id]: businessSettings } };
  assert.equal(validateStorageData(scoped).valid, true);
  storage(source).save(scoped);
  assert.deepEqual(storage(source).load().data, scoped);
  assert.throws(() => storage(source).save(legacy), { code: 'SQLITE_UNSUPPORTED_COMMON_VERSION' });
  await assert.rejects(createStorageBackup(source, backups), { code: 'SQLITE_UNSUPPORTED_SCHEMA' });
  assert.deepEqual(fs.readdirSync(backups), []);
  storage(current).save(legacy);
  assert.throws(() => storage(current).save(scoped), { code: 'SQLITE_UNSUPPORTED_COMMON_VERSION' });
  assert.deepEqual(storage(current).load().data, legacy);
  const backup = (await createStorageBackup(current, backups)).directory;
  const database = join(backup, 'invoice.sqlite');
  const testDb = new DatabaseSync(database);
  try { testDb.exec('UPDATE storage_metadata SET common_version = 2'); } finally { testDb.close(); }
  const manifestPath = join(backup, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const databaseEntry = manifest.files.find(entry => entry.path === 'invoice.sqlite');
  const bytes = fs.readFileSync(database);
  manifest.schemaVersion = 2;
  databaseEntry.size = bytes.length;
  databaseEntry.sha256 = createHash('sha256').update(bytes).digest('hex');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  await assert.rejects(inspectStorageBackup(backup, inspectDatabaseFile), { code: 'SQLITE_UNSUPPORTED_COMMON_VERSION' });
  assert.deepEqual(storage(current).load().data, legacy);
});

async function migrationFixture(t) {
  const paths = tempDirectories(t);
  const legacy = snapshot(2);
  legacy.customers.push({ ...legacy.customers[0], id: id('customer', 2), name: '参照されていない顧客' });
  legacy.userEnvironmentSettings.lastManagementAreaId = legacy.areas[1].id;
  storage(paths.current).save(legacy);
  const config = createRestoreLocationSettings(paths.profile, project);
  config.commit({ directory: paths.current }, null);
  const { sourceSha256 } = await readLegacyMigrationSource(paths.current);
  const plan = {
    sourceSha256, businessSettingsAreaId: legacy.areas[0].id,
    customerAssignments: legacy.customers.map((customer, index) => ({ customerId: customer.id, areaId: legacy.areas[index].id }))
  };
  return { ...paths, legacy, config, plan };
}

test('診断後に明示した所属だけで別フォルダに候補を作り、履歴と画像を保持する', async t => {
  const { current, profile, restored, legacy, plan, config } = await migrationFixture(t);
  const originalFiles = fileHashes(current);
  const configFiles = fileHashes(profile);
  const input = join(profile, 'assignments.json');
  fs.writeFileSync(input, JSON.stringify(plan));
  const command = spawnSync(process.execPath, [join(project, 'scripts/create-account-migration-candidate.js'), current, input], {
    encoding: 'utf8', env: { ...process.env, TMP: restored, TEMP: restored, TMPDIR: restored }
  });
  assert.equal(command.status, 0, command.stderr);
  const result = JSON.parse(command.stdout);
  assert.equal(result.customerCount, 2);
  const { data } = storage(result.directory).load();
  assert.equal(data.schemaVersion, 2);
  for (const field of ['owners', 'areas', 'issuers', 'invoices', 'userEnvironmentSettings']) {
    assert.deepEqual(data[field], legacy[field], field);
  }
  assert.deepEqual(data.businessSettingsByArea, { [legacy.areas[0].id]: legacy.businessSettings });
  assert.deepEqual(data.customers.map(customer => [customer.id, customer.areaId]), plan.customerAssignments.map(({customerId, areaId}) => [customerId, areaId]));
  const candidateFiles = fileHashes(result.directory);
  for (const name of Object.keys(originalFiles).filter(name => name.startsWith('images'))) {
    assert.equal(candidateFiles[name], originalFiles[name]);
  }
  assert.deepEqual(fileHashes(current), originalFiles);
  assert.equal(fileHashes(profile)['storage-location.json'], configFiles['storage-location.json']);
  assert.equal(config.read().directory, current);

  // The historical second-account invoice still records the old ID, but the live master lookup is filtered.
  const render = renderer(data);
  assert.equal(render('restoreStorageDataAtStartup(source)').valid, true);
  assert.deepEqual(render('buildStorageDataForSave().data'), data);
  assert.equal(render('getCustomerById(source.customers[0].id)'), null);
  assert.equal(render('listCustomers("")[0].id'), data.customers[1].id);
  render('openInvoiceRecord(source.invoices[1].id); applyCustomerToInvoice(source.customers[0].id)');
  assert.equal(render('appState.meta.clientName'), legacy.invoices[1].appState.meta.clientName);
});

test('候補の作成前に未確定・重複・不明な所属先と診断後の変更を拒否する', async t => {
  const { current, restored, legacy, plan } = await migrationFixture(t);
  const migrate = input => createAccountMigrationCandidate(current, input, { temporaryRoot: restored });
  const invalid = { code: 'INVALID_MIGRATION_ASSIGNMENTS' };
  await assert.rejects(migrate({ ...plan, customerAssignments: plan.customerAssignments.slice(1) }), invalid);
  await assert.rejects(migrate({ ...plan, customerAssignments: [...plan.customerAssignments, plan.customerAssignments[0]] }), invalid);
  await assert.rejects(migrate({ ...plan, customerAssignments: [{ ...plan.customerAssignments[0], areaId: id('area', 9) }] }), invalid);
  await assert.rejects(migrate({ ...plan, businessSettingsAreaId: null }), invalid);
  storage(current).save({ ...legacy, businessSettings: { defaultTax: 8 } });
  await assert.rejects(migrate(plan), { code: 'MIGRATION_SOURCE_CHANGED' });
  assert.deepEqual(fs.readdirSync(restored), []);
});

test('候補の画像保存に失敗しても作業領域だけを片付け、元DB・画像・設定を維持する', async t => {
  const { current, profile, restored, plan } = await migrationFixture(t);
  const original = fileHashes(current);
  const settings = fileHashes(profile);
  const link = t.mock.method(fs, 'linkSync', () => { throw new Error('test image write failure'); });
  try {
    await assert.rejects(createAccountMigrationCandidate(current, plan, { temporaryRoot: restored }),
      { code: 'SQLITE_IMAGE_WRITE_FAILED' });
  } finally { link.mock.restore(); }
  assert.deepEqual(fs.readdirSync(restored), []);
  assert.deepEqual(fileHashes(current), original);
  assert.deepEqual(fileHashes(profile), settings);
});

test('形式2のSQLite保存は外部キーと複数アカウントの設定を保持し、書き込み失敗時に元のスナップショットに戻す', async t => {
  const { current, restored, plan } = await migrationFixture(t);
  const { directory } = await createAccountMigrationCandidate(current, plan, { temporaryRoot: restored });
  const store = storage(directory);
  const original = store.load().data;
  const [first, second] = original.areas;
  const next = { ...original, userEnvironmentSettings: { ...original.userEnvironmentSettings, invoiceMetaPreviewMode: 'confirmed' },
    businessSettingsByArea: { [first.id]: { rate: 8 }, [second.id]: { rate: 10 } } };
  store.save(next, original);
  assert.deepEqual(store.load().data, next);
  const db = new DatabaseSync(join(directory, 'invoice.sqlite'));
  try {
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 2);
    assert.equal(db.prepare('SELECT area_id FROM customers WHERE id = ?').get(next.customers[1].id).area_id, second.id);
    assert.equal(db.prepare('PRAGMA foreign_key_list(account_business_settings)').get().table, 'areas');
    db.exec(`CREATE TRIGGER test_save_failure BEFORE INSERT ON account_business_settings BEGIN SELECT RAISE(ABORT, 'test'); END;`);
  } finally { db.close(); }
  const failed = { ...next, customers: [], businessSettingsByArea: { [first.id]: { rate: 5 } } };
  assert.throws(() => store.save(failed, next), /test/);
  assert.deepEqual(store.load().data, next);
});

test('既存の形式1バックアップで形式2のDBを上書きしない', async t => {
  const { current, profile, backups, restored, plan, config } = await migrationFixture(t);
  const { directory } = await createAccountMigrationCandidate(current, plan, { temporaryRoot: restored });
  const backup = (await createStorageBackup(current, backups)).directory;
  const checked = await inspectStorageBackup(backup, inspectDatabaseFile);
  config.commit({ directory }, config.read());
  const journal = createRestoreJournal(profile, config, inspectDatabaseFile);
  const before = fileHashes(directory);
  await assert.rejects(journal.restore(checked, planStorageRestore(directory, directory, backup), config.read(), () => {}),
    { code: 'SQLITE_UNSUPPORTED_SCHEMA' });
  assert.deepEqual(fileHashes(directory), before);
  assert.equal(config.read().directory, directory);
  assert.equal(journal.hasJob(), false);
});

function accountBackupSnapshot() {
  function image(tag) {
    const bytes = Buffer.from(logo.dataUrl.split(',')[1], 'base64');
    const comment = Buffer.from([0x21, 0xfe, 1, tag, 0]);
    return 'data:image/gif;base64,' + Buffer.concat([bytes.subarray(0, -1), comment, bytes.subarray(-1)]).toString('base64');
  }
  const { businessSettings, ...legacy } = snapshot(2);
  const data = {
    ...legacy, schemaVersion: 2, businessSettingsByArea: {},
    userEnvironmentSettings: { unrelatedPreference: '対象外の利用者設定' },
    extra: { note: '所属が定義されていない追加項目' }
  };
  data.customers = data.areas.map(({ id: areaId }, index) => ({
    id: id('customer', index + 1), areaId, name: `専用顧客 ${index + 1}`, createdAt: time, updatedAt: time
  }));
  for (const [index, { id: areaId }] of data.areas.entries()) {
    data.businessSettingsByArea[areaId] = { rate: businessSettings.defaultTax + index };
    data.issuers[index].logo = { dataUrl: image(10 + index), sourceDataUrl: image(20) };
    data.issuers[index].bankAccounts[0].accountNumber = `00000${index}`;
    Object.assign(data.invoices[index].appState.meta, {
      customerId: data.customers[1 - index].id, // A formerly shared customer can now belong to the other account.
      issuerSourceId: id('issuer', index + 10),
      issuerBankAccountId: id('bank', index + 10),
      issuerLogo: { dataUrl: image(30 + index), sourceDataUrl: image(40 + index) }
    });
  }
  return data;
}

test('形式1・2は起動時に従来の領域を開き、請求書保存で別領域を保持する', async t => {
  for (const version of [1, 2]) {
    for (const scenario of ['一件', '前回の選択あり', '前回のIDが無効']) {
      await t.test(`形式${version} ${scenario}`, async t => {
        const { current } = tempDirectories(t);
        const data = accountBackupSnapshot();
        if (scenario === '一件') {
          for (const key of ['areas', 'customers', 'issuers', 'invoices']) data[key] = data[key].slice(0, 1);
          delete data.businessSettingsByArea[id('area', 2)];
        } else {
          data.areas[1].name = '第二アカウント';
          data.userEnvironmentSettings.lastManagementAreaId = scenario === '前回の選択あり' ? data.areas[1].id : id('area', 99);
        }
        if (version === 1) {
          data.schemaVersion = 1;
          delete data.businessSettingsByArea;
          data.businessSettings = { rate: 10 };
          data.customers = data.customers.map(({ areaId, ...customer }) => ({ ...customer, ownerId: data.owners[0].id }));
        }
        storage(current).save(data);
        const originalImages = Object.entries(fileHashes(current)).filter(([path]) => path.startsWith('images'));
        const index = scenario === '前回の選択あり' ? 1 : 0;
        const expectedArea = data.areas[index].id;
        const expectedInvoice = data.invoices[index].id;
        async function start() {
          const ipc = connectStorage(current);
          const loaded = await ipc('startup-load');
          const render = renderer(await hydrateFixtureImages(ipc, loaded.data), snapshot => ipc('save', snapshot), true);
          assert.equal(render('restoreStorageDataAtStartup(source)').valid, true);
          assert.equal((await ipc('startup-confirm', loaded.startupToken, true)).status, 'ok');
          render('storagePersistenceMode = "ready"');
          assert.equal(render('activeManagementAreaId'), expectedArea);
          assert.deepEqual(render('listInvoiceRecords().map(record => record.id)'), [expectedInvoice]);
          return render;
        }
        const original = storage(current).load().data;
        const render = await start();
        render('openInvoiceRecord(source.invoices[' + index + '].id); appState.meta.subject = "保存した請求書"');
        assert.equal(await render('saveCurrentInvoice()'), true);
        const saved = storage(current).load().data;
        assert.equal(saved.schemaVersion, version);
        assert.deepEqual(saved.areas, original.areas);
        assert.deepEqual(saved.customers, original.customers);
        assert.deepEqual(saved.issuers, original.issuers);
        assert.deepEqual(saved.businessSettingsByArea, original.businessSettingsByArea);
        assert.deepEqual(saved.businessSettings, original.businessSettings);
        assert.deepEqual(saved.invoices.filter(invoice => invoice.areaId !== expectedArea),
          original.invoices.filter(invoice => invoice.areaId !== expectedArea));
        assert.deepEqual(Object.entries(fileHashes(current)).filter(([path]) => path.startsWith('images')), originalImages);
        const restarted = await start();
        assert.equal(restarted('listInvoiceRecords()[0].appState.meta.subject'), '保存した請求書');
      });
    }
  }
});

test('形式2はメインプロセスで選択中の所属を確認し、2アカウントを別々に作成・検証する', async t => {
  const { source, backups, profile } = tempDirectories(t);
  const data = accountBackupSnapshot();
  const [first, second] = data.areas;
  storage(source).save(data);
  const config = createRestoreLocationSettings(profile, project);
  config.commit({ directory: source }, null);
  const journal = createRestoreJournal(profile, config, inspectDatabaseFile);
  const settingsBefore = fileHashes(profile);
  const ipc = connectStorage(source, backups, config, journal);
  const startup = await ipc('startup-load');
  assert.equal((await ipc('startup-confirm', startup.startupToken, true)).status, 'ok');
  for (const areaId of [undefined, {}, id('area', 99), second.id]) {
    assert.equal((await ipc('backup-account', areaId)).code, 'INVALID_BACKUP_AREA');
  }
  assert.deepEqual(fs.readdirSync(backups), []);

  const imageSets = [];
  for (const [index, area] of data.areas.entries()) {
    if (index > 0) {
      const changed = wireSnapshot(startup.data);
      changed.userEnvironmentSettings = { ...changed.userEnvironmentSettings, lastManagementAreaId: area.id };
      data.userEnvironmentSettings.lastManagementAreaId = area.id;
      const saved = await ipc('save', changed);
      assert.equal(saved.status, 'ok', JSON.stringify(saved));
      assert.equal((await ipc('backup-account', first.id)).code, 'INVALID_BACKUP_AREA');
    }
    const sourceBefore = fileHashes(source);
    const created = await ipc('backup-account', area.id);
    assert.equal(created.status, 'ok', created.message);
    assert.equal(created.backupFormatVersion, 2);
    assert.equal(created.areaId, area.id);
    const beforeValidation = fileHashes(created.directory);
    const checked = await inspectStorageBackup(created.directory, inspectDatabaseFile);
    assert.equal(checked.manifest.schemaVersion, 2);
    const validateIpc = connectStorage(source, created.directory, config, journal);
    assert.deepEqual(await validateIpc('backup-validate'), { status: 'ok', ...checked.summary });
    assert.equal(checked.summary.backupFormatVersion, 2);
    assert.equal(checked.summary.areaId, area.id);
    assert.equal(checked.summary.customerCount, 1);
    assert.deepEqual(storage(created.directory).load().data, {
      schemaVersion: 2, owners: data.owners, areas: [area], customers: [data.customers[index]],
      issuers: [data.issuers[index]], invoices: [data.invoices[index]],
      businessSettingsByArea: { [area.id]: data.businessSettingsByArea[area.id] },
      userEnvironmentSettings: { lastManagementAreaId: area.id }
    });
    const actual = [...checked.manifest.files].filter(([path]) => path !== 'invoice.sqlite').map(([, entry]) => entry.sha256);
    const urls = [data.issuers[index].logo, data.invoices[index].appState.meta.issuerLogo]
      .flatMap(({ dataUrl, sourceDataUrl }) => [dataUrl, sourceDataUrl]);
    const expected = urls.map(url => createHash('sha256').update(Buffer.from(url.split(',')[1], 'base64')).digest('hex'));
    assert.deepEqual(actual.sort(), expected.sort());
    imageSets.push(actual);
    assert.deepEqual(fileHashes(created.directory), beforeValidation);
    assert.deepEqual(fileHashes(source), sourceBefore);
  }
  assert.equal(imageSets[0].filter(hash => imageSets[1].includes(hash)).length, 1);
  assert.equal(fs.readdirSync(backups).length, 2);
  assert.deepEqual(fileHashes(profile), settingsBefore);
});

test('形式2を管理用フォルダ未設定のPCで復元し、再起動で対象データと履歴画像を開く', async t => {
  const { profile, source, backups, restored } = tempDirectories(t);
  const data = accountBackupSnapshot();
  const area = data.areas[1];
  data.userEnvironmentSettings.lastManagementAreaId = area.id;
  storage(source).save(data);
  const { directory: backup } = await createStorageBackup(source, backups, area.id);
  const { 'manifest.json': manifestHash, ...backedUpFiles } = fileHashes(backup);
  const locations = createRestoreLocationSettings(profile, project);
  const journal = createRestoreJournal(profile, locations, inspectDatabaseFile);
  const folders = [backup, restored];
  const ipc = connectStorage(undefined, backup, locations, journal, false, {
    showOpenDialog: async (_, options) => {
      const directory = folders.shift();
      if (directory === restored) assert.match(options.title, /空のフォルダ/);
      return { canceled: false, filePaths: [directory] };
    },
    showMessageBox: async (_, options) => {
      assert.equal(options.type, 'warning');
      assert.ok(options.detail.includes(restored));
      assert.deepEqual(options.buttons, ['キャンセル', '復元する']);
      return { response: 1 };
    }
  });
  assert.equal((await ipc('startup-load')).status, 'unconfigured');
  assert.equal((await ipc('backup-validate')).areaId, area.id);
  assert.deepEqual(await ipc('backup-restore'), { status: 'ok', directory: restored, previousDirectory: undefined, overwrite: false });
  assert.deepEqual(locations.read(), { directory: restored });
  const job = JSON.parse(fs.readFileSync(join(profile, 'storage-restore.json'), 'utf8'));
  assert.deepEqual([job.backupFormatVersion, job.schemaVersion, job.areaId], [2, 2, area.id]);

  const restartedJournal = createRestoreJournal(profile, locations, inspectDatabaseFile);
  assert.equal(await restartedJournal.recoverAtStartup(), true);
  const startup = getStartupStorageLocation(profile, project);
  assert.equal(startup.status, 'ok');
  const restarted = connectStorage(startup.directory, backup, locations, restartedJournal, true);
  const loaded = await restarted('startup-load');
  assert.equal(loaded.status, 'ok');
  assert.deepEqual(storage(restored).load().data.invoices, [data.invoices[1]]);
  assert.deepEqual(loaded.data.customers, [data.customers[1]]);
  assert.deepEqual(storage(restored).load().data.issuers, [data.issuers[1]]);
  const render = renderer(await hydrateFixtureImages(restarted, loaded.data), undefined, true);
  assert.equal(render('restoreStorageDataAtStartup(source)').valid, true);
  assert.equal(render('activeManagementAreaId'), area.id);
  assert.deepEqual(render('listInvoiceRecords().map(record => record.id)'), [data.invoices[1].id]);
  assert.equal((await restarted('startup-confirm', loaded.startupToken, true)).status, 'ok');
  assert.equal(restartedJournal.hasJob(), false);
  assert.deepEqual(fileHashes(restored), backedUpFiles);
  assert.deepEqual(fileHashes(backup), { ...backedUpFiles, 'manifest.json': manifestHash });
});

test('形式2は空でない復元先を拒否し、配置に失敗したとき今回のファイルだけを取り除く', async t => {
  const { profile, current, source, backups, restored } = tempDirectories(t);
  const data = accountBackupSnapshot();
  storage(source).save(data);
  storage(current).save(snapshot(1));
  const { directory: backup } = await createStorageBackup(source, backups, data.areas[0].id);
  const locations = createRestoreLocationSettings(profile, project);
  locations.commit({ directory: current }, null);
  const journal = createRestoreJournal(profile, locations, inspectDatabaseFile);
  const backupBefore = fileHashes(backup);
  const settingsBefore = fileHashes(profile);
  const currentBefore = fileHashes(current);
  let destination = current;
  const ipc = connectStorage(current, backup, locations, journal, false, {
    showOpenDialog: async (_, options) => ({
      canceled: false, filePaths: [options.title.includes('検証') ? backup : destination]
    }),
    showMessageBox: async (_, options) => {
      assert.equal(options.type, 'warning');
      assert.deepEqual(options.buttons, ['キャンセル', '復元する']);
      return { response: 1 };
    }
  });
  assert.equal((await ipc('backup-validate')).status, 'ok');
  assert.equal((await ipc('backup-restore')).code, 'RESTORE_DESTINATION_NOT_EMPTY');
  destination = restored;
  const otherFile = join(restored, '.unrelated');
  fs.writeFileSync(otherFile, '既存のファイル');
  assert.equal((await ipc('backup-restore')).code, 'RESTORE_DESTINATION_NOT_EMPTY');
  assert.equal(fs.readFileSync(otherFile, 'utf8'), '既存のファイル');
  fs.unlinkSync(otherFile);
  const otherFolder = join(restored, '.invoice-restore-other');
  fs.mkdirSync(otherFolder);
  assert.equal((await ipc('backup-restore')).code, 'RESTORE_DESTINATION_NOT_EMPTY');
  fs.rmdirSync(otherFolder);

  const copyFile = fs.copyFileSync;
  const injectFile = t.mock.method(fs, 'copyFileSync', (from, to, ...args) => {
    if (!fs.existsSync(otherFile)) fs.writeFileSync(otherFile, '検証後に追加されたファイル');
    return copyFile(from, to, ...args);
  });
  try {
    assert.equal((await ipc('backup-restore')).code, 'RESTORE_DESTINATION_NOT_EMPTY');
  } finally { injectFile.mock.restore(); }
  assert.deepEqual(fs.readdirSync(restored), ['.unrelated']);
  assert.equal(fs.readFileSync(otherFile, 'utf8'), '検証後に追加されたファイル');
  fs.unlinkSync(otherFile);

  const linkFile = fs.linkSync;
  let reachedDatabase = false;
  const rejectDatabase = t.mock.method(fs, 'linkSync', (from, to) => {
    if (to === join(restored, 'invoice.sqlite')) {
      assert.ok(fs.readdirSync(join(restored, 'images', 'cropped')).length);
      reachedDatabase = true;
      throw new Error('配置エラーを模擬');
    }
    return linkFile(from, to);
  });
  try {
    assert.equal((await ipc('backup-restore')).code, 'BACKUP_VALIDATION_FAILED');
  } finally { rejectDatabase.mock.restore(); }
  assert.equal(reachedDatabase, true);
  assert.deepEqual(fs.readdirSync(restored), []);
  assert.equal(journal.hasJob(), false);
  assert.deepEqual(fileHashes(profile), settingsBefore);
  assert.deepEqual(fileHashes(current), currentBefore);
  assert.deepEqual(fileHashes(backup), backupBefore);
});

test('形式2の検証は対象ID・形式・混入レコード・混入画像を拒否する', async t => {
  const { source, backups, current } = tempDirectories(t);
  const data = accountBackupSnapshot();
  const [first, second] = data.areas;
  storage(source).save(data);
  const { directory } = await createStorageBackup(source, backups, first.id);
  const manifestPath = join(directory, 'manifest.json');
  const validManifest = fs.readFileSync(manifestPath, 'utf8');
  const manifest = JSON.parse(validManifest);
  const verify = () => inspectStorageBackup(directory, inspectDatabaseFile);
  const writeManifest = value => fs.writeFileSync(manifestPath, JSON.stringify(value));

  writeManifest({ ...manifest, areaId: second.id });
  await assert.rejects(verify(), { code: 'BACKUP_AREA_MISMATCH' });
  writeManifest({ ...manifest, areaId: undefined });
  await assert.rejects(verify(), { code: 'INVALID_BACKUP_MANIFEST' });
  writeManifest({ ...manifest, schemaVersion: 1 });
  await assert.rejects(verify(), { code: 'SQLITE_UNSUPPORTED_COMMON_VERSION' });
  fs.writeFileSync(manifestPath, validManifest);

  const sourceCheck = await createStorageBackup(source, current, first.id);
  const { data: isolated } = storage(sourceCheck.directory).load();
  storage(sourceCheck.directory).save({
    ...isolated, areas: data.areas, customers: data.customers, businessSettingsByArea: data.businessSettingsByArea
  });
  const database = join(directory, 'invoice.sqlite');
  const original = fs.readFileSync(database);
  fs.copyFileSync(join(sourceCheck.directory, 'invoice.sqlite'), database);
  const images = manifest.files.filter(entry => entry.path !== 'invoice.sqlite');
  writeManifest({ ...manifest, files: [await describeFile(database, 'invoice.sqlite'), ...images] });
  await assert.rejects(verify(), { code: 'BACKUP_AREA_MISMATCH' });

  fs.writeFileSync(database, original);
  const db = new DatabaseSync(database);
  try { db.exec("CREATE TABLE foreign_records (data TEXT); INSERT INTO foreign_records VALUES ('other account')"); } finally { db.close(); }
  writeManifest({ ...manifest, files: [await describeFile(database, 'invoice.sqlite'), ...images] });
  await assert.rejects(verify(), { code: 'BACKUP_SCHEMA_MISMATCH' });
  fs.writeFileSync(database, original);
  fs.writeFileSync(manifestPath, validManifest);

  const paths = new Set(images.map(entry => entry.path));
  const foreignImage = Object.keys(fileHashes(source)).map(path => path.replaceAll('\\', '/'))
    .find(path => path.startsWith('images/cropped/') && !paths.has(path));
  assert.ok(foreignImage);
  fs.copyFileSync(join(source, foreignImage), join(directory, foreignImage));
  await assert.rejects(verify(), { code: 'BACKUP_UNLISTED_ENTRY' });
  writeManifest({ ...manifest, files: [...manifest.files, await describeFile(join(directory, foreignImage), foreignImage)] });
  await assert.rejects(verify(), { code: 'BACKUP_IMAGES_MISMATCH' });
});

test('形式2の画像書き込みやマニフェスト公開の失敗時は元DBと元画像を保持する', async t => {
  const { source, backups, profile } = tempDirectories(t);
  const data = accountBackupSnapshot();
  storage(source).save(data);
  const config = createRestoreLocationSettings(profile, project);
  config.commit({ directory: source }, null);
  const before = fileHashes(source);
  const settings = fileHashes(profile);
  const { directory } = await createStorageBackup(source, backups, data.areas[0].id);
  const priorBackup = fileHashes(directory);
  for (const [method, code] of [['linkSync', 'SQLITE_IMAGE_WRITE_FAILED'], ['renameSync', 'EACCES']]) {
    const fail = t.mock.method(fs, method, () => { throw Object.assign(new Error('test destination failure'), { code: 'EACCES' }); });
    try {
      await assert.rejects(createStorageBackup(source, backups, data.areas[0].id), { code });
    } finally {
      fail.mock.restore();
    }
    assert.equal(fs.readdirSync(backups).length, 1);
    assert.deepEqual(fileHashes(directory), priorBackup);
    assert.deepEqual(fileHashes(source), before);
    assert.deepEqual(fileHashes(profile), settings);
  }
});

test('バックアップ画面とpreloadは形式2の対象IDを渡し、どちらの形式も検証後に復元ボタンを表示する', async () => {
  const areaId = id('area', 2);
  const names = ['backup-settings', 'create-backup-btn', 'select-backup-btn', 'restore-backup-btn', 'backup-settings-status'];
  const elements = new Map(names.map(name => [name, {
    hidden: true, addEventListener(event, listener) { this[event] = listener; }
  }]));
  const window = {};
  const calls = [];
  let summary = { backupFormatVersion: 2, areaId };
  const context = createContext({
    window, document: { getElementById: name => elements.get(name) },
    storageDataSchemaVersion: 2, ACCOUNT_STORAGE_SCHEMA_VERSION: 2, activeManagementAreaId: areaId,
    require: () => ({
      contextBridge: { exposeInMainWorld(name, api) { window[name] = api; } },
      ipcRenderer: { async invoke(channel, ...args) {
        calls.push([channel, ...args]);
        return channel.endsWith('validate')
          ? { status: 'ok', ...summary, createdAt: time, invoiceCount: 1, customerCount: 1, issuerCount: 1 }
          : { status: 'ok', ...summary, directory: 'backup' };
      } }
    })
  });
  for (const path of ['preload.js', 'js/settings/backup-settings.js']) {
    runInContext(fs.readFileSync(join(project, path), 'utf8'), context, { filename: path });
  }
  await elements.get('create-backup-btn').click();
  assert.deepEqual(calls.at(-1), ['invoice-storage:backup-account', areaId]);
  await elements.get('select-backup-btn').click();
  assert.match(elements.get('backup-settings-status').textContent, new RegExp(`形式2.*${areaId}`));
  assert.match(elements.get('backup-settings-status').textContent, /空のフォルダに復元できます/);
  assert.equal(elements.get('restore-backup-btn').hidden, false);

  context.storageDataSchemaVersion = 1;
  summary = { backupFormatVersion: 1 };
  await elements.get('create-backup-btn').click();
  assert.deepEqual(calls.at(-1), ['invoice-storage:backup']);
  await elements.get('select-backup-btn').click();
  assert.match(elements.get('backup-settings-status').textContent, /形式1の全体バックアップ/);
  assert.equal(elements.get('restore-backup-btn').hidden, false);
});

test('印影のmm項目は5〜30の整数を受理し、旧px形式と互換性を保つ', t => {
  const { current } = tempDirectories(t);
  const legacy = snapshot(1);
  legacy.issuers[0].sealDisplayWidth = 56;
  legacy.invoices[0].appState.meta.issuerSealDisplayWidth = 56;
  const store = storage(current);
  store.save(legacy);
  assert.deepEqual(store.load().data, legacy);
  for (const width of [5, 21, 30]) {
    const next = structuredClone(legacy);
    next.issuers[0].sealDisplayWidthMm = width;
    next.invoices[0].appState.meta.issuerSealDisplayWidthMm = width;
    store.save(next);
    assert.deepEqual(store.load().data, next);
  }
  const before = store.load().data;
  for (const width of [4, 31, 5.5, '21', null]) {
    for (const target of ['issuer', 'invoice']) {
      const invalid = structuredClone(before);
      if (target === 'issuer') invalid.issuers[0].sealDisplayWidthMm = width;
      else invalid.invoices[0].appState.meta.issuerSealDisplayWidthMm = width;
      assert.equal(validateStorageData(invalid).valid, false);
      assert.throws(() => store.save(invalid), { code: 'SQLITE_INVALID_COMMON_DATA' });
    }
  }
  assert.deepEqual(store.load().data, before);
});
