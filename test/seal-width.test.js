'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { sealLayoutScenario, sealLayoutGeometry, compareSealLayout } = require('../cloud-auth-qa/seal-layout-fixture.cjs');

// Actual Electron renderer, Canvas, layout and PDF. Saved-data access and the
// native print dialog are simulated here; durable IPC is covered separately.
async function exerciseSealWidths(restarted) {
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  async function waitFor(predicate, label) {
    for (let attempt = 0; attempt < 200; attempt++) {
      if (predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error('Timed out: ' + label);
  }
  await waitFor(() => typeof appState !== 'undefined' && typeof desktopSealWidthPreference !== 'undefined', 'initialization');
  savedDataEnabled = true;
  window.electronAPI = { storage: {}, print() { window.printCalls++; } };
  window.printCalls = 0;
  window.alert = message => { window.lastAlert = message; };
  for (const element of document.querySelectorAll('[data-saved-data-visible]')) element.hidden = false;
  openSettingsModal();
  selectSettingsSection('company');
  document.querySelector('[data-issuer-add]').click();
  const masterWidth = () => document.querySelector('[data-seal-width]');
  const widthStatus = () => document.querySelector('[data-seal-width-status]').textContent;
  check(masterWidth().value === (restarted ? '15' : '21'), 'Initial or remembered width incorrect');
  if (restarted) return { remembered: Number(masterWidth().value) };
  const getItem = Storage.prototype.getItem;
  const setItem = Storage.prototype.setItem;
  try {
    Storage.prototype.getItem = Storage.prototype.setItem = () => { throw new Error('Storage unavailable'); };
    const preference = createSealWidthPreference('synthetic-unavailable');
    check(preference.get() === 21, 'Unavailable storage initial width incorrect');
    preference.set(30);
    preference.set(31);
    check(preference.get() === 30, 'Unavailable storage fallback or validation incorrect');
  } finally {
    Storage.prototype.getItem = getItem;
    Storage.prototype.setItem = setItem;
  }

  async function upload(w, h, width, accept) {
    masterWidth().value = String(width);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#900';
    ctx.fillRect(w * .3, h * .3, w * .4, h * .4);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const data = new DataTransfer();
    data.items.add(new File([blob], 'seal.png', { type: 'image/png' }));
    const file = document.querySelector('[data-image-upload="seal"]');
    file.files = data.files;
    file.dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor(() => activeCropContext, 'crop opens');
    document.querySelector('[data-crop-confirm]').click();
    if (accept) await waitFor(() => !activeCropContext, 'crop confirmed');
    else {
      check(document.querySelector('[data-crop-error]').textContent.includes('高さは30mmまで'), 'Height warning missing');
      document.querySelector('[data-crop-cancel]').click();
    }
  }
  const issuer = getSelectedIssuer();
  await upload(350, 700, 21, false);
  check(!issuer.seal && desktopSealWidthPreference.get() === 21, 'Rejected crop changed data');
  await upload(350, 700, 15, true);
  const tall = { ...issuer.seal };
  check(issuer.sealDisplayWidthMm === 15 && desktopSealWidthPreference.get() === 15, 'Valid height was not confirmed');
  for (const value of ['4', '31', '5.5', '', '16', '30']) {
    masterWidth().value = value;
    await confirmIssuerSealWidth(issuer);
    check(widthStatus().includes('5〜30mm') || widthStatus().includes('高さは30mmまで'), 'Invalid width not reported: ' + value);
    check(issuer.sealDisplayWidthMm === 15 && desktopSealWidthPreference.get() === 15 && issuer.seal.dataUrl === tall.dataUrl, 'Invalid width changed state');
  }
  masterWidth().value = '5';
  await confirmIssuerSealWidth(issuer);
  check(issuer.sealDisplayWidthMm === 5 && issuer.seal.dataUrl === tall.dataUrl && issuer.seal.sourceDataUrl === tall.sourceDataUrl, 'Width changed tall image');

  await upload(1200, 1200, 21, true);
  const square = { ...issuer.seal };
  const original = new Image();
  original.src = square.sourceDataUrl;
  await original.decode();
  const processed = new Image();
  processed.src = square.dataUrl;
  await processed.decode();
  check(original.naturalWidth === 1200 && processed.naturalWidth === 709 && processed.naturalHeight === 709, 'Source/crop resolution incorrect');

  async function geometry(width) {
    await waitForInvoicePagination();
    const image = document.querySelector('#paper-frame .doc-issuer-seal');
    check(image, 'Seal not rendered');
    const style = getComputedStyle(image);
    check(Math.abs(parseFloat(style.width) - width) < .15 && Math.abs(parseFloat(style.height) - width) < .15, 'Incorrect physical dimension: ' + style.width);
    check(style.mixBlendMode === 'multiply' && style.opacity === '1', 'Blend mode changed');
  }
  for (const width of [5, 21, 30]) {
    masterWidth().value = String(width);
    await confirmIssuerSealWidth(issuer);
    check(issuer.sealDisplayWidthMm === width && issuer.seal.dataUrl === square.dataUrl && issuer.seal.sourceDataUrl === square.sourceDataUrl, 'Width changed square crop');
    applyInvoiceIssuerSelection(issuer.id);
    check(appState.meta.issuerSealDisplayWidthMm === width, 'Invoice width did not follow master');
    await geometry(width * 96 / 25.4);
  }
  const validMeta = cloneStateValue(appState.meta);

  // A stored legacy px invoice stays px until the user confirms an mm width.
  const legacy = createIssuerRecord();
  legacy.seal = { ...square };
  legacy.sealDisplayWidth = 56;
  companyIssuers.push(legacy);
  selectedIssuerId = legacy.id;
  renderCompanySettings();
  check(masterWidth().value === '15' && !Object.hasOwn(legacy, 'sealDisplayWidthMm'), 'Legacy master initial width changed');
  applyInvoiceIssuerSelection(legacy.id);
  check(appState.meta.issuerSealDisplayWidth === 56 && !Object.hasOwn(appState.meta, 'issuerSealDisplayWidthMm'), 'Legacy invoice width not preserved');
  await geometry(56);
  const history = saveInvoiceRecord(null, cloneInvoiceState(appState));
  closeSettingsModal();
  openMetaModal();
  document.getElementById('meta-tab-issuer').click();
  const invoiceWidth = document.getElementById('meta-issuer-seal-width-mm');
  check(invoiceWidth.value === '15', 'Legacy invoice input width wrong');
  invoiceWidth.value = '21';
  await confirmInvoiceSealWidth();
  check(getInvoiceEditMeta().issuerSealDisplayWidthMm === 21 && !Object.hasOwn(legacy, 'sealDisplayWidthMm'), 'Invoice width modified master');
  check(getInvoiceRecord(history.id).appState.meta.issuerSealDisplayWidth === 56 &&
    !Object.hasOwn(getInvoiceRecord(history.id).appState.meta, 'issuerSealDisplayWidthMm'), 'Historical invoice was changed');
  saveAndCloseMetaModal();
  openSettingsModal();
  selectSettingsSection('company');
  selectedIssuerId = issuer.id;
  renderCompanySettings();
  check(masterWidth().value === '30' && desktopSealWidthPreference.get() === 21, 'Saved mm did not take precedence over preference');
  closeSettingsModal();

  // An existing out-of-bounds snapshot must remain intact, with print protection.
  appState.meta = { ...cloneStateValue(validMeta), issuerSeal: tall, issuerSealDisplayWidthMm: 30 };
  paginateAndRenderInvoice();
  await waitForInvoicePagination();
  check(document.querySelector('#paper-frame .doc-invalid-seal') && !document.querySelector('#paper-frame .doc-issuer-seal'), 'Invalid saved image not warned');
  const invalidMeta = cloneStateValue(appState.meta);
  await printInvoice();
  check(window.printCalls === 0 && window.lastAlert.includes('高さは30mmまで'), 'Invalid print was not stopped');
  check(JSON.stringify(appState.meta) === JSON.stringify(invalidMeta), 'Print protection changed data');
  openMetaModal();
  document.getElementById('meta-tab-issuer').click();
  document.getElementById('meta-issuer-seal-width-mm').value = '15';
  await confirmInvoiceSealWidth();
  check(getInvoiceEditMeta().issuerSealDisplayWidthMm === 15 && getInvoiceEditMeta().issuerSeal.dataUrl === tall.dataUrl, 'Correction altered snapshot image');
  saveAndCloseMetaModal();
  check(desktopSealWidthPreference.get() === 15, 'Final remembered width incorrect');

  window.prepareSealPdf = async (paper, invalid) => {
    appState.meta = cloneStateValue(invalid ? invalidMeta : validMeta);
    setPaperSize(paper);
    paginateAndRenderInvoice();
    await waitForInvoicePagination();
    if (!invalid) {
      await geometry(30 * 96 / 25.4);
      const image = document.querySelector('#paper-frame .doc-issuer-seal');
      const r = image.getBoundingClientRect();
      const p = image.closest('.paper-sheet').getBoundingClientRect();
      check(r.left >= p.left && r.right <= p.right + 1 && r.top >= p.top && r.bottom <= p.bottom + 1, 'Image outside the sheet');
      await printInvoice();
      check(window.printCalls > 0, 'Valid app print not dispatched');
    }
    window.dispatchEvent(new Event('beforeprint'));
    const blocked = document.body.classList.contains('qa-invalid-seal-print');
    window.dispatchEvent(new Event('afterprint'));
    check(blocked === invalid, 'Direct-print protection incorrect');
  };
  return { remembered: 15 };
}

test('Electron seal mm dimensions, height protection, legacy snapshots and preference persist with A4/B5 PDF', { timeout: 150000 }, t => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'invoice-seal-mm-'));
  t.after(() => {
    assert.equal(fs.realpathSync(root), root);
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  });
  const fixture = path.join(root, 'renderer.cjs');
  const page = path.resolve(__dirname, '..', 'index.html');
  fs.writeFileSync(fixture, `
    const {app, BrowserWindow} = require('electron');
    const assert = require('node:assert/strict');
    app.setPath('userData', ${JSON.stringify(path.join(root, 'profile'))});
    app.whenReady().then(async () => {
      const win = new BrowserWindow({show:false, webPreferences:{backgroundThrottling:false}});
      win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']}, (_,cb)=>cb({cancel:true}));
      await win.loadFile(${JSON.stringify(page)});
      const restarted = process.argv.includes('--restart');
      const result = await win.webContents.executeJavaScript(${JSON.stringify('(' + exerciseSealWidths.toString() + ')')} + '(' + restarted + ')');
      if (!restarted) {
        for (const paper of ['A4','B5']) {
          await win.webContents.executeJavaScript('prepareSealPdf(' + JSON.stringify(paper) + ', false)');
          const pdf = await win.webContents.printToPDF({printBackground:true,preferCSSPageSize:true});
          assert.ok(pdf.subarray(0,4).equals(Buffer.from('%PDF')) && pdf.includes(Buffer.from('/Subtype /Image')));
        }
        await win.webContents.executeJavaScript('prepareSealPdf("A4", true)');
        const blocked = await win.webContents.printToPDF({printBackground:true,preferCSSPageSize:true});
        assert.ok(blocked.subarray(0,4).equals(Buffer.from('%PDF')));
        assert.equal(blocked.includes(Buffer.from('/Subtype /Image')),false);
        const artifactDir = process.env.INVOICE_LAYOUT_ARTIFACT_DIR;
        if (artifactDir) {
          const fs = require('node:fs');
          const path = require('node:path');
          const wc = win.webContents;
          await wc.executeJavaScript('window.sealLayoutGeometry = ' + ${JSON.stringify(sealLayoutGeometry.toString())} + '; window.sealLayoutScenario = ' + ${JSON.stringify(sealLayoutScenario.toString())} + '; void 0');
          for (const paper of ['A4','B5']) {
            const run = () => wc.executeJavaScript('sealLayoutScenario('+JSON.stringify({paper,variant:'30'})+')');
            const exportPdf = async name => {
              const pdf = await wc.printToPDF({printBackground:true,preferCSSPageSize:true});
              fs.writeFileSync(path.join(artifactDir,name+'.pdf'),pdf);
            };
            await run();
            await exportPdf('electron-after-'+paper+'-30');
            if (process.env.INVOICE_LAYOUT_BASELINE_CSS) {
              const key = await wc.insertCSS(fs.readFileSync(process.env.INVOICE_LAYOUT_BASELINE_CSS,'utf8'));
              await run();
              await exportPdf('electron-before-'+paper+'-30');
              await wc.removeInsertedCSS(key);
            }
          }
        }
      }
      await win.webContents.session.flushStorageData();
      console.log('RESULT:' + JSON.stringify(result));
      app.exit(0);
    }).catch(error=>{console.error(error);app.exit(1);});
  `);
  function boot(restart) {
    const environment = { ...process.env };
    delete environment.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [fixture, '--disable-background-networking', ...(restart ? ['--restart'] : [])], {
      env: environment, encoding: 'utf8', timeout: 70000, windowsHide: true
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    return JSON.parse(result.stdout.match(/^RESULT:(.+)$/m)[1]);
  }
  assert.equal(boot(false).remembered, 15);
  assert.equal(boot(true).remembered, 15);
});

test('Electron issuer overlay preserves invoice geometry and page breaks at all seal sizes', { timeout: 150000 }, t => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'invoice-layout-'));
  t.after(() => {
    assert.equal(fs.realpathSync(root), root);
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  });
  const artifactDir = process.env.INVOICE_LAYOUT_ARTIFACT_DIR;
  const fixture = path.join(root, 'layout.cjs');
  const page = path.resolve(__dirname, '..', 'index.html');
  fs.writeFileSync(fixture, `
    const {app, BrowserWindow} = require('electron');
    const fs = require('node:fs');
    const path = require('node:path');
    app.setPath('userData', ${JSON.stringify(path.join(root, 'profile'))});
    app.whenReady().then(async () => {
      const win = new BrowserWindow({show:false, width:1440, height:1000, webPreferences:{backgroundThrottling:false}});
      win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']}, (_,cb)=>cb({cancel:true}));
      await win.loadFile(${JSON.stringify(page)});
      const wc = win.webContents;
      await wc.executeJavaScript('window.electronAPI = {storage:{}}; window.sealLayoutGeometry = ' + ${JSON.stringify(sealLayoutGeometry.toString())} + '; window.sealLayoutScenario = ' + ${JSON.stringify(sealLayoutScenario.toString())} + '; void 0');
      const artifacts = ${JSON.stringify(artifactDir || null)};
      const results = [];
      wc.debugger.attach('1.3');
      const run = scenario => wc.executeJavaScript('sealLayoutScenario(' + JSON.stringify(scenario) + ')');
      for (const paper of ['A4','B5']) {
        for (const options of [{}, {long:true,logo:true}, {count:80,logo:true}, {emptyRepresentative:true}]) {
          const name = options.emptyRepresentative ? 'empty-representative' : options.count ? 'multiple' : options.long ? 'long-logo' : 'standard';
          const noSeal = await run({paper, variant:'none', ...options});
          for (const variant of ['5','21','30','tall','wide','legacy']) {
            const screen = await run({paper,variant,...options});
            await wc.debugger.sendCommand('Emulation.setEmulatedMedia',{media:'print'});
            const print = await wc.executeJavaScript('sealLayoutGeometry()');
            await wc.debugger.sendCommand('Emulation.setEmulatedMedia',{media:''});
            results.push({paper,name,variant,noSeal,screen,print});
          }
        }
      }
      if (artifacts) fs.writeFileSync(path.join(artifacts,'geometry.json'),JSON.stringify(results,null,2));
      console.log('RESULT:'+JSON.stringify(results));
      app.exit(0);
    }).catch(error=>{console.error(error);app.exit(1);});
  `);
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const result = spawnSync(require('electron'), [fixture, '--disable-background-networking'], { env: environment, encoding: 'utf8', timeout: 135000, maxBuffer: 8 * 1024 * 1024, windowsHide: true });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr + result.stdout.slice(0, 500));
  const cases = JSON.parse(result.stdout.match(/^RESULT:(.+)$/m)[1]);
  assert.equal(cases.length, 48);
  const issues = cases.flatMap(({ paper, name, variant, noSeal, screen, print }) => {
    const failures = compareSealLayout(noSeal, screen, variant);
    const printIssues = compareSealLayout(screen, print, variant);
    if (screen.seal && print.seal && ['x','y'].some(key => Math.abs(screen.seal[key]-print.seal[key])>1)) printIssues.push('印影の印刷位置が変化');
    return [...failures, ...printIssues.map(message => '印刷: '+message)].map(message => `${paper}/${name}/${variant}: ${message}`);
  });
  assert.equal(issues.length, 0, issues.join('\n'));
});
