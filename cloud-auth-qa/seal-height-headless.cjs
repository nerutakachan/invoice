'use strict';

// Local browser regression for the QA seal editor. Set INVOICE_QA_CHROME to a Chromium executable.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { test } = require('node:test');
const { sealLayoutScenario, sealLayoutGeometry, compareSealLayout } = require('./seal-layout-fixture.cjs');
const { waitFor, connect } = require('./browser-cdp.cjs');

const repo = path.join(__dirname, '..');
const prefix = '/invoice-cloud-auth-qa/';
const storageKey = 'invoice-cloud-auth-qa:lastSealWidthMm';

function invoice(subject, meta = {}) {
  return { meta: { subject, issuerSealDisplayWidth: 32, ...meta }, items: [], bundles: [] };
}

function fixtureServer(records) {
  const assets = new Map(), versions = new Map();
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === prefix + 'index.php') {
      res.setHeader('Content-Type', 'application/json');
      const mode = url.searchParams.get('mode');
      const id = url.searchParams.get('id');
      const action = url.searchParams.get('action');
      if (mode === 'images') {
        const reject = () => { res.writeHead(503).end(JSON.stringify({ error: '合成画像通信失敗' })); };
        if (server.fail === action) return reject();
        if (req.method === 'POST') {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const bytes = Buffer.concat(chunks);
          const assetId = createHash('sha256').update(bytes).digest('hex').slice(0,32);
          const asset = { id: assetId, mime: req.headers['content-type'], byteLength: bytes.length };
          assets.set(assetId, { asset, bytes });
          if (action === 'original') return res.end(JSON.stringify({ asset }));
          const original = assets.get(url.searchParams.get('originalId'))?.asset;
          if (!original) return reject();
          const kind = url.searchParams.get('kind');
          const versionId = createHash('sha256').update(original.id + asset.id + kind).digest('hex').slice(0,32);
          const version = { id: versionId, kind, original, processed: asset };
          versions.set(versionId, version);
          return res.end(JSON.stringify({ version }));
        }
        if (action === 'version' && versions.has(id)) return res.end(JSON.stringify({ version: versions.get(id) }));
        if (action === 'content' && assets.has(id)) {
          const entry = assets.get(id);
          res.setHeader('Content-Type', entry.asset.mime);
          return res.end(entry.bytes);
        }
        return reject();
      }
      if (mode === 'invoices' && req.method === 'POST') {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        if (server.fail === 'save') return res.writeHead(503).end(JSON.stringify({ error: '合成保存失敗' }));
        const savedId = id || String(records.size + 100);
        records.set(savedId, JSON.parse(Buffer.concat(chunks).toString()));
        return res.end(JSON.stringify({ id: savedId }));
      }
      const result = url.searchParams.get('mode') === 'session'
        ? { displayName: 'Seal fixture', csrf: 'synthetic', error: '' }
        : url.searchParams.has('id') ? { appState: records.get(url.searchParams.get('id')) }
          : { invoices: [...records].map(([id, value]) => ({ id, subject: value.meta.subject })), nextBefore: null, total: records.size };
      res.end(JSON.stringify(result));
      return;
    }
    const pagePrefix = url.pathname.startsWith(prefix + 'app/') ? prefix + 'app/' : '/invoice/';
    const relative = url.pathname.slice(pagePrefix.length) || 'index.html';
    if (!url.pathname.startsWith(pagePrefix) || !/^(?:index\.html|(?:js|css)\/[a-z0-9/.-]+)$/.test(relative) ||
        relative.split('/').includes('..')) {
      res.writeHead(404).end(); return;
    }
    const file = path.join(repo, relative);
    if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.setHeader('Content-Type', { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' }[path.extname(file)]);
    fs.createReadStream(file).pipe(res);
  });
  server.assets = assets;
  server.versions = versions;
  return server;
}

function syntheticPng(width, height, whiteBackground = false) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (whiteBackground) {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
  }
  context.fillStyle = '#990000';
  context.fillRect(width * .3, height * .3, width * .4, height * .4);
  return canvas.toDataURL('image/png');
}

test('QA seal initial value, physical height, and print protection', { timeout: 90000 }, async t => {
  const directory = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'invoice-seal-test-'));
  const profile = path.join(directory, 'chrome');
  const records = new Map([['1', invoice('Empty legacy')], ['2', invoice('Empty mm', { issuerSealDisplayWidthMm: 17 })]]);
  const server = fixtureServer(records);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const chrome = spawn(process.env.INVOICE_QA_CHROME || 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    ['--headless', '--disable-gpu', '--disable-background-networking', '--no-first-run', '--user-data-dir=' + profile, '--remote-debugging-port=0', 'about:blank'],
    { stdio: 'ignore', windowsHide: true });
  let browser;
  t.after(async () => {
    browser?.close();
    if (chrome.exitCode === null) {
      chrome.kill();
      await new Promise(resolve => chrome.once('exit', resolve));
    }
    server.close();
    assert.equal(fs.realpathSync(directory), directory);
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
  });
  await waitFor(() => fs.existsSync(path.join(profile, 'DevToolsActivePort')), 'Chrome');
  const port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)[0];
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  browser = await connect(tabs.find(tab => tab.type === 'page'));
  const { run, send } = browser;
  const element = id => 'document.getElementById(' + JSON.stringify(id) + ')';
  const click = id => run(element(id) + '.click()');
  const wait = (expression, label) => waitFor(() => run(expression), label);
  const width = element('cloud-invoice-seal-width');
  const value = () => run(width + '.value');
  const setWidth = mm => run(width + '.value=' + JSON.stringify(String(mm)));
  const current = () => run('getInvoiceEditMeta().issuerSealDisplayWidthMm');
  const remembered = () => run('localStorage.getItem(' + JSON.stringify(storageKey) + ')');
  const openMeta = async () => { await click('open-meta-modal-btn'); await click('meta-tab-issuer'); };
  const closeMeta = () => run('saveAndCloseMetaModal();setInvoiceBaseline()');
  const confirm = () => click('cloud-invoice-seal-width-confirm');
  const getImage = (w, h, white = false) => run('(' + syntheticPng.toString() + ')(' + w + ',' + h + ',' + white + ')');
  async function openInvoice(subject) {
    await run('window.fixturePreviousState=appState');
    await click('open-invoice-manager');
    await wait('[...document.querySelectorAll("#invoice-list [data-invoice-open]")].some(b=>!b.disabled&&b.closest(".invoice-list-item").textContent.includes(' + JSON.stringify(subject) + '))', 'list');
    await run('[...document.querySelectorAll("#invoice-list [data-invoice-open]")].find(b=>b.closest(".invoice-list-item").textContent.includes(' + JSON.stringify(subject) + ')).click()');
    await wait('appState!==window.fixturePreviousState && appState.meta.subject===' + JSON.stringify(subject), 'opened');
    await run('waitForInvoicePagination()');
  }
  async function crop(w, h, expected, cancel = false, white = false, kind = 'seal') {
    const image = await getImage(w, h, white);
    await run('(async()=>{const blob=await (await fetch(' + JSON.stringify(image) + ')).blob();const dt=new DataTransfer();dt.items.add(new File([blob],"fixture.png",{type:"image/png"}));const input=document.getElementById(' + JSON.stringify('cloud-invoice-' + kind) + ');input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));})()');
    if (expected === 'original-error') {
      await wait(element('cloud-invoice-image-status')+'.textContent.includes("合成画像通信失敗")', 'original registration error');
      assert.equal(await run('Boolean(document.querySelector("[data-crop-confirm]"))'), false);
      return;
    }
    await wait('Boolean(document.querySelector("[data-crop-confirm]"))', 'crop');
    await run('document.querySelector("[data-crop-' + (cancel ? 'cancel' : 'confirm') + ']").click()');
    if (expected === 'reject') {
      assert.match(await run('document.querySelector("[data-crop-error]").textContent'), /高さは30mmまで/);
      await run('document.querySelector("[data-crop-cancel]").click()');
    }
    if (expected === 'registration-error') {
      await wait('document.querySelector("[data-crop-error]").textContent.includes("合成画像通信失敗")', 'registration error');
      await run('document.querySelector("[data-crop-cancel]").click()');
    }
    await wait('!document.querySelector("[data-crop-confirm]")', 'crop closed');
  }
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['https://*/*'] });
  await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + prefix + 'app/' });
  await wait('typeof appState!=="undefined"&&!'+element('open-invoice-manager')+'.hidden', 'QA');
  await openInvoice('Empty legacy'); await openMeta();
  assert.equal(await value(), '21'); assert.equal(await remembered(), null);
  await setWidth(30); await crop(1200, 1200, 'accept');
  assert.equal(await current(), 30); assert.equal(await remembered(), null);
  const square = await run('getInvoiceEditMeta().issuerSeal.dataUrl');
  const squareSize = await run('(async()=>{const i=new Image();i.src=getInvoiceEditMeta().issuerSeal.dataUrl;await i.decode();return [i.width,i.height]})()');
  assert.deepEqual(squareSize, [709, 709]);
  await setWidth(29); await crop(200, 400, 'reject', false, true);
  assert.equal(await current(), 30); assert.equal(await remembered(), null);
  assert.equal(await run('getInvoiceEditMeta().issuerSeal.dataUrl'), square);
  await setWidth(25); await crop(500, 500, 'accept', true);
  assert.equal(await current(), 30); assert.equal(await remembered(), null);
  await setWidth(31); await confirm();
  assert.equal(await remembered(), null); assert.equal(await current(), 30);
  await closeMeta(); assert.equal(await remembered(), '30');
  await run('window.fixtureBeforeReload=true');
  await send('Page.reload');
  await wait('typeof appState!=="undefined"&&!window.fixtureBeforeReload&&!'+element('open-invoice-manager')+'.hidden', 'reload');
  await openInvoice('Empty legacy'); await openMeta();
  assert.equal(await value(), '30');
  await closeMeta(); await openInvoice('Empty mm'); await openMeta();
  assert.equal(await value(), '17'); assert.equal(await remembered(), '30');
  await setWidth(30); await crop(500, 250, 'accept'); assert.equal(await current(), 30);
  await setWidth(15); await crop(250, 500, 'accept', false, true); assert.equal(await current(), 15);
  await setWidth(16); await confirm();
  await wait(element('cloud-invoice-image-status')+'.textContent.includes("高さは30mmまで")', 'changed width rejected');
  assert.equal(await current(), 15); assert.equal(await remembered(), '30');
  await setWidth(5); await confirm(); await wait('getInvoiceEditMeta().issuerSealDisplayWidthMm===5', 'width valid');
  assert.equal(await remembered(), '30');
  await closeMeta(); assert.equal(await remembered(), '5');
  const committedWidth = await current();
  await openMeta(); await setWidth(10); await confirm();
  await wait('getInvoiceEditMeta().issuerSealDisplayWidthMm===10', 'draft width before discard');
  assert.equal(await remembered(), '5');
  await run('window.confirm=()=>true;closeMetaModal();void 0');
  assert.equal(await current(), committedWidth);
  assert.equal(await remembered(), '5');

  const tall = await getImage(20, 700);
  const old = await getImage(500, 500);
  const white = await getImage(500, 500, true);
  const whiteTall = await getImage(20, 700, true);
  records.set('3', invoice('Legacy seal', { issuerSeal: { dataUrl: old }, issuerSealDisplayWidth: 56 }));
  records.set('4', invoice('Oversized saved seal', { issuerSeal: { dataUrl: whiteTall }, issuerSealDisplayWidthMm: 30 }));
  records.set('5', invoice('Valid seal', { issuerSeal: { dataUrl: white }, issuerSealDisplayWidthMm: 30, issuerLogo: { dataUrl: old } }));
  records.set('6', invoice('Opaque legacy seal', { issuerSeal: { dataUrl: white }, issuerSealDisplayWidth: 56 }));
  records.set('7', invoice('Transparent oversized seal', { issuerSeal: { dataUrl: tall }, issuerSealDisplayWidthMm: 30 }));
  records.set('8', invoice('Invalid seal', { issuerSeal: { dataUrl: 'data:image/png;base64,AA==' }, issuerSealDisplayWidth: 56 }));
  await openInvoice('Legacy seal');
  await wait('Boolean(document.querySelector("#paper-frame .doc-issuer-seal"))', 'legacy image');
  assert.equal(await run('parseFloat(getComputedStyle(document.querySelector("#paper-frame .doc-issuer-seal")).width)'), 56);
  assert.deepEqual(await run('(()=>{const s=getComputedStyle(document.querySelector("#paper-frame .doc-issuer-seal"));return [s.mixBlendMode,s.opacity]})()'), ['multiply', '1']);
  await openInvoice('Opaque legacy seal');
  await wait('Boolean(document.querySelector("#paper-frame .doc-issuer-seal"))', 'opaque legacy image');
  assert.equal(await run('parseFloat(getComputedStyle(document.querySelector("#paper-frame .doc-issuer-seal")).width)'), 56);
  assert.equal(await run('getInvoiceEditMeta().issuerSeal.dataUrl'), white);
  assert.equal(await current(), undefined);
  await openInvoice('Invalid seal');
  await run('waitForInvoicePagination()');
  assert.equal(await run('Boolean(document.querySelector("#paper-frame .doc-issuer-seal"))'), false);
  await openInvoice('Transparent oversized seal');
  await wait('Boolean(document.querySelector("#paper-frame .doc-invalid-seal"))', 'transparent oversized warning');
  await openInvoice('Oversized saved seal');
  await wait('Boolean(document.querySelector("#paper-frame .doc-invalid-seal"))', 'warning');
  assert.equal(await current(), 30); assert.equal(await run('getInvoiceEditMeta().issuerSeal.dataUrl'), whiteTall);
  assert.equal(await run('Boolean(document.querySelector("#paper-frame .doc-issuer-seal"))'), false);
  await run('window.alert=message=>window.testAlert=message;window.print=()=>window.testPrinted=true;printInvoice()');
  await wait('Boolean(window.testAlert)', 'blocked print');
  assert.equal(await run('window.testPrinted'), undefined);
  await run('window.dispatchEvent(new Event("beforeprint"))');
  assert.equal(await run('document.body.classList.contains("qa-invalid-seal-print")'), true);
  await send('Emulation.setEmulatedMedia', { media: 'print' });
  assert.equal(await run('getComputedStyle(document.querySelector("#paper-frame .paper-sheet")).display'), 'none');
  const blockedPdf = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
  assert.ok(Buffer.from(blockedPdf.data, 'base64').subarray(0, 4).equals(Buffer.from('%PDF')));
  await send('Emulation.setEmulatedMedia', { media: 'screen' });
  await run('window.dispatchEvent(new Event("afterprint"))');
  assert.equal(await remembered(), '5');
  await openInvoice('Valid seal');
  await wait('Boolean(document.querySelector("#paper-frame .doc-issuer-seal"))', 'valid image');
  assert.equal(await run('getInvoiceEditMeta().issuerSeal.dataUrl'), white);
  assert.deepEqual(await run('(()=>{const seal=getComputedStyle(document.querySelector("#paper-frame .doc-issuer-seal"));const logo=getComputedStyle(document.querySelector("#paper-frame .doc-issuer-logo"));return [seal.mixBlendMode,seal.opacity,logo.mixBlendMode,logo.opacity]})()'), ['multiply', '1', 'normal', '1']);
  for (const paper of ['A4', 'B5']) {
    await run('setPaperSize(' + JSON.stringify(paper) + ')');
    await wait('Boolean(document.querySelector("#paper-frame .doc-issuer-seal"))', 'paper preview');
    const geometry = await run('(()=>{const i=document.querySelector("#paper-frame .doc-issuer-seal"),s=i.closest(".paper-sheet");const r=i.getBoundingClientRect(),b=s.getBoundingClientRect();return {width:parseFloat(getComputedStyle(i).width),height:parseFloat(getComputedStyle(i).height),inside:r.left>=b.left&&r.right<=b.right+1&&r.top>=b.top&&r.bottom<=b.bottom+1};})()');
    assert.ok(Math.abs(geometry.width-30*96/25.4)<.1 && Math.abs(geometry.height-geometry.width)<.1 && geometry.inside);
    await run('window.testPrinted=false;printInvoice()');
    await wait('window.testPrinted===true', 'valid print');
    const pdf = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
    assert.ok(Buffer.from(pdf.data, 'base64').includes(Buffer.from('/Subtype /Image')));
  }
  // Exercise the browser's reference transport with a synthetic image API.
  await run('setInvoiceBaseline()');
  await click('open-invoice-manager');
  await wait('!document.getElementById(\"invoice-new-btn\").disabled','invoice list ready');
  await click('invoice-new-btn');
  await run('appState.meta.subject="Reference fixture"');
  await openMeta();
  await setWidth(21);
  await crop(1200, 1200, 'accept');
  await crop(1200, 600, 'accept', false, true, 'logo');
  const logoRef = await run('getInvoiceEditMeta().issuerLogo.versionId');
  const logoData = await run('getInvoiceEditMeta().issuerLogo.dataUrl');
  assert.deepEqual(await run('(async()=>{const i=new Image();i.src=getInvoiceEditMeta().issuerLogo.dataUrl;await i.decode();return [i.width,i.height]})()'), [700,350]);
  const firstRef = await run('getInvoiceEditMeta().issuerSeal.versionId');
  const firstData = await run('getInvoiceEditMeta().issuerSeal.dataUrl');
  const firstVersion = server.versions.get(firstRef);
  assert.ok(firstVersion);
  const originalCount = server.assets.size;
  await setWidth(15); await confirm();
  await wait('getInvoiceEditMeta().issuerSealDisplayWidthMm===15', 'reference width');
  assert.equal(await run('getInvoiceEditMeta().issuerSeal.versionId'), firstRef);
  assert.equal(await run('getInvoiceEditMeta().issuerSeal.dataUrl'), firstData);
  assert.equal(server.assets.size, originalCount);
  server.fail = 'original';
  await crop(300, 300, 'original-error');
  assert.equal(await run('getInvoiceEditMeta().issuerSeal.versionId'), firstRef);
  server.fail = 'processed';
  await crop(300, 300, 'registration-error');
  server.fail = null;
  assert.equal(await run('getInvoiceEditMeta().issuerSeal.versionId'), firstRef);
  await run('saveAndCloseMetaModal()');
  const oldCount = records.size;
  await click('save-invoice-btn');
  await wait(element('cloud-invoice-status')+'.textContent.includes("新規保存しました")', 'reference save');
  assert.equal(records.size, oldCount + 1);
  const [savedId, snapshot] = [...records].find(([, record]) => record.meta.subject === 'Reference fixture');
  assert.deepEqual(snapshot.meta.issuerSeal, { versionId: firstRef });
  assert.deepEqual(snapshot.meta.issuerLogo, { versionId: logoRef });
  await run('window.fixtureBeforeReload=true');
  await send('Page.reload');
  await wait('typeof appState!=="undefined"&&!window.fixtureBeforeReload&&!'+element('open-invoice-manager')+'.hidden', 'reference reload');
  await openInvoice('Reference fixture');
  assert.equal(await run('getInvoiceEditMeta().issuerSeal.dataUrl'), firstData);
  assert.equal(await run('getInvoiceEditMeta().issuerLogo.dataUrl'), logoData);
  assert.equal(await current(), 15);
  await wait('Boolean(document.querySelector("#paper-frame .doc-issuer-seal"))', 'reference preview');
  const referencePdf = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
  assert.ok(Buffer.from(referencePdf.data, 'base64').includes(Buffer.from('/Subtype /Image')));
  await openMeta();
  await click('cloud-invoice-seal-recrop');
  await wait('Boolean(document.querySelector("[data-crop-confirm]"))', 'original recrop');
  await run('(()=>{const z=document.querySelector("[data-crop-zoom]");z.value="20";z.dispatchEvent(new Event("input"));document.querySelector("[data-crop-confirm]").click()})()');
  await wait('!document.querySelector("[data-crop-confirm]")', 'reference recrop saved');
  const newRef = await run('getInvoiceEditMeta().issuerSeal.versionId');
  assert.notEqual(newRef, firstRef);
  assert.equal(server.versions.get(newRef).original.id, firstVersion.original.id);
  await run('saveAndCloseMetaModal()');
  server.fail = 'save';
  await click('save-invoice-btn');
  await wait(element('cloud-invoice-status')+'.textContent.includes("合成保存失敗")', 'reference save failure');
  assert.equal(await run('getInvoiceEditMeta().issuerSeal.versionId'), newRef);
  assert.equal(await run('getInvoiceIsDirty()'), true);
  assert.deepEqual(records.get(savedId).meta.issuerSeal, { versionId: firstRef });
  server.fail = null;
  await click('save-invoice-btn');
  await wait(element('cloud-invoice-status')+'.textContent.includes("上書き保存しました")', 'reference overwrite');
  assert.equal(records.size, oldCount + 1);
  assert.deepEqual(records.get(savedId).meta.issuerSeal, { versionId: newRef });
  assert.ok(server.versions.has(firstRef));
  // A failed image retrieval must leave the current invoice intact.
  server.fail = 'content';
  await click('open-invoice-manager');
  await wait(element('invoice-list')+'.textContent.includes("Reference fixture")', 'reference list');
  await run('[...document.querySelectorAll("#invoice-list button")].find(b=>b.closest(".invoice-list-item").textContent.includes("Reference fixture")).click()');
  await wait(element('cloud-invoice-status')+'.textContent.includes("合成画像通信失敗")', 'reference read failure');
  assert.equal(await run('getInvoiceEditMeta().issuerSeal.versionId'), newRef);
  server.fail = null;
  const layoutIssues = [];
  const installLayoutFixture = () => run('window.sealLayoutGeometry = ' + sealLayoutGeometry.toString() + '; window.sealLayoutScenario = ' + sealLayoutScenario.toString());
  const layoutArtifacts = process.env.INVOICE_LAYOUT_ARTIFACT_DIR;
  const baselineCss = process.env.INVOICE_LAYOUT_BASELINE_CSS;
  async function exportLayout(name) {
    await send('Emulation.setEmulatedMedia', { media:'print' });
    try {
      const pdf = await send('Page.printToPDF', { printBackground:true, preferCSSPageSize:true });
      fs.writeFileSync(path.join(layoutArtifacts, name + '.pdf'), Buffer.from(pdf.data, 'base64'));
    } finally {
      await send('Emulation.setEmulatedMedia', { media:'screen' });
    }
  }
  await installLayoutFixture();
  for (const paper of ['A4','B5']) {
    const options = { paper, long:true, logo:true, count:80 };
    const base = await run('sealLayoutScenario(' + JSON.stringify({ ...options, variant:'none' }) + ')');
    for (const variant of ['5','21','30','tall','wide','legacy']) {
      const current = await run('sealLayoutScenario(' + JSON.stringify({ ...options, variant }) + ')');
      layoutIssues.push(...compareSealLayout(base, current, variant).map(issue => `${paper}/${variant}: ${issue}`));
    }
    if (layoutArtifacts) {
      for (const scenario of [{ variant:'none' },{ variant:'5' },{ variant:'21' },{ variant:'30' },{ variant:'tall' },{ variant:'wide' },{ variant:'legacy' },{ variant:'30',long:true,logo:true,count:80 }]) {
        await run('sealLayoutScenario(' + JSON.stringify({ paper,...scenario }) + ')');
        await exportLayout(`web-after-${paper}-${scenario.count ? 'multiple' : scenario.variant}`);
      }
      if (baselineCss) {
        const css = fs.readFileSync(baselineCss,'utf8');
        await run('(()=>{const el=document.createElement("style");el.id="layout-baseline";el.textContent=' + JSON.stringify(css) + ';document.head.append(el)})()');
        await run('sealLayoutScenario(' + JSON.stringify({ paper, variant:'30' }) + ')');
        await exportLayout(`web-before-${paper}-30`);
        await run('document.getElementById("layout-baseline").remove()');
      }
    }
  }
  await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/invoice/' });
  await wait('location.pathname==="/invoice/" && document.readyState==="complete" && typeof appState!=="undefined" && typeof printInvoice==="function" && typeof isInvoiceImageOperationPending==="function"', 'simple web');
  assert.equal(await run('typeof window.cloudAuthClient'), 'undefined');
  assert.equal(await run(element('cloud-invoice-images')+'.hidden'), true);
  await run('getInvoiceEditMeta().issuerSeal={dataUrl:'+JSON.stringify(old)+'};getInvoiceEditMeta().issuerSealDisplayWidth=56;getInvoiceEditMeta().issuerSealDisplayWidthMm=30;paginateAndRenderInvoice()');
  await wait('Boolean(document.querySelector("#paper-frame .doc-issuer-seal"))', 'simple preview');
  assert.equal(await run('parseFloat(getComputedStyle(document.querySelector("#paper-frame .doc-issuer-seal")).width)'), 56);
  await run('window.print=()=>window.testPrinted=true;printInvoice()');
  await wait('window.testPrinted===true', 'simple print');
  await installLayoutFixture();
  for (const paper of ['A4','B5']) {
    const options = { paper, long:true, logo:true };
    const base = await run('sealLayoutScenario(' + JSON.stringify({ ...options, variant:'none' }) + ')');
    const current = await run('sealLayoutScenario(' + JSON.stringify({ ...options, variant:'legacy' }) + ')');
    layoutIssues.push(...compareSealLayout(base, current, 'legacy').map(issue => `Web簡易版/${paper}: ${issue}`));
  }
  assert.equal(layoutIssues.length, 0, layoutIssues.join('\n'));
});

