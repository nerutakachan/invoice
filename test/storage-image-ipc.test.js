'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { test } = require('node:test');
const { createSqliteStorage } = require('../electron/storage/sqlite-storage');
const { validateStorageData } = require('../js/storage/storage-validator');
const { createStorageBackup, inspectStorageBackup } = require('../electron/storage/storage-backup');
const { createRestoreJournal } = require('../electron/storage/storage-restore');
const { createRestoreLocationSettings, inspectDatabaseFile } = require('../electron/storage/storage-location');
const { planStorageRestore } = require('../electron/storage/storage-restore');

const project = path.resolve(__dirname, '..');
const storage = directory => createSqliteStorage(directory, { validateStorageData });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const fromUrl = url => Buffer.from(url.split(',')[1], 'base64');

// Run the actual shared screen with its production preload and storage IPC.
// The test supplies only an authorized license status and temporary folder.
async function exerciseImageIpc(restart) {
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  async function waitFor(predicate, label) {
    for (let i = 0; i < 400; i++) {
      if (predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error('Timed out: ' + label);
  }
  async function hashBytes(bytes) {
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
      .map(byte => byte.toString(16).padStart(2, '0')).join('');
  }
  async function upload(role) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1800;
    const context = canvas.getContext('2d');
    const image = context.createImageData(1800, 1800);
    for (let offset = 0; offset < image.data.length; offset += 65536) {
      crypto.getRandomValues(image.data.subarray(offset, offset + 65536));
    }
    for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
    context.putImageData(image, 0, 0);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    check(blob.size >= 9_000_000 && blob.size <= 15_000_000, 'Expected approximately 10 MB: ' + blob.size);
    const originalHash = await hashBytes(await blob.arrayBuffer());
    const input = document.querySelector('[data-image-upload="' + role + '"]');
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], role + '.png', { type: 'image/png' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor(() => activeCropContext, 'crop opens');
    document.querySelector('[data-crop-confirm]').click();
    await waitFor(() => !activeCropContext, 'crop saved');
    const imageRecord = getSelectedIssuer()[role];
    check(imageRecord.imageRef && !imageRecord.sourceDataUrl && imageRecord.dataUrl, 'Original was retained in renderer record');
    const received = await window.electronAPI.images.get(activeManagementAreaId, imageRecord.imageRef, 'original');
    check(received.status === 'ok' && await hashBytes(received.bytes) === originalHash, 'Original bytes changed');
    return { bytes: blob.size, hash: originalHash };
  }

  await waitFor(() => savedDataEnabled && storagePersistenceMode === 'ready', 'startup');
  window.alert = message => { window.testAlert = message; };
  if (!restart) {
    const oldMeta = JSON.stringify(appState.meta);
    window.confirm = () => true;
    openMetaModal();
    document.getElementById('meta-tab-customer').click();
    const name = document.getElementById('meta-client-name');
    name.value = 'IPC 合成取引先';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    const address = document.getElementById('meta-client-address');
    address.value = '合成住所';
    address.dispatchEvent(new Event('input', { bubbles: true }));
    check(!document.getElementById('register-invoice-customer-btn').disabled, 'Registration unavailable');
    await registerInvoiceCustomer();
    const id = getInvoiceEditMeta().customerId;
    check(id && getCustomerById(id)?.address === '合成住所', 'Registration did not link customer');
    check(JSON.stringify(appState.meta) === oldMeta, 'Registration changed invoice');
    await registerInvoiceCustomer();
    check(listCustomers('IPC 合成取引先').length === 1, 'Duplicate registration');
    closeMetaModal();
    check(JSON.stringify(appState.meta) === oldMeta && getCustomerById(id), 'Cancel lost master or changed invoice');
  } else {
    check(listCustomers('IPC 合成取引先').length === 1 && listCustomers('IPC 合成取引先')[0].address === '合成住所', 'Restart lost registered customer');
  }
  openSettingsModal();
  selectSettingsSection('company');
  if (!restart) {
    const formats = document.createElement('canvas');
    formats.width = formats.height = 32;
    for (const mime of ['image/jpeg', 'image/webp']) {
      const blob = await new Promise(resolve => formats.toBlob(resolve, mime));
      const result = await window.electronAPI.images.stage(activeManagementAreaId, { mime, bytes: new Uint8Array(await blob.arrayBuffer()) });
      check(result.status === 'ok', mime + ' rejected: ' + result.message);
    }
    const gif = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), char => char.charCodeAt(0));
    check((await window.electronAPI.images.stage(activeManagementAreaId, { mime: 'image/gif', bytes: gif })).status === 'ok', 'GIF rejected');
    const bmp = new Uint8Array(70);
    const header = new DataView(bmp.buffer);
    bmp.set([66, 77]);
    header.setUint32(2, bmp.length, true);
    header.setUint32(10, 54, true);
    header.setUint32(14, 40, true);
    header.setUint32(18, 2, true);
    header.setUint32(22, 2, true);
    header.setUint16(26, 1, true);
    header.setUint16(28, 24, true);
    header.setUint32(34, 16, true);
    check((await window.electronAPI.images.stage(activeManagementAreaId, { mime: 'image/bmp', bytes: bmp })).status === 'ok', 'BMP rejected');
    document.querySelector('[data-issuer-add]').click();
    check(document.querySelector('[data-seal-width]').value === '21', 'Initial seal width');
    const originalLogo = await upload('logo');
    const originalSeal = await upload('seal');
    await saveIssuerStorageChanges();
    check(!issuerStorageHasChanges(), 'Issuer save failed');
    const issuer = getSelectedIssuer();
    check(issuer.sealDisplayWidthMm === 21, 'Seal crop did not commit mm');
    applyInvoiceIssuerSelection(issuer.id);
    check(appState.meta.issuerSealDisplayWidthMm === 21, 'Invoice did not copy mm');
    closeSettingsModal();
    appState.meta.subject = 'IPC image fixture';
    check(await saveCurrentInvoice(), 'Invoice save failed');
    return { originalLogo, originalSeal, areaId: activeManagementAreaId };
  }

  const issuer = listActiveIssuers()[0];
  check(issuer.logo.imageRef && issuer.seal.imageRef && !issuer.logo.sourceDataUrl && issuer.logo.dataUrl, 'Restart did not restore crop references');
  selectedIssuerId = issuer.id;
  renderCompanySettings();
  const previousLogo = issuer.logo.dataUrl;
  const oldInvoice = listInvoiceRecords()[0];
  check(issuer.sealDisplayWidthMm === 21 && oldInvoice.appState.meta.issuerSealDisplayWidthMm === 21, 'Restart lost mm');
  check(oldInvoice.appState.meta.issuerLogo.dataUrl === previousLogo, 'Saved invoice image different after restart');
  const original = await window.electronAPI.images.get(issuer.areaId, issuer.logo.imageRef, 'original');
  check(original.status === 'ok', 'Original cannot be read');
  document.querySelector('[data-image-recrop="logo"]').click();
  await waitFor(() => activeCropContext, 'recrop opens');
  const slider = document.querySelector('[data-crop-zoom]');
  slider.value = '40';
  slider.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('[data-crop-confirm]').click();
  await waitFor(() => !activeCropContext, 'recrop done');
  check(issuer.logo.dataUrl !== previousLogo, 'Recrop did not change image');
  check(oldInvoice.appState.meta.issuerLogo.dataUrl === previousLogo, 'Historical invoice image changed');
  const after = await window.electronAPI.images.get(issuer.areaId, issuer.logo.imageRef, 'original');
  check(after.status === 'ok' && await hashBytes(after.bytes) === await hashBytes(original.bytes), 'Recrop replaced original');
  const sealReference = issuer.seal.imageRef;
  const sealData = issuer.seal.dataUrl;
  document.querySelector('[data-seal-width]').value = '30';
  await confirmIssuerSealWidth(issuer);
  check(issuer.sealDisplayWidthMm === 30 && issuer.seal.imageRef === sealReference && issuer.seal.dataUrl === sealData, 'Width changed image reference');
  check(oldInvoice.appState.meta.issuerSealDisplayWidthMm === 21, 'Master width changed historical invoice');
  await saveIssuerStorageChanges();
  check(!issuerStorageHasChanges(), 'Recrop did not save');

  const before = issuer.logo.imageRef;
  const forbidden = await window.electronAPI.images.get('area_' + 'f'.repeat(32), before, 'original');
  check(forbidden.status === 'error', 'Cross-area image get succeeded');
  const bogus = await window.electronAPI.images.get(issuer.areaId, '../../invoice.sqlite', 'cropped');
  check(bogus.status === 'error', 'Path reference accepted');
  const invalid = await window.electronAPI.images.stage(issuer.areaId, { mime: 'image/png', bytes: new Uint8Array([1, 2, 3]) });
  check(invalid.status === 'error', 'Invalid image accepted');
  const huge = new Uint8Array(24);
  huge.set([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,1,0,0,0,1,0,0]);
  check((await window.electronAPI.images.stage(issuer.areaId, { mime: 'image/png', bytes: huge })).status === 'error', 'Huge dimensions accepted');
  const corrupt = storageImageReferencesForSave(buildStorageDataForSave().data);
  corrupt.issuers[0].logo.imageRef = 'not-issued';
  check((await window.electronAPI.storage.save(corrupt)).status === 'error', 'Invalid reference saved');
  check(issuer.logo.imageRef === before && listInvoiceRecords()[0].appState.meta.issuerLogo.dataUrl === previousLogo, 'Failed save changed editor');
  closeSettingsModal();
  openInvoiceRecord(oldInvoice.id);
  check(appState.meta.issuerLogo.dataUrl === previousLogo, 'Historical invoice did not open');
  return { originalHash: await hashBytes(after.bytes), areaId: activeManagementAreaId };
}

test('binary image IPC handles two 10 MB originals, restart, recrop, history and backup', { timeout: 180000 }, async t => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'invoice-image-ipc-'));
  t.after(() => {
    assert.equal(fs.realpathSync(root), root);
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  });
  const directory = path.join(root, 'storage');
  fs.mkdirSync(directory);
  const profile = path.join(root, 'profile');
  const fixture = path.join(root, 'app.cjs');
  const page = path.join(project, 'index.html');
  fs.writeFileSync(fixture, `
    const { app, BrowserWindow, ipcMain, nativeImage } = require('electron');
    const { pathToFileURL } = require('node:url');
    const { registerStorageIpc } = require(${JSON.stringify(path.join(project, 'electron/storage/storage-ipc.js'))});
    const { createElectronImageDecoder } = require(${JSON.stringify(path.join(project, 'electron/storage/image-ipc.js'))});
    const { inspectDatabaseFile } = require(${JSON.stringify(path.join(project, 'electron/storage/storage-location.js'))});
    app.setPath('userData', ${JSON.stringify(profile)});
    app.whenReady().then(async () => {
      const win = new BrowserWindow({ show: false, webPreferences: { preload: ${JSON.stringify(path.join(project, 'preload.js'))} } });
      win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*','https://*/*'] }, (_, callback) => callback({cancel:true}));
      const saves = [], stages = [];
      const instrumented = { handle(channel, fn) { ipcMain.handle(channel, (event, ...args) => {
        if (channel === 'invoice-storage:save') {
          const json = JSON.stringify(args[0]);
          if (json.includes('data:image/')) throw new Error('Image sent in ordinary save');
          saves.push(Buffer.byteLength(json));
        }
        if (channel === 'invoice-storage:image-stage') stages.push(args[1].bytes.byteLength);
        return fn(event, ...args);
      }); } };
      ipcMain.handle('invoice-license:status', () => true);
      registerStorageIpc(instrumented, { getWindow:()=>win, pageUrl:pathToFileURL(${JSON.stringify(page)}).href,
        canUseSavedData:()=>true, startupLocation:{status:'ok',directory:${JSON.stringify(directory)}},
        inspectDatabaseFile, activity:{}, decodeImage:createElectronImageDecoder(nativeImage, BrowserWindow, app.getPath('temp')) });
      await win.loadFile(${JSON.stringify(page)});
      const result = await win.webContents.executeJavaScript(${JSON.stringify('(' + exerciseImageIpc.toString() + ')')} + '(' + (process.argv.includes('--restart')) + ')');
      console.log('RESULT:' + JSON.stringify({result,saves,stages}));
      app.exit(0);
    }).catch(error => { console.error(error); app.exit(1); });
  `);
  function boot(restart = false) {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const run = spawnSync(require('electron'), [fixture, '--disable-background-networking', ...(restart ? ['--restart'] : [])], {
      env, encoding: 'utf8', timeout: 80000, windowsHide: true
    });
    assert.ifError(run.error);
    assert.equal(run.status, 0, run.stderr + run.stdout);
    return JSON.parse(run.stdout.match(/^RESULT:(.+)$/m)[1]);
  }
  const first = boot();
  assert.equal(first.stages.length, 6);
  assert.ok(first.stages.slice(-2).every(bytes => bytes >= 9_000_000));
  t.diagnostic('Original PNG bytes: ' + first.stages.slice(-2).join(', ') + '; ordinary save bytes: ' + first.saves.join(', '));
  assert.ok(first.saves.length >= 2 && first.saves.every(bytes => bytes < 16 * 1024 * 1024));
  const before = storage(directory).load().data;
  assert.equal(hash(fromUrl(before.issuers[0].logo.sourceDataUrl)), first.result.originalLogo.hash);
  assert.equal(hash(fromUrl(before.issuers[0].seal.sourceDataUrl)), first.result.originalSeal.hash);
  const second = boot(true);
  assert.equal(second.result.originalHash, first.result.originalLogo.hash);
  const after = storage(directory).load().data;
  assert.equal(after.invoices[0].appState.meta.issuerLogo.dataUrl, before.invoices[0].appState.meta.issuerLogo.dataUrl);
  assert.equal(after.issuers[0].sealDisplayWidthMm, 30);
  assert.equal(after.invoices[0].appState.meta.issuerSealDisplayWidthMm, 21);
  assert.deepEqual(after.issuers[0].seal, before.issuers[0].seal);
  assert.notEqual(after.issuers[0].logo.dataUrl, before.issuers[0].logo.dataUrl);
  assert.equal(after.issuers[0].logo.sourceDataUrl, before.issuers[0].logo.sourceDataUrl);
  assert.equal(fs.readdirSync(path.join(directory, 'images', 'originals')).length, 2);

  const backups = path.join(root, 'backups');
  const restored = path.join(root, 'restored');
  fs.mkdirSync(backups);
  fs.mkdirSync(restored);
  const backup = await createStorageBackup(directory, backups, after.schemaVersion === 2 ? after.areas[0].id : undefined);
  const checked = await inspectStorageBackup(backup.directory, inspectDatabaseFile);
  const locations = createRestoreLocationSettings(profile, project);
  const journal = createRestoreJournal(profile, locations, inspectDatabaseFile);
  await journal.restore(checked, planStorageRestore(restored, null, backup.directory, { emptyOnly: after.schemaVersion === 2 }), null, () => {});
  assert.equal(await journal.recoverAtStartup(), true);
  assert.deepEqual(storage(restored).load().data, after);
  await journal.confirmStartup(true);
});
