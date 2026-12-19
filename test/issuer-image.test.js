'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

// Exercise the actual crop dialog in Electron's renderer. Enable saved-data UI
// in memory for this isolated test; license and storage IPC are tested separately.
async function exerciseCropDialog() {
  function check(condition, message) {
    if (!condition) throw new Error(message);
  }
  async function waitForCrop() {
    for (let i = 0; i < 100; i++) {
      if (document.querySelector('[data-crop-confirm]')) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error('Crop dialog did not open');
  }
  async function inspect(url) {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return {
      width: image.width, height: image.height,
      corner: [...context.getImageData(2, 2, 1, 1).data],
      center: [...context.getImageData(Math.floor(image.width / 2), Math.floor(image.height / 2), 1, 1).data]
    };
  }
  async function upload(role, width, height, white) {
    if (role === 'seal') document.querySelector('[data-seal-width]').value = height > width ? '15' : '21';
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (white) {
      context.fillStyle = '#fff';
      context.fillRect(0, 0, width, height);
    }
    context.fillStyle = '#900';
    context.fillRect(width * .3, height * .3, width * .4, height * .4);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const file = new File([blob], 'fixture.png', { type: 'image/png' });
    const source = await new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(file);
    });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    const input = document.querySelector('[data-image-upload="' + role + '"]');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await waitForCrop();
    document.querySelector('[data-crop-confirm]').click();
    check(!activeCropContext, 'Crop not confirmed');
    const registered = getSelectedIssuer()[role];
    check(registered.sourceDataUrl === source, 'Original bytes changed');
    check(registered.dataUrl.startsWith('data:image/png;base64,'), 'Processed image is not PNG');
    return { registered, actual: await inspect(registered.dataUrl) };
  }

  savedDataEnabled = true;
  openSettingsModal();
  selectSettingsSection('company');
  document.querySelector('[data-issuer-add]').click();
  const results = [];
  for (const [role, w, h, expectedW, expectedH, white] of [
    ['seal', 2000, 2000, 709, 709, false],
    ['seal', 2000, 1000, 709, 355, true],
    ['seal', 1000, 2000, 355, 709, false],
    ['logo', 2000, 500, 750, 188, true],
    ['logo', 1000, 2000, 175, 350, false],
    ['logo', 100, 50, 70, 35, false]
  ]) {
    const { actual } = await upload(role, w, h, white);
    check(actual.width === expectedW && actual.height === expectedH, 'Wrong ' + role + ' dimensions: ' + JSON.stringify(actual));
    check(actual.corner.join(',') === (white ? '255,255,255,255' : '0,0,0,0'), 'Background changed');
    check(actual.center.join(',') === '153,0,0,255', 'Selected image content changed');
    results.push([role, actual.width, actual.height]);
  }

  const issuer = getSelectedIssuer();
  const original = issuer.logo.sourceDataUrl;
  const previous = issuer.logo.dataUrl;
  applyInvoiceIssuerSelection(issuer.id);
  document.querySelector('[data-image-recrop="logo"]').click();
  await waitForCrop();
  const slider = document.querySelector('[data-crop-zoom]');
  slider.value = '100';
  slider.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('[data-crop-confirm]').click();
  check(issuer.logo.sourceDataUrl === original, 'Recrop lost original');
  const recrop = await inspect(issuer.logo.dataUrl);
  check(recrop.width === 100 && recrop.height === 50, 'Recrop did not use original dimensions');
  check(appState.meta.issuerLogo.dataUrl === previous, 'Existing invoice image changed');
  const seal = issuer.seal.dataUrl;
  const width = document.querySelector('[data-seal-width]');
  width.value = '5';
  await confirmIssuerSealWidth(issuer);
  check(issuer.sealDisplayWidthMm === 5 && issuer.seal.dataUrl === seal, 'Display width changed PNG');
  document.querySelector('[data-image-recrop="seal"]').click();
  await waitForCrop();
  document.querySelector('[data-crop-cancel]').click();
  check(issuer.seal.dataUrl === seal, 'Cancel changed image');
  return results;
}

test('Electron issuer crops preserve source, shape, transparency and invoice snapshots', { timeout: 90000 }, t => {
  const directory = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'invoice-crop-test-'));
  t.after(() => {
    assert.equal(fs.realpathSync(directory), directory);
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
  });
  const fixture = path.join(directory, 'renderer.cjs');
  const page = path.resolve(__dirname, '..', 'index.html');
  fs.writeFileSync(fixture, `
    const { app, BrowserWindow } = require('electron');
    app.setPath('userData', ${JSON.stringify(path.join(directory, 'profile'))});
    app.whenReady().then(async () => {
      const win = new BrowserWindow({ show: false });
      win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_details, callback) => callback({cancel: true}));
      await win.loadFile(${JSON.stringify(page)});
      const results = await win.webContents.executeJavaScript(${JSON.stringify('(' + exerciseCropDialog.toString() + ')()')});
      console.log(JSON.stringify(results));
      app.exit(0);
    }).catch(error => { console.error(error); app.exit(1); });
  `);
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const result = spawnSync(require('electron'), [fixture, '--disable-background-networking'], {
    env: environment, encoding: 'utf8', timeout: 60000, windowsHide: true
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.match(result.stdout, /\["seal",709,709\]/);
  assert.match(result.stdout, /\["logo",70,35\]/);
});
