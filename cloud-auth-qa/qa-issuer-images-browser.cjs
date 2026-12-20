'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { test } = require('node:test');
const { waitFor, connect } = require('./browser-cdp.cjs');

test('発行者マスターの画像操作・参照履歴・セッション境界を実Chrome/PHP/DBで確認する', { timeout: 180000 }, async t => {
  assert.equal(process.env.INVOICE_CLOUD_QA_IMAGE_TEST_DB, '1');
  const base = new URL(process.env.INVOICE_CLOUD_QA_TEST_URL);
  assert.equal(base.protocol, 'http:');
  assert.equal(base.hostname, '127.0.0.1');
  assert.equal(base.pathname, '/invoice-cloud-auth-qa/');
  const endpoint = new URL('index.php', base);
  async function register(name) {
    const initial = await fetch(endpoint + '?mode=session');
    assert.equal(initial.status, 200);
    const { csrf } = await initial.json();
    const cookie = initial.headers.getSetCookie()[0].split(';')[0];
    const email = 'browser-master-' + randomUUID() + '@example.test';
    const password = randomUUID();
    const registered = await fetch(endpoint, { method: 'POST', headers: { Cookie: cookie }, redirect: 'manual',
      body: new URLSearchParams({ action: 'register', display_name: name, email, password, csrf }) });
    assert.equal(registered.status, 303);
    return { email, password, name };
  }
  const a = await register('合成マスターA'), b = await register('合成マスターB');
  const directory = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'invoice-issuer-images-browser-'));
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
  const element = name => `document.getElementById(${JSON.stringify(name)})`;
  const click = name => run(element(name) + '.click()');
  const button = name => `[...document.querySelectorAll('#account-menu-items button')].find(b=>b.textContent===${JSON.stringify(name)})`;
  const wait = (expression, label) => waitFor(() => run(expression), label);
  const state = () => run('cloudMasters.getState()');
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['https://*/*'] });
  await send('Page.navigate', { url: new URL('app/', base).href });
  await wait('typeof cloudMasters!=="undefined" && typeof appState!=="undefined" && currentInvoiceBaseline!==null', 'QA page');
  await wait('document.readyState==="complete"&&typeof canUseIssuerSettings==="function"', 'issuer UI loaded');
  const selector = value => 'document.querySelector(' + JSON.stringify(value) + ')';
  const clickSelector = value => run(selector(value) + '.click()');
  const field = (selectorValue, value) => run(`(()=>{const input=${selector(selectorValue)};input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  const openSettings = async () => {
    await clickSelector('.header-settings-btn');
    await click('settings-tab-company');
    await wait('!document.getElementById("settings-panel-company").hidden', 'company open');
  };
  const selectIssuer = id => clickSelector('[data-issuer-select="'+id+'"]');
  const save = () => clickSelector('[data-issuer-save]');
  const saved = () => wait('document.querySelector("[data-issuer-storage-status]")?.textContent==="発行者情報を保存しました。"', 'issuer saved');
  const configureDialogs = () => run('window.alert=()=>{};window.confirm=()=>true;void 0');
  async function login(account) {
    await click('open-account-menu');
    await wait(`${button('ログイン')}&&!${button('ログイン')}.disabled`, 'login enabled');
    await run(`${button('ログイン')}.click();void 0`);
    await run(`(()=>{const f=${element('cloud-login-form')};f.elements.email.value=${JSON.stringify(account.email)};f.elements.password.value=${JSON.stringify(account.password)};f.requestSubmit()})()`);
    await wait(`${element('account-menu-button-label')}.textContent===${JSON.stringify(account.name)}&&canUseIssuerSettings()`, 'issuer login ready');
  }
  async function logout() {
    await click('open-account-menu');
    await wait(`${button('ログアウト')}&&!${button('ログアウト')}.disabled`, 'logout enabled');
    await run(`${button('ログアウト')}.click();void 0`);
    await wait(`${element('header-account-status')}.textContent==="未ログイン"`, 'logged out');
    assert.equal(await run('document.getElementById("settings-tab-company").disabled'), true);
  }
  const api = (mode, params, body) => run(`(async()=>{const c=cloudAuthClient;return c.qaRequest(c.getQaSession(),${JSON.stringify(endpoint.href+'?mode=') }+${JSON.stringify(mode)},${JSON.stringify(params||{})},${body===undefined?'undefined':JSON.stringify(JSON.stringify(body))},${body===undefined?'undefined':'"application/json"'})})()`);
  assert.equal(await run('document.getElementById("settings-tab-company").disabled'),true);
  await login(a);
  await configureDialogs();
  await openSettings();
  await clickSelector('[data-issuer-add]');
  await field('[data-issuer-field="name"]','画像発行者A');
  await clickSelector('[data-bank-add]');
  await field('[data-bank-field="accountNumber"]','12345');
  const first = await run('getSelectedIssuer().id');

  function currentRef(kind) { return run('getSelectedIssuer()['+JSON.stringify(kind)+']?.versionId??null'); }
  function version(id) { return api('images',{action:'version',id}).then(result=>result.version); }
  const waitPreview = kind => wait('Boolean(document.querySelector("[data-image-preview='+kind+'] img")?.complete)&&document.querySelector("[data-image-preview='+kind+'] img").naturalWidth>0',kind+' preview loaded');
  async function choose(kind,width,height,shade='#9b0010') {
    await run(`(async()=>{const canvas=document.createElement('canvas');canvas.width=${width};canvas.height=${height};const context=canvas.getContext('2d');context.fillStyle=${JSON.stringify(shade)};context.fillRect(0,0,canvas.width*.7,canvas.height*.7);const blob=await new Promise(r=>canvas.toBlob(r,'image/png'));const transfer=new DataTransfer();transfer.items.add(new File([blob],'synthetic.png',{type:'image/png'}));const input=document.querySelector('[data-image-upload="${kind}"]');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  }
  async function crop(kind, zoom) {
    await wait('Boolean(document.querySelector("[data-crop-confirm]"))',kind+' crop dialog');
    if (zoom !== undefined) await run(`(()=>{const input=document.querySelector('[data-crop-zoom]');input.value=${JSON.stringify(String(zoom))};input.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await clickSelector('[data-crop-confirm]');
    await wait('!document.querySelector("[data-crop-confirm]")',kind+' crop confirmed');
    await waitPreview(kind);
    return currentRef(kind);
  }
  async function width(mm) {
    await run('document.querySelector("[data-seal-width]").value='+JSON.stringify(String(mm)));
    await clickSelector('[data-seal-width-confirm]');
    await wait('getSelectedIssuer().sealDisplayWidthMm==='+mm+'&&document.querySelector("[data-seal-width-status]").textContent.includes("確定しました")','seal width '+mm);
    assert.equal(await run('getSelectedIssuer().sealDisplayWidthMm'),mm);
  }
  await run(`(()=>{const actual=window.fetch.bind(window);window.imageFault={original:false,processed:false,save:false,hold:false,release:null,processedPosts:0};window.fetch=async(input,options={})=>{const u=new URL(input,location.href),mode=u.searchParams.get('mode'),action=u.searchParams.get('action');if(mode==='images'&&action==='processed'&&options.method==='POST')imageFault.processedPosts++;if((mode==='images'&&imageFault[action])||(mode==='masters'&&options.method==='POST'&&imageFault.save))return new Response(JSON.stringify({error:'合成画像保存失敗'}),{status:503,headers:{'Content-Type':'application/json'}});const hold=mode==='images'&&action==='processed'&&imageFault.hold;const response=await actual(input,options);if(hold){imageFault.hold=false;await new Promise(r=>imageFault.release=r)}return response}})()`);
  await run('window.alert=message=>{window.lastImageAlert=message};void 0');
  assert.equal(await run('document.querySelector("[data-seal-width]").value'),'21');
  await choose('logo',1400,600);
  const logo = await crop('logo');
  await choose('seal',1400,1400);
  const seal = await crop('seal');
  const logoInfo = await version(logo), sealInfo = await version(seal);
  assert.equal(logoInfo.original.width,1400);
  assert.equal(logoInfo.processed.width,750);
  assert.ok(logoInfo.processed.height<=350);
  assert.equal(sealInfo.processed.width,709);
  assert.equal(sealInfo.processed.height,709);
  assert.equal(sealInfo.processed.mime,'image/png');
  assert.equal(await run('(async()=>{const image=document.querySelector("[data-image-preview=seal] img");return (await inspectInvoicePreviewImage(image.src,true).promise).transparent})()'),true);
  const count = await run('imageFault.processedPosts');
  for (const mm of [5,21,30]) { await width(mm); assert.equal(await currentRef('seal'),seal); }
  assert.equal(await run('imageFault.processedPosts'),count);
  assert.deepEqual((await state()).data.issuers,[]);

  // Cancel a replacement and reject original/processed upload failures without losing the previous reference.
  await choose('logo',1400,600,'#008822');
  await wait('Boolean(document.querySelector("[data-crop-cancel]"))','cancel crop ready');
  await clickSelector('[data-crop-cancel]');
  assert.equal(await currentRef('logo'),logo);
  await run('imageFault.original=true;lastImageAlert="";void 0');
  await choose('logo',1400,600,'#008822');
  await wait('window.lastImageAlert?.includes("合成画像保存失敗")','original failure');
  assert.equal(await currentRef('logo'),logo);
  await run('imageFault.original=false;imageFault.processed=true;void 0');
  await choose('logo',1400,600,'#008822');
  await wait('Boolean(document.querySelector("[data-crop-confirm]"))','processed failure crop');
  await clickSelector('[data-crop-confirm]');
  await wait('document.querySelector("[data-crop-error]")?.textContent.includes("合成画像保存失敗")','processed failure');
  assert.equal(await currentRef('logo'),logo);
  await clickSelector('[data-crop-cancel]');
  await run('imageFault.processed=false;void 0');

  // A portrait seal cannot be confirmed at 30 mm; it can be saved at 5 mm.
  await choose('seal',300,900);
  await wait('Boolean(document.querySelector("[data-crop-confirm]"))','portrait crop');
  await clickSelector('[data-crop-confirm]');
  await wait('document.querySelector("[data-crop-error]")?.textContent.includes("高さは30mm")','height guard');
  assert.equal(await currentRef('seal'),seal);
  await clickSelector('[data-crop-cancel]');
  await width(5);
  await choose('seal',300,900);
  const portrait = await crop('seal');
  const portraitInfo = await version(portrait);
  assert.equal(portraitInfo.processed.width,210);
  assert.equal(portraitInfo.processed.height,630);
  await run('document.querySelector("[data-seal-width]").value="30"');
  await clickSelector('[data-seal-width-confirm]');
  await wait('document.querySelector("[data-seal-width-status]").textContent.includes("高さは30mm")','width height guard');
  assert.equal(await run('getSelectedIssuer().sealDisplayWidthMm'),5);
  assert.equal(await currentRef('seal'),portrait);

  // A second issuer can share the same immutable image version without modifying the first issuer.
  await clickSelector('[data-issuer-add]');
  await field('[data-issuer-field="name"]','画像発行者B');
  const second = await run('getSelectedIssuer().id');
  assert.equal(await run('document.querySelector("[data-seal-width]").value'),'5');
  await choose('logo',1400,600);
  const duplicate = await crop('logo');
  assert.equal(duplicate,logo);
  const duplicateInfo = await version(duplicate);
  assert.equal(duplicateInfo.original.id,logoInfo.original.id);
  assert.equal(duplicateInfo.processed.id,logoInfo.processed.id);
  await choose('seal',32,32);
  const tiny = await crop('seal');
  assert.ok((await version(tiny)).processed.width<32);
  await clickSelector('[data-image-recrop="seal"]');
  const tinyRecrop = await crop('seal',40);
  assert.notEqual(tinyRecrop,tiny);
  assert.equal((await version(tinyRecrop)).original.id,(await version(tiny)).original.id);
  await selectIssuer(first);
  assert.equal(await currentRef('logo'),logo);
  assert.equal(await currentRef('seal'),portrait);
  await clickSelector('[data-image-recrop="logo"]');
  const recropped = await crop('logo',40);
  assert.notEqual(recropped,logo);
  assert.equal((await version(recropped)).original.id,logoInfo.original.id);

  await run('imageFault.save=true;void 0');
  await save();
  await wait('document.querySelector("[data-issuer-storage-status]").textContent.includes("合成画像保存失敗")','master save failed');
  assert.equal(await currentRef('logo'),recropped);
  assert.equal(await currentRef('seal'),portrait);
  assert.deepEqual((await state()).data.issuers,[]);
  await run('imageFault.save=false;void 0');
  await save(); await saved();
  const persisted = (await state()).data.issuers.find(r=>r.id===first);
  assert.deepEqual(persisted.logo,{versionId:recropped});
  assert.deepEqual(persisted.seal,{versionId:portrait});
  assert.equal(persisted.bankAccounts[0].accountNumber,'12345');
  assert.equal(persisted.sealDisplayWidthMm,5);
  await run('closeSettingsModal()');

  // A historical invoice uses the old immutable refs. Its snapshot survives later master changes/deletion.
  const historical = await run(`(async()=>{const c=createCloudImageClient(cloudAuthClient.imageEndpoint),s=cloudAuthClient.getQaSession();return {logo:await c.restore(s,${JSON.stringify(logo)},'logo'),seal:await c.restore(s,${JSON.stringify(seal)},'seal')}})()`);
  await run(`Object.assign(appState.meta,${JSON.stringify({subject:'画像履歴',issuerLogo:historical.logo,issuerSeal:historical.seal,issuerSealDisplayWidthMm:21,issuerSealDisplayWidth:79})});void 0`);
  await click('cloud-invoice-save');
  await wait('document.getElementById("cloud-invoice-status").textContent.includes("新規保存しました")','historical saved');
  const invoiceId=(await api('invoices')).invoices[0].id;
  const snapshot=(await api('invoices',{id:invoiceId})).appState;
  await openSettings(); await selectIssuer(first);
  await clickSelector('[data-image-remove="logo"]');
  await clickSelector('[data-image-remove="seal"]');
  assert.equal(await currentRef('logo'),null);
  assert.equal(await currentRef('seal'),null);
  await api('masters',{resource:'issuers'},{operations:[{op:'update',id:first,expectedRevision:persisted.revision,data:{name:'外部更新'}}]});
  await save();
  await wait('document.querySelector("[data-issuer-storage-status]").textContent.includes("入力内容は保持")','master revision conflict');
  assert.equal(await currentRef('logo'),null);
  assert.equal((await api('masters',{resource:'issuers',id:first})).record.logo.versionId,recropped);
  await clickSelector('[data-issuer-discard]');
  await wait('canUseIssuerSettings()','conflict refresh');
  await selectIssuer(first);
  await waitPreview('logo'); await waitPreview('seal');
  await run('closeSettingsModal();window.beforeIssuerReload=true;void 0');
  await send('Page.reload');
  await wait('!window.beforeIssuerReload&&document.readyState==="complete"&&typeof canUseIssuerSettings==="function"&&canUseIssuerSettings()','reload restore');
  await configureDialogs();
  await openSettings(); await selectIssuer(first);
  await waitPreview('logo'); await waitPreview('seal');
  assert.equal(await currentRef('logo'),recropped);
  assert.equal(await currentRef('seal'),portrait);
  await run('closeSettingsModal()');
  await logout(); await login(b);
  assert.equal(await run('cloudIssuerImageCache.size'),0);
  await openSettings();
  assert.equal(await run('issuerEditorList().length'),0);
  const rejected=await run(`createCloudImageClient(cloudAuthClient.imageEndpoint).restore(cloudAuthClient.getQaSession(),${JSON.stringify(logo)},'logo').then(()=>false,e=>e.status===404)`);
  assert.equal(rejected,true);
  await run('closeSettingsModal()'); await logout(); await login(a);
  await openSettings(); await selectIssuer(first);
  await waitPreview('logo'); await waitPreview('seal');

  // Hold a real processed-image response across expiry. The old completion cannot overwrite a retained draft.
  await clickSelector('[data-image-remove="seal"]');
  await run(`(()=>{const actual=window.fetch.bind(window);window.delayedCrop=null;window.fetch=async(input,options={})=>{const u=new URL(input,location.href);const response=await actual(input,options);if(u.searchParams.get('mode')==='images'&&u.searchParams.get('action')==='processed')await new Promise(r=>window.delayedCrop=r);return response}})()`);
  await choose('logo',800,400,'#0000aa');
  await wait('Boolean(document.querySelector("[data-crop-confirm]"))','delayed crop');
  await clickSelector('[data-crop-confirm]');
  await wait('Boolean(window.delayedCrop)','processed response held');
  await run(`(async()=>{const s=await cloudAuthClient.getSession();await fetch(${JSON.stringify(endpoint.href+'?mode=session')},{method:'POST',body:new URLSearchParams({action:'logout',csrf:s.csrf})});void cloudMasters.reload()})()`);
  await wait('!canUseIssuerSettings()&&document.getElementById("settings-modal-backdrop").hidden','expired image editor');
  assert.equal(await run('cloudIssuerImageCache.size'),0);
  await login(b);
  await run('window.delayedCrop();window.delayedCrop=null;void 0');
  await openSettings();
  assert.equal(await run('issuerEditorList().length'),0);
  assert.equal(await run('cloudIssuerImageCache.size'),0);
  await run('closeSettingsModal()'); await logout(); await login(a);
  await openSettings(); await selectIssuer(first);
  await waitPreview('logo');
  assert.equal(await currentRef('logo'),recropped);
  assert.equal(await currentRef('seal'),null);
  await clickSelector('[data-image-remove="logo"]');
  await save(); await saved();
  const removed=(await state()).data.issuers.find(r=>r.id===first);
  assert.equal(removed.logo,null);
  assert.equal(removed.seal,null);
  assert.deepEqual((await api('invoices',{id:invoiceId})).appState,snapshot);
  for (const ref of [logo,seal,portrait,recropped,tiny,tinyRecrop]) await version(ref);
});
