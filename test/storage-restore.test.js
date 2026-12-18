'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve, sep } = require('node:path');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { createStorageBackup, inspectStorageBackup } = require('../electron/storage/storage-backup');
const { createRestoreJournal, planStorageRestore } = require('../electron/storage/storage-restore');
const { createSqliteStorage } = require('../electron/storage/sqlite-storage');
const { inspectDatabaseFile, createRestoreLocationSettings, registerStorageLocationIpc } = require('../electron/storage/storage-location');
const { registerStorageIpc } = require('../electron/storage/storage-ipc');
const { validateStorageData } = require('../js/storage/storage-validator');

const dbName = 'invoice.sqlite';
const originalImage = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJesAAAAASUVORK5CYII=';
const restoredImage = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const storage = directory => createSqliteStorage(directory, { validateStorageData });

function data(name, dataUrl) {
  const ownerId = 'owner_' + '1'.repeat(32);
  const areaId = 'area_' + '2'.repeat(32);
  return {
    schemaVersion: 1, owners: [{ id: ownerId }], areas: [{ id: areaId, ownerId }], customers: [], invoices: [],
    issuers: [{ id: 'issuer_' + '3'.repeat(32), areaId, name, bankAccounts: [], logo: { dataUrl } }],
    businessSettings: {}, userEnvironmentSettings: {}
  };
}

function settings(profile) {
  const path = join(profile, 'location.json');
  return {
    read: () => fs.existsSync(path) ? JSON.parse(fs.readFileSync(path, 'utf8')) : null,
    commit(next, expected) {
      assert.deepEqual(this.read(), expected);
      fs.writeFileSync(path, JSON.stringify(next));
    }
  };
}

function directories(root) {
  return Object.fromEntries(['profile', 'source', 'backups', 'current', 'alternate'].map(name => [name, join(root, name)]));
}

async function fixture(t) {
  const temp = fs.realpathSync(tmpdir());
  const root = fs.mkdtempSync(join(temp, 'invoice-復元 test-'));
  t.after(() => {
    assert.ok(resolve(root).startsWith(temp + sep + 'invoice-復元 test-'));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const paths = directories(root);
  for (const path of Object.values(paths)) fs.mkdirSync(path);
  const location = settings(paths.profile);
  location.commit({ directory: paths.current }, null);
  storage(paths.current).save(data('original', originalImage));
  fs.writeFileSync(join(paths.current, 'memo.txt'), 'personal');
  fs.writeFileSync(join(paths.current, 'images', 'personal.txt'), 'personal image note');
  storage(paths.source).save(data('restored', restoredImage));
  const backup = (await createStorageBackup(paths.source, paths.backups)).directory;
  return { root, ...paths, location, backup, checked: await inspectStorageBackup(backup, inspectDatabaseFile) };
}

function snapshot(directory) {
  const files = fs.readdirSync(directory, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile());
  return Object.fromEntries(files.map(entry => {
    const filename = join(entry.parentPath, entry.name);
    return [filename.slice(directory.length + 1), createHash('sha256').update(fs.readFileSync(filename)).digest('hex')];
  }));
}

function stopAfter(method, match) {
  const original = fs[method];
  fs[method] = (...args) => {
    const result = original(...args);
    if (match(...args)) waitForTermination();
    return result;
  };
}

function waitForTermination() {
  fs.writeSync(1, 'terminate now\n');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
}

function killAtCheckpoint(root, backup, phase) {
  return new Promise((done, reject) => {
    const child = spawn(process.execPath, [__filename, '--interrupt', root, backup, phase]);
    let output = '';
    let stderr = '';
    let interrupted = false;
    const timer = setTimeout(() => child.kill(), 10000);
    child.stdout.setEncoding('utf8').on('data', chunk => {
      output += chunk;
      if (!interrupted && output.includes('terminate now\n')) interrupted = child.kill('SIGKILL');
    });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (!interrupted || (code === 0 && !signal)) {
        reject(new Error(`Child did not stop at ${phase} (${code}, ${signal})\n${stderr}`));
      } else done();
    });
  });
}

async function interruptedRestore(root, backup, phase) {
  const { profile, current, alternate, backups } = directories(root);
  const location = settings(profile);
  const journal = createRestoreJournal(profile, location, inspectDatabaseFile);
  const destination = phase === 'settings' ? alternate : current;
  if (phase === 'stage') stopAfter('mkdirSync', path => path.startsWith(join(current, '.invoice-restore-')));
  if (phase === 'image') stopAfter('linkSync', (_, path) => path.startsWith(join(current, 'images') + sep));
  if (phase === 'database') stopAfter('renameSync', (_, path) => path === join(current, dbName));
  if (phase === 'settings') location.commit = waitForTermination;
  if (phase === 'new database') stopAfter('linkSync', (_, path) => path === join(current, dbName));
  if (phase === 'cleanup') {
    assert.equal(await journal.recoverAtStartup(), true);
    stopAfter('rmSync', path => path.startsWith(join(current, '.invoice-restore-')));
    await journal.confirmStartup(true);
    return;
  }
  assert.equal(backups, resolve(backup, '..'));
  const checked = await inspectStorageBackup(backup, inspectDatabaseFile);
  await journal.restore(checked, planStorageRestore(destination, current, backup), location.read(), () => {});
}

function connectIpc({ profile, current }, dialog, recoveryPending = false, onRestoreCompleted = async () => {}) {
  const handlers = new Map();
  const ipcMain = { handle: (name, callback) => handlers.set(name, callback) };
  const pageUrl = 'file:///invoice-test.html';
  const frame = { url: pageUrl };
  const webContents = { mainFrame: frame, executeJavaScript: async () => null };
  const window = { webContents, isDestroyed: () => false };
  const activity = { choosingLocation: false, restoring: false };
  const applicationRoot = resolve(__dirname, '..');
  const restoreLocations = createRestoreLocationSettings(profile, applicationRoot);
  const restoreJournal = createRestoreJournal(profile, restoreLocations, inspectDatabaseFile);
  const sender = { getWindow: () => window, pageUrl, dialog, activity, canUseSavedData: () => true };
  registerStorageIpc(ipcMain, {
    ...sender, startupLocation: current ? { status: 'ok', directory: current } : { status: 'unconfigured' },
    restoreJournal, restoreLocations, recoveryPending, inspectDatabaseFile, onRestoreCompleted
  });
  registerStorageLocationIpc(ipcMain, {
    ...sender, userData: profile, applicationRoot, isRestorePending: restoreJournal.blocksLocationChange
  });
  return (channel, ...args) => handlers.get('invoice-storage' + channel)({ sender: webContents, senderFrame: frame }, ...args);
}

if (process.argv[2] === '--interrupt') {
  interruptedRestore(...process.argv.slice(3)).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
} else {
  const { test } = require('node:test');

  test('上書き成功後も既存ファイルを保持し、起動確認後に退避を削除する', async t => {
    const { profile, current, backup, checked, location } = await fixture(t);
    const before = snapshot(current);
    const journal = createRestoreJournal(profile, location, inspectDatabaseFile);
    await journal.restore(checked, planStorageRestore(current, current, backup), location.read(), () => {});
    assert.equal(storage(current).load().data.issuers[0].name, 'restored');
    assert.equal(location.read().directory, current);
    assert.equal(await journal.recoverAtStartup(), true);
    await journal.confirmStartup(true);
    const after = snapshot(current);
    for (const [path, hash] of Object.entries(before)) {
      if (path !== dbName) assert.equal(after[path], hash);
    }
    assert.equal(journal.hasJob(), false);
    assert.ok(!fs.readdirSync(current).some(path => path.startsWith('.invoice-restore-')));
  });

  test('別フォルダでは既存DBを拒否し、別の場所へ正常復元した場合も元のデータを保持する', async t => {
    const { profile, current, alternate, backup, checked, location } = await fixture(t);
    const before = snapshot(current);
    const other = join(alternate, 'already used');
    fs.mkdirSync(other);
    fs.writeFileSync(join(other, dbName), 'unrelated file');
    assert.throws(() => planStorageRestore(other, current, backup), { code: 'RESTORE_DESTINATION_HAS_DATABASE' });
    const journal = createRestoreJournal(profile, location, inspectDatabaseFile);
    await journal.restore(checked, planStorageRestore(alternate, current, backup), location.read(), () => {});
    assert.deepEqual(location.read(), { directory: alternate, previousDirectory: current });
    assert.equal(await journal.recoverAtStartup(), true);
    await journal.confirmStartup(true);
    assert.equal(storage(alternate).load().data.issuers[0].name, 'restored');
    assert.deepEqual(snapshot(current), before);
    assert.equal(fs.readFileSync(join(other, dbName), 'utf8'), 'unrelated file');
  });

  test('同名の異なる画像がある場合は既存ファイルをすべて保持する', async t => {
    const { profile, current, backup, checked, location } = await fixture(t);
    const image = [...checked.manifest.files.keys()].find(path => path.startsWith('images/'));
    const final = join(current, ...image.split('/'));
    fs.writeFileSync(final, 'existing unrelated content');
    const before = snapshot(current);
    const journal = createRestoreJournal(profile, location, inspectDatabaseFile);
    await assert.rejects(
      journal.restore(checked, planStorageRestore(current, current, backup), location.read(), () => {}),
      { code: 'RESTORE_IMAGE_CONFLICT' }
    );
    assert.deepEqual(snapshot(current), before);
    assert.equal(journal.hasJob(), false);
  });

  test('リンク先のフォルダへの復元は拒否し、リンク先のファイルに触れない', async t => {
    const { root, current, alternate, backup } = await fixture(t);
    const alias = join(root, 'link');
    fs.symlinkSync(alternate, alias, process.platform === 'win32' ? 'junction' : 'dir');
    fs.writeFileSync(join(alternate, 'memo.txt'), 'keep');
    const before = snapshot(alternate);
    assert.throws(() => planStorageRestore(alias, current, backup), { code: 'INVALID_BACKUP_DIRECTORY' });
    assert.deepEqual(snapshot(alternate), before);
  });

  test('別フォルダに復元して設定の保存に失敗すると、今回のファイルだけを撤去する', async t => {
    const { profile, current, alternate, backup, checked, location } = await fixture(t);
    fs.writeFileSync(join(alternate, 'memo.txt'), 'keep');
    const before = snapshot(alternate);
    const failing = { ...location, commit: () => { throw new Error('setting write failed'); } };
    const journal = createRestoreJournal(profile, failing, inspectDatabaseFile);
    await assert.rejects(journal.restore(checked, planStorageRestore(alternate, current, backup), location.read(), () => {}),
      /setting write failed/);
    assert.deepEqual(snapshot(alternate), before);
    assert.equal(location.read().directory, current);
    assert.equal(journal.hasJob(), false);
  });

  for (const phase of ['stage', 'image', 'database', 'new database', 'settings']) {
    test(`プロセスを強制終了した後に復旧する (${phase})`, async t => {
      const { root, profile, current, alternate, backup, location } = await fixture(t);
      if (phase === 'new database') fs.unlinkSync(join(current, dbName));
      const before = snapshot(current);
      await killAtCheckpoint(root, backup, phase);
      const journal = createRestoreJournal(profile, location, inspectDatabaseFile);
      assert.equal(await journal.recoverAtStartup(), false);
      assert.deepEqual(snapshot(current), before);
      assert.deepEqual(snapshot(alternate), {});
      assert.equal(location.read().directory, current);
      assert.equal(journal.hasJob(), false);
      assert.equal(await journal.recoverAtStartup(), false);
    });
  }

  test('再起動時の画面復元が失敗した場合も元のDBと画像に戻す', async t => {
    const { profile, current, backup, checked, location } = await fixture(t);
    const before = snapshot(current);
    const journal = createRestoreJournal(profile, location, inspectDatabaseFile);
    await journal.restore(checked, planStorageRestore(current, current, backup), location.read(), () => {});
    assert.equal(await journal.recoverAtStartup(), true);
    await journal.confirmStartup(false);
    assert.deepEqual(snapshot(current), before);
    assert.equal(journal.hasJob(), false);
  });

  test('後片付け中の中断後は正常復元済みのデータを保持する', async t => {
    const { root, profile, current, backup, checked, location } = await fixture(t);
    const journal = createRestoreJournal(profile, location, inspectDatabaseFile);
    await journal.restore(checked, planStorageRestore(current, current, backup), location.read(), () => {});
    await killAtCheckpoint(root, backup, 'cleanup');
    assert.equal(await journal.recoverAtStartup(), false);
    assert.equal(journal.hasJob(), false);
    assert.equal(storage(current).load().data.issuers[0].name, 'restored');
  });

  test('IPCでバックアップ作成・検証・上書きの取消と実行・再起動後の後片付けを行う', async t => {
    const paths = await fixture(t);
    const { profile, current, backup, backups } = paths;
    const locations = createRestoreLocationSettings(profile, resolve(__dirname, '..'));
    locations.commit({ directory: current }, null);
    let selectedFolder = backups;
    let confirmation;
    let allowOverwrite = false;
    let duringConfirm;
    let queuedSave;
    let completionCalls = 0;
    const dialog = {
      showOpenDialog: async (_, options) => {
        if (selectedFolder === backups) assert.match(options.title, /管理用フォルダの外/);
        return { canceled: false, filePaths: [selectedFolder] };
      },
      showMessageBox: async (_, options) => {
        if (options.type === 'question') {
          assert.ok(options.detail.includes(current));
          assert.equal(options.defaultId, 1);
          return { response: 1 };
        }
        confirmation = options;
        await duringConfirm?.();
        return { response: Number(allowOverwrite) };
      }
    };
    const invoke = connectIpc(paths, dialog, false, async (_, directory) => {
      completionCalls++;
      assert.equal(directory, current);
      assert.equal(storage(current).load().data.issuers[0].name, 'restored');
      assert.equal((await invoke('-location:choose')).code, 'RESTORE_PENDING');
    });
    const initial = await invoke(':startup-load');
    await invoke(':startup-confirm', initial.startupToken, true);
    assert.equal((await invoke(':backup')).status, 'ok');
    selectedFolder = backup;
    assert.equal((await invoke(':backup-validate')).status, 'ok');
    assert.equal((await invoke(':backup-restore')).status, 'canceled');
    assert.equal(completionCalls, 0);
    assert.equal(confirmation.defaultId, 0);
    assert.equal(confirmation.cancelId, 0);
    assert.equal(confirmation.buttons[1], '上書きして復元');
    assert.equal(storage(current).load().data.issuers[0].name, 'original');
    allowOverwrite = true;
    duringConfirm = async () => {
      assert.equal((await invoke('-location:choose')).code, 'RESTORE_PENDING');
      queuedSave = invoke(':save', data('queued', originalImage));
    };
    assert.equal((await invoke(':backup-restore')).overwrite, true);
    assert.equal(completionCalls, 1);
    assert.equal((await queuedSave).code, 'RESTART_REQUIRED');
    assert.equal((await invoke(':save', data('blocked', originalImage))).code, 'RESTART_REQUIRED');
    assert.equal((await invoke('-location:choose')).code, 'RESTORE_PENDING');
    const journal = createRestoreJournal(profile, locations, inspectDatabaseFile);
    const restarted = connectIpc(paths, dialog, await journal.recoverAtStartup());
    const loaded = await restarted(':startup-load');
    assert.equal(loaded.data.issuers[0].name, 'restored');
    assert.equal((await restarted(':startup-confirm', loaded.startupToken, true)).status, 'ok');
    assert.equal(journal.hasJob(), false);
    loaded.data.issuers[0].name = 'saved after restart';
    loaded.data.issuers[0].logo = { imageRef: loaded.data.issuers[0].logo.imageRef };
    assert.equal((await restarted(':save', loaded.data)).status, 'ok');
  });

  test('管理用フォルダ未設定のIPCはフォルダ選択から開始する', async t => {
    const { profile, alternate, backup } = await fixture(t);
    const events = [];
    const selected = [backup, alternate];
    const invoke = connectIpc({ profile }, {
      showOpenDialog: async (_, options) => {
        events.push(options.title);
        return { canceled: false, filePaths: [selected.shift()] };
      },
      showMessageBox: async (_, options) => {
        events.push(options.message);
        assert.equal(options.type, 'warning');
        assert.equal(options.defaultId, 0);
        return { response: 1 };
      }
    });
    assert.equal((await invoke(':backup-validate')).status, 'ok');
    assert.equal((await invoke(':backup-restore')).status, 'ok');
    assert.equal(events[1], '復元するフォルダを選択');
    assert.equal(storage(alternate).load().data.issuers[0].name, 'restored');
  });
}
