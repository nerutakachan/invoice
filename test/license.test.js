'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { generateKeyPairSync, sign } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { createRequire } = require('node:module');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setImmediate } = require('node:timers/promises');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');
const { runInNewContext } = require('node:vm');
const { registerLicenseIpc } = require('../electron/license/license-ipc');
const { createRestoreLocationSettings } = require('../electron/storage/storage-location');
const { createSqliteStorage } = require('../electron/storage/sqlite-storage');
const { validateStorageData } = require('../js/storage/storage-validator');

const project = join(__dirname, '..');
const mainFile = join(project, 'main.js');
const pageUrl = pathToFileURL(join(project, 'index.html')).href;

function fixture(t) {
  const root = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), 'invoice-license-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const profile = join(root, 'profile');
  fs.mkdirSync(profile);
  const pair = generateKeyPairSync('ed25519');
  const publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' });
  return {
    root, profile, publicKey, installed: join(profile, 'license', 'license.json'),
    signedFile(name, claims = {}) {
      const payload = Buffer.from(JSON.stringify({
        formatVersion: 1, productId: 'com.nerutakachan.invoice', licenseId: name, ...claims
      }));
      const file = join(root, `${name}.json`);
      fs.writeFileSync(file, JSON.stringify({
        payload: payload.toString('base64url'),
        signature: sign(null, payload, pair.privateKey).toString('base64url')
      }));
      return file;
    }
  };
}

async function boot({ profile, publicKey }) {
  const handlers = new Map();
  const ipcRenderer = new EventEmitter();
  const frame = { url: pageUrl };
  const notices = [];
  const html = fs.readFileSync(join(project, 'index.html'), 'utf8');
  const nodes = new Map([['header-license-status', { hidden: /id="header-license-status" hidden/.test(html) }]]);
  let selected;
  let menu;
  let startup;
  const online = () => assert.fail('License activation must not access the network.');
  const window = { addEventListener() {} };
  const webContents = new EventEmitter();
  webContents.mainFrame = frame;
  webContents.send = (channel, ...args) => ipcRenderer.emit(channel, {}, ...args);
  const invoke = (channel, ...args) =>
    handlers.get(channel)({ sender: webContents, senderFrame: frame }, ...args);
  ipcRenderer.invoke = async (...args) => invoke(...args);

  const electron = {
    app: {
      requestSingleInstanceLock: () => true,
      whenReady: () => ({ then(callback) { startup = callback(); } }),
      getPath: () => profile,
      on() {}
    },
    BrowserWindow: class extends EventEmitter {
      constructor() { super(); this.webContents = webContents; }
      isDestroyed() { return false; }
      loadFile(filename) { assert.equal(pathToFileURL(filename).href, pageUrl); }
    },
    Menu: { buildFromTemplate: template => template, setApplicationMenu: template => { menu = template; } },
    ipcMain: { handle: (name, handler) => handlers.set(name, handler), on() {} },
    dialog: {
      async showOpenDialog(_, options) {
        assert.equal(options.title, 'ライセンスファイルを選択');
        return { canceled: false, filePaths: [selected] };
      },
      async showMessageBox(_, options) { notices.push(options); }
    },
    ipcRenderer,
    contextBridge: { exposeInMainWorld: (name, api) => { window[name] = api; } }
  };

  const load = (file, context) => runInNewContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  const mainRequire = createRequire(mainFile);
  load(mainFile, {
    __dirname: project, process: { env: {}, platform: 'win32' }, console, fetch: online,
    require(name) {
      if (name === 'electron') return electron;
      if (name === './electron/license/license-ipc') {
        return { registerLicenseIpc: (ipc, options) => registerLicenseIpc(ipc, { ...options, publicKey }) };
      }
      return mainRequire(name);
    }
  });
  await startup;
  const renderer = {
    window, fetch: online, require: () => electron,
    document: {
      getElementById(id) {
        if (!nodes.has(id)) nodes.set(id, { hidden: true, addEventListener() {}, replaceChildren() {} });
        return nodes.get(id);
      },
      createElement: () => ({ append() {} })
    }
  };
  load(join(project, 'preload.js'), renderer);
  load(join(project, 'js', 'settings', 'account-menu.js'), renderer);
  await setImmediate();

  return {
    invoke,
    get purchasedVisible() { return !nodes.get('header-license-status').hidden; },
    get loginStatus() { return nodes.get('header-account-status').textContent; },
    async chooseLicense(file) {
      selected = file;
      const toolMenu = menu.find(item => item.label === 'ツール');
      await toolMenu.submenu.find(item => item.label === 'ライセンスを取り込む…').click();
      await setImmediate();
      return notices.at(-1);
    }
  };
}

test('オフラインで有効なライセンスを取り込み、未ログインのまま再起動後も購入済みと表示する', async t => {
  const env = fixture(t);
  const session = await boot(env);
  assert.equal(session.purchasedVisible, false);
  assert.equal(session.loginStatus, '未ログイン');
  const valid = env.signedFile('valid');
  assert.equal((await session.chooseLicense(valid)).type, 'info');
  assert.equal(session.purchasedVisible, true);
  assert.equal(session.loginStatus, '未ログイン');
  assert.deepEqual(fs.readFileSync(env.installed), fs.readFileSync(valid));

  const restarted = await boot(env);
  assert.equal(restarted.purchasedVisible, true);
  assert.equal(restarted.loginStatus, '未ログイン');
  assert.equal(fs.existsSync(join(env.profile, 'storage-location.json')), false);

  fs.writeFileSync(env.installed, '{}');
  assert.equal((await boot(env)).purchasedVisible, false);
});

test('改変ファイルと保存失敗で有効なライセンス、管理用フォルダ設定、請求書データを保持する', async t => {
  const env = fixture(t);
  const directory = join(env.root, 'synthetic-storage');
  fs.mkdirSync(directory);
  const locations = createRestoreLocationSettings(env.profile, project);
  locations.commit({ directory }, null);
  const owner = { id: 'owner_00000000000000000000000000000001' };
  const area = { id: 'area_00000000000000000000000000000001', ownerId: owner.id };
  createSqliteStorage(directory, { validateStorageData }).save({
    schemaVersion: 2, owners: [owner], areas: [area], customers: [], issuers: [], businessSettingsByArea: {},
    userEnvironmentSettings: { lastManagementAreaId: area.id },
    invoices: [{
      id: 'inv_00000000000000000000000000000001', areaId: area.id,
      createdAt: '2026-12-13T00:00:00.000Z', updatedAt: '2026-12-13T00:00:00.000Z',
      appState: { items: [], meta: { subject: '保存済み請求書' } }
    }]
  });
  const session = await boot(env);
  const valid = env.signedFile('original');
  assert.equal((await session.chooseLicense(valid)).type, 'info');
  const files = [env.installed, join(env.profile, 'storage-location.json'), join(directory, 'invoice.sqlite')];
  const before = files.map(file => fs.readFileSync(file));

  const tampered = env.signedFile('tampered');
  const envelope = JSON.parse(fs.readFileSync(tampered, 'utf8'));
  const payload = JSON.parse(Buffer.from(envelope.payload, 'base64url').toString('utf8'));
  payload.licenseId = 'changed after signing';
  envelope.payload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  fs.writeFileSync(tampered, JSON.stringify(envelope));
  assert.match((await session.chooseLicense(tampered)).message, /検証できません/);
  assert.match((await session.chooseLicense(env.signedFile('another-product', { productId: 'other' }))).message, /検証できません/);
  assert.match((await session.chooseLicense(env.signedFile('another-format', { formatVersion: 2 }))).message, /検証できません/);

  const replacement = env.signedFile('replacement');
  const originalRename = fs.renameSync;
  const failedRename = t.mock.method(fs, 'renameSync', (oldPath, newPath) => {
    if (newPath === env.installed) throw new Error('Simulated license write failure');
    originalRename(oldPath, newPath);
  });
  try {
    assert.match((await session.chooseLicense(replacement)).message, /保存できませんでした/);
  } finally { failedRename.mock.restore(); }
  assert.deepEqual(fs.readdirSync(join(env.profile, 'license')), ['license.json']);
  assert.equal(session.purchasedVisible, true);
  assert.deepEqual(files.map(file => fs.readFileSync(file)), before);

  const restarted = await boot(env);
  assert.equal(restarted.purchasedVisible, true);
  const loaded = await restarted.invoke('invoice-storage:startup-load');
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.data.invoices[0].appState.meta.subject, '保存済み請求書');
  assert.equal(locations.read().directory, directory);
});
