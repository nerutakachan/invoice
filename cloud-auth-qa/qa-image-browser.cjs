'use strict';

// Real Chrome + PHP + disposable loopback DB. Requires the configured QA server.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { test } = require('node:test');
const { waitFor, connect } = require('./browser-cdp.cjs');

test('実ChromeとPHP/DBで画像参照を新規保存・再読込・再切り抜き・上書きする', { timeout: 90000 }, async t => {
  assert.equal(process.env.INVOICE_CLOUD_QA_IMAGE_TEST_DB, '1');
  const base = new URL(process.env.INVOICE_CLOUD_QA_TEST_URL);
  assert.equal(base.protocol, 'http:');
  assert.equal(base.hostname, '127.0.0.1');
  assert.equal(base.pathname, '/invoice-cloud-auth-qa/');
  const endpoint = new URL('index.php', base);
  const initial = await fetch(endpoint + '?mode=session');
  assert.equal(initial.status, 200);
  const csrf = (await initial.json()).csrf;
  const cookie = initial.headers.getSetCookie()[0].split(';')[0];
  const email = 'browser-image-' + randomUUID() + '@example.test';
  const password = randomUUID();
  const registered = await fetch(endpoint, { method: 'POST', headers: { Cookie: cookie }, redirect: 'manual',
    body: new URLSearchParams({ action: 'register', display_name: '合成画像ブラウザー', email, password, csrf }) });
  assert.equal(registered.status, 303);

  const directory = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'invoice-real-image-browser-'));
  const profile = path.join(directory, 'chrome');
  const chrome = spawn(process.env.INVOICE_QA_CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    ['--headless', '--disable-gpu', '--disable-background-networking', '--no-first-run', '--user-data-dir=' + profile,
      '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let browser;
  t.after(async () => {
    browser?.close();
    if (chrome.exitCode === null && !chrome.killed) {
      const stopped = new Promise(resolve => chrome.once('exit', resolve));
      chrome.kill();
      await stopped;
    }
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
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['https://*/*'] });
  await send('Page.navigate', { url: new URL('app/', base).href });
  await wait('typeof appState!=="undefined"&&typeof cloudAuthClient!=="undefined"', 'QA page');
  await click('open-account-menu');
  await wait('[...document.querySelectorAll("#account-menu-items button")].some(b=>b.textContent==="ログイン"&&!b.disabled)', 'login available');
  await run('[...document.querySelectorAll("#account-menu-items button")].find(b=>b.textContent==="ログイン").click()');
  // Synthetic credentials are used only in the dedicated browser profile.
  await run('(()=>{const f=document.getElementById("cloud-login-form");f.elements.email.value=' + JSON.stringify(email) +
    ';f.elements.password.value=' + JSON.stringify(password) + ';f.requestSubmit()})()');
  await wait('!'+element('save-invoice-btn')+'.hidden&&'+element('account-menu-button-label')+'.textContent==="合成画像ブラウザー"', 'logged in');
  await click('open-invoice-manager');
  await wait('!document.getElementById(\"invoice-new-btn\").disabled','invoice list ready');
  await click('invoice-new-btn');
  await run('appState.meta.subject="実PHP画像参照"');
  await click('open-meta-modal-btn');
  await click('meta-tab-issuer');
  assert.equal(await run('!document.getElementById("cloud-invoice-images").hidden'),true);
  await run(element('cloud-invoice-seal-width')+'.value="21"');
  for (const kind of ['logo', 'seal']) {
    await run('(async()=>{const c=document.createElement("canvas");c.width=1000;c.height='+(kind==='logo'?500:1000)+
      ';const ctx=c.getContext("2d");ctx.fillStyle="#b00000";ctx.fillRect(100,100,300,300);const blob=await new Promise(r=>c.toBlob(r,"image/png"));const dt=new DataTransfer();dt.items.add(new File([blob],"synthetic.png",{type:"image/png"}));const input='+element('cloud-invoice-'+kind)+';input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}))})()');
    await wait('Boolean(document.querySelector("[data-crop-confirm]"))', kind + ' crop');
    await run('document.querySelector("[data-crop-confirm]").click()');
    await wait('!document.querySelector("[data-crop-confirm]")', kind + ' registered');
    await wait(`(()=>{const image=document.querySelector('#invoice-${kind}-preview img');return image?.naturalWidth>0&&image.getBoundingClientRect().width>0})()`,kind+' image card');
  }
  const initialImages = await run('({logo:getInvoiceEditMeta().issuerLogo,seal:getInvoiceEditMeta().issuerSeal})');
  await click('meta-tab-bank');await click('meta-tab-issuer');
  assert.equal(await run('document.querySelectorAll("#cloud-invoice-images .company-image-preview img").length'),2);
  await run('saveAndCloseMetaModal()');
  await click('save-invoice-btn');
  await wait(element('cloud-invoice-status')+'.textContent.includes("新規保存しました")', 'saved');
  async function api(mode, params = {}) {
    return run('(async()=>{const s=await cloudAuthClient.getSession();const u=new URL('+JSON.stringify(endpoint.href)+
      ');u.search=new URLSearchParams('+JSON.stringify({ mode, ...params })+');const r=await fetch(u,{headers:{"X-Invoice-CSRF":s.csrf}});if(!r.ok)throw Error("API "+r.status);return r.json()})()');
  }
  const saved = (await api('invoices')).invoices;
  assert.equal(saved.length, 1);
  const id = saved[0].id;
  const first = (await api('invoices', { id })).appState;
  assert.deepEqual(first.meta.issuerLogo, { versionId: initialImages.logo.versionId });
  assert.deepEqual(first.meta.issuerSeal, { versionId: initialImages.seal.versionId });
  const original = (await api('images', { action: 'version', id: initialImages.seal.versionId })).version.original;
  assert.equal(original.width, 1000);
  await run('window.fixtureBeforeReload=true');
  await send('Page.reload');
  await wait('typeof appState!=="undefined"&&!window.fixtureBeforeReload&&!'+element('save-invoice-btn')+'.hidden', 'reloaded session');
  await click('open-invoice-manager');
  await wait(element('invoice-list')+'.textContent.includes("実PHP画像参照")', 'list');
  await run('document.querySelector("#invoice-list button").click()');
  await wait('appState.meta.subject==="実PHP画像参照"', 'loaded');
  assert.deepEqual(await run('({logo:getInvoiceEditMeta().issuerLogo,seal:getInvoiceEditMeta().issuerSeal})'), initialImages);
  await wait('Boolean(document.querySelector("#paper-frame .doc-issuer-logo")&&document.querySelector("#paper-frame .doc-issuer-seal"))', 'preview');
  const pdf = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
  assert.ok(Buffer.from(pdf.data, 'base64').includes(Buffer.from('/Subtype /Image')));
  await click('open-meta-modal-btn');
  await click('meta-tab-issuer');
  assert.equal(await run('document.querySelectorAll("#cloud-invoice-images .company-image-preview img").length'),2);
  await click('cloud-invoice-logo-remove');
  assert.equal(await run('getInvoiceEditMeta().issuerLogo===null'),true);
  assert.equal(await run('Boolean(appState.meta.issuerLogo.versionId)'),true);
  await run('window.confirm=()=>true;closeMetaModal();void 0');
  assert.deepEqual(await run('appState.meta.issuerLogo'),initialImages.logo);
  await click('open-meta-modal-btn');await click('meta-tab-issuer');
  await click('cloud-invoice-seal-recrop');
  await wait('Boolean(document.querySelector("[data-crop-confirm]"))', 'recrop original');
  await run('(()=>{const z=document.querySelector("[data-crop-zoom]");z.value="30";z.dispatchEvent(new Event("input"));document.querySelector("[data-crop-confirm]").click()})()');
  await wait('!document.querySelector("[data-crop-confirm]")', 'recropped');
  const newRef = await run('getInvoiceEditMeta().issuerSeal.versionId');
  assert.notEqual(newRef, initialImages.seal.versionId);
  assert.deepEqual((await api('images', { action: 'version', id: newRef })).version.original, original);
  await run(element('cloud-invoice-seal-width')+'.value="15"');
  await click('cloud-invoice-seal-width-confirm');
  await wait('getInvoiceEditMeta().issuerSealDisplayWidthMm===15', 'width changed');
  assert.equal(await run('getInvoiceEditMeta().issuerSeal.versionId'), newRef);
  await run('saveAndCloseMetaModal()');
  await click('save-invoice-btn');
  await wait(element('cloud-invoice-status')+'.textContent.includes("上書き保存しました")', 'overwritten');
  assert.equal((await api('invoices')).invoices.length, 1);
  const updated = (await api('invoices', { id })).appState;
  assert.deepEqual(updated.meta.issuerSeal, { versionId: newRef });
  assert.equal(updated.meta.issuerSealDisplayWidthMm, 15);
  assert.equal((await api('images', { action: 'version', id: initialImages.seal.versionId })).version.id, initialImages.seal.versionId);
  await run('saveMetaPreviewMode("confirmed")');
  await click('open-meta-modal-btn');await click('meta-tab-issuer');
  const replaceLogo = '(async()=>{const c=document.createElement("canvas");c.width=400;c.height=200;c.getContext("2d").fillRect(0,0,180,180);const b=await new Promise(r=>c.toBlob(r,"image/png"));const dt=new DataTransfer();dt.items.add(new File([b],"replacement.png",{type:"image/png"}));const input=document.getElementById("cloud-invoice-logo");input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}))})()';
  await run(`window.originalImageFetch=window.fetch;window.fetch=(url,opts)=>new URL(url,location.href).searchParams.get('action')==='original'?Promise.resolve(new Response(JSON.stringify({error:'合成登録失敗'}),{status:503,headers:{'Content-Type':'application/json'}})):originalImageFetch(url,opts);void 0`);
  await run(replaceLogo);
  await wait('!isInvoiceImageOperationPending()&&document.getElementById("cloud-invoice-image-status").textContent.includes("合成登録失敗")','failed image replacement');
  assert.deepEqual(await run('getInvoiceEditMeta().issuerLogo'),initialImages.logo);
  await run('window.fetch=originalImageFetch;void 0');
  await run(replaceLogo);
  await wait('Boolean(document.querySelector("[data-crop-confirm]"))','replacement crop');
  await run('document.querySelector("[data-crop-confirm]").click()');
  await wait('!isInvoiceImageOperationPending()','replacement saved');
  assert.notEqual(await run('getInvoiceEditMeta().issuerLogo.versionId'),initialImages.logo.versionId);
  assert.deepEqual(await run('appState.meta.issuerLogo'),initialImages.logo);
  assert.equal(await run('document.querySelector("#paper-frame .doc-issuer-logo").getAttribute("src")===appState.meta.issuerLogo.dataUrl'),true);
  await run('closeMetaModal();void 0');
  assert.deepEqual(await run('appState.meta.issuerLogo'),initialImages.logo);
  // Force authentication expiry while an original upload is in flight, preserving the edited draft.
  await click('open-meta-modal-btn');await click('meta-tab-issuer');await click('cloud-invoice-logo-remove');
  await run(`window.fetch=async(url,opts)=>{if(new URL(url,location.href).searchParams.get('action')==='original'){const s=await cloudAuthClient.getSession();await originalImageFetch(${JSON.stringify(endpoint.href+'?mode=session')},{method:'POST',body:new URLSearchParams({action:'logout',csrf:s.csrf})});}return originalImageFetch(url,opts);};void 0`);
  await run(replaceLogo);
  await wait('!isInvoiceMetaEditing()&&!cloudAuthClient.getQaSession()&&!isInvoiceImageOperationPending()','expired image registration');
  await run('window.fetch=originalImageFetch;void 0');
  await click('open-account-menu');
  await wait('[...document.querySelectorAll("#account-menu-items button")].some(b=>b.textContent==="ログイン"&&!b.disabled)','relogin available');
  await run('[...document.querySelectorAll("#account-menu-items button")].find(b=>b.textContent==="ログイン").click()');
  await run('(()=>{const f=document.getElementById("cloud-login-form");f.elements.email.value='+JSON.stringify(email)+';f.elements.password.value='+JSON.stringify(password)+';f.requestSubmit()})()');
  await wait('isInvoiceMetaEditing()&&getInvoiceEditMeta().issuerLogo===null','draft restored after relogin');
  assert.deepEqual(await run('appState.meta.issuerLogo'),initialImages.logo);
  await run('closeMetaModal();void 0');
});
