'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { test } = require('node:test');
const { waitFor, connect } = require('./browser-cdp.cjs');

test('事業・個人管理の発行者・口座を実Chrome/PHP/DBで保存する', { timeout: 120000 }, async t => {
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
  const directory = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'invoice-issuer-browser-'));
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
    assert.equal(await run('canLeaveCustomerSettings()'), true);
    await click('open-account-menu');
    await wait(`${button('ログアウト')}&&!${button('ログアウト')}.disabled`, 'logout enabled');
    await run(`${button('ログアウト')}.click();void 0`);
    try {
      await wait(`${element('header-account-status')}.textContent==="未ログイン"`, 'logged out');
    } catch (error) {
      const status = await run('({accountStatus:document.getElementById("header-account-status").textContent,authError:document.getElementById("cloud-auth-error").textContent,issuerDirty:issuerStorageHasChanges(),customerEditing:Boolean(cloudCustomerDraft),invoiceDirty:getInvoiceIsDirty(),transitionOpen:!document.getElementById("invoice-transition-backdrop").hidden})');
      throw new Error(error.message + ': ' + JSON.stringify(status));
    }
    assert.equal(await run('document.getElementById("settings-tab-company").disabled'), true);
  }
  const api = (mode, params, body) => run(`(async()=>{const c=cloudAuthClient;return c.qaRequest(c.getQaSession(),${JSON.stringify(endpoint.href+'?mode=') }+${JSON.stringify(mode)},${JSON.stringify(params||{})},${body===undefined?'undefined':JSON.stringify(JSON.stringify(body))},${body===undefined?'undefined':'"application/json"'})})()`);
  assert.equal(await run('document.getElementById("settings-tab-company").disabled'), true);
  await login(a);
  await configureDialogs();
  assert.equal(await run('!canUseSavedData()&&!document.getElementById("settings-tab-clients").disabled&&!document.getElementById("select-customer-btn").disabled'), true);
  await openSettings();
  await clickSelector('[data-issuer-add]');
  await field('[data-issuer-field="name"]', '発行者A1');
  await field('[data-issuer-field="address"]', '合成住所');
  const first = await run('getSelectedIssuer().id');
  for (const [index, number] of [[0,'00123'],[1,'00456']]) {
    await clickSelector('[data-bank-add]');
    const account = await run('getSelectedIssuer().bankAccounts['+index+'].id');
    await field('[data-bank-id="'+account+'"][data-bank-field="accountNumber"]', number);
  }
  await clickSelector('[data-issuer-add]');
  await field('[data-issuer-field="name"]', '発行者A2');
  const second = await run('getSelectedIssuer().id');
  await clickSelector('[data-bank-add]');
  await field('[data-bank-field="bankName"]', '別発行者銀行');
  assert.deepEqual((await state()).data.issuers, []);
  await run('closeSettingsModal()');
  assert.equal(await run('document.getElementById("settings-modal-backdrop").hidden'), false);
  await click('open-account-menu');
  assert.equal(await run('document.getElementById("account-menu-dialog").open'), false);
  assert.equal(await run('document.getElementById("header-account-status").textContent'), 'ログイン済み');
  // Simulate failed transport without changing the local test DB.
  await run(`(()=>{const actual=window.fetch.bind(window);window.failIssuerSave=true;window.fetch=(input,options={})=>{const url=new URL(input,location.href);return failIssuerSave&&url.searchParams.get('mode')==='masters'&&options.method==='POST'?Promise.resolve(new Response(JSON.stringify({error:'合成保存失敗'}),{status:503,headers:{'Content-Type':'application/json'}})):actual(input,options)}})()`);
  await save();
  await wait('document.querySelector("[data-issuer-storage-status]").textContent.includes("合成保存失敗")', 'failure retained');
  assert.equal(await run('getSelectedIssuer().name'), '発行者A2');
  assert.deepEqual((await state()).data.issuers, []);
  await run('failIssuerSave=false');
  await field('[data-issuer-field="name"]', 'x'.repeat(256));
  await save();
  await wait('document.querySelector("[data-issuer-storage-status]").textContent.includes("文字列または長さが不正")', 'validation failed');
  assert.equal(await run('getSelectedIssuer().name.length'), 256);
  assert.deepEqual((await api('masters',{resource:'issuers'})).records, []);
  await field('[data-issuer-field="name"]', '発行者A2');
  await save();
  await saved();
  let records = (await state()).data.issuers;
  assert.equal(records.length, 2);
  assert.deepEqual(records.find(r=>r.id===first).bankAccounts.map(b=>b.accountNumber), ['00123','00456']);
  assert.equal(records.find(r=>r.id===second).bankAccounts[0].bankName, '別発行者銀行');
  await run(`(async()=>{const row=await cloudMasters.get('issuers',${JSON.stringify(second)});
    await cloudMasters.update('issuers',row.id,row.revision,{bankAccounts:[...row.bankAccounts,{
      id:createIssuerBankId(),name:'',bankName:'静岡',bankType:'銀行',branchName:'本店',accountType:'普通',accountNumber:'0000010',accountHolder:'合成名義'
    }]})})()`);
  await selectIssuer(second);
  assert.equal(await run('document.querySelectorAll("[data-bank-card]")[1].querySelector("strong").textContent'),'静岡銀行');
  assert.equal(await run('document.querySelectorAll("[data-bank-card]")[0].querySelector("strong").textContent'),'別発行者銀行');
  assert.equal(await run('document.querySelectorAll("[data-bank-card]")[1].querySelector("[data-bank-field=name]")===null'),true);
  await field('[data-bank-field="branchName"]','旧支店');
  await save();await saved();
  const kept=(await state()).data.issuers.find(r=>r.id===second).bankAccounts;
  assert.equal(kept[1].bankType,'銀行');assert.equal(kept[0].bankName,'別発行者銀行');assert.equal(Object.hasOwn(kept[0],'bankType'),false);
  await run('closeSettingsModal()');

  // Seed approved image references through the real image API; text/口座 edits must preserve them.
  const images = await run(`(async()=>{const c=document.createElement('canvas');c.width=c.height=32;c.getContext('2d').fillRect(0,0,16,16);const blob=await new Promise(r=>c.toBlob(r,'image/png'));const session=cloudAuthClient.getQaSession(),client=createCloudImageClient(cloudAuthClient.imageEndpoint);const original=await client.registerOriginal(session,blob);const logo=await client.register(session,'logo',original,c.toDataURL()),seal=await client.register(session,'seal',original,c.toDataURL());return {logo,seal}})()`);
  await run(`cloudMasters.update('issuers',${JSON.stringify(first)},'1',${JSON.stringify({logo:{versionId:images.logo.versionId},seal:{versionId:images.seal.versionId},sealDisplayWidthMm:21})})`);
  await run(`Object.assign(appState.meta,${JSON.stringify({subject:'保存済み請求書',issuerName:'旧発行者',issuerLogo:images.logo,issuerSeal:images.seal,issuerSealDisplayWidthMm:21,issuerSealDisplayWidth:79})});void 0`);
  await click('save-invoice-btn');
  await wait('document.getElementById("cloud-invoice-status").textContent.includes("新規保存しました")','invoice saved');
  const invoiceId = (await api('invoices')).invoices[0].id;
  const invoiceBefore = (await api('invoices',{id:invoiceId})).appState;
  await openSettings();
  await selectIssuer(first);
  assert.equal(await run('!document.querySelector("[data-seal-width]").disabled&&!document.querySelector("[data-seal-width-confirm]").disabled&&!!document.querySelector("[data-image-upload]")&&!!document.querySelector("[data-image-remove]")'), true);
  await wait('document.querySelectorAll("[data-image-preview] img").length===2', 'master images displayed');
  await field('[data-issuer-field="name"]', '発行者A1更新');
  const firstBank = records.find(r=>r.id===first).bankAccounts[0].id;
  const secondBank = records.find(r=>r.id===first).bankAccounts[1].id;
  await field('[data-bank-id="'+firstBank+'"][data-bank-field="accountNumber"]','99999');
  await clickSelector('[data-bank-delete="'+secondBank+'"]');
  await save();
  await saved();
  const afterImage = (await state()).data.issuers.find(r=>r.id===first);
  assert.deepEqual(afterImage.logo,{versionId:images.logo.versionId});
  assert.deepEqual(afterImage.seal,{versionId:images.seal.versionId});
  assert.equal(afterImage.sealDisplayWidthMm,21);
  assert.equal(afterImage.sealDisplayWidth,79);
  assert.deepEqual(afterImage.bankAccounts.map(b=>b.accountNumber),['99999']);

  // A concurrent update to the second issuer must roll back the whole multi-issuer write.
  await field('[data-issuer-field="name"]','ロールバック対象');
  await selectIssuer(second);
  await field('[data-issuer-field="name"]','競合中の編集');
  await api('masters',{resource:'issuers'},{operations:[{op:'update',id:second,expectedRevision:(await state()).data.issuers.find(r=>r.id===second).revision,data:{name:'外部更新'}}]});
  await save();
  await wait('document.querySelector("[data-issuer-storage-status]").textContent.includes("入力内容は保持")','revision conflict');
  assert.equal(await run('getSelectedIssuer().name'),'競合中の編集');
  const actualFirst = (await api('masters',{resource:'issuers',id:first})).record;
  assert.equal(actualFirst.name,'発行者A1更新');
  assert.equal((await api('masters',{resource:'issuers',id:second})).record.name,'外部更新');
  await clickSelector('[data-issuer-discard]');
  await wait('canUseIssuerSettings()','reload after discard');
  assert.equal(await run('getSelectedIssuer().name'),'外部更新');
  await run('closeSettingsModal()');
  await run('window.beforeIssuerReload=true;void 0');
  await send('Page.reload');
  await wait('!window.beforeIssuerReload&&document.readyState==="complete"&&typeof canUseIssuerSettings==="function"&&canUseIssuerSettings()','reload restore');
  await configureDialogs();
  await openSettings();
  await selectIssuer(first);
  assert.equal(await run('getSelectedIssuer().bankAccounts[0].accountNumber'),'99999');
  await run('closeSettingsModal()');
  // Reproduce a late 401 arriving after the logout POST has succeeded but before its response is processed.
  await run(`(()=>{const actual=window.fetch.bind(window);let release;window.fetch=async(input,options={})=>{const u=new URL(input,location.href);if(u.searchParams.get('action')==='logout-race-test')return new Promise(resolve=>{release=resolve});const response=await actual(input,options);if(u.searchParams.get('mode')==='session'&&options.method==='POST'&&options.body?.get('action')==='logout'&&release){release(new Response(JSON.stringify({error:'合成の旧画像401'}),{status:401,headers:{'Content-Type':'application/json'}}));release=null;await new Promise(resolve=>setTimeout(resolve,50));}return response};void cloudAuthClient.qaRequest(cloudAuthClient.getQaSession(),cloudAuthClient.imageEndpoint,{action:'logout-race-test'}).catch(()=>{});})()`);
  await logout();
  await login(b);
  await openSettings();
  assert.equal(await run('issuerEditorList().length'),0);
  await run('closeSettingsModal()');
  await logout();
  await login(a);
  await openSettings();
  await selectIssuer(first);
  assert.equal(await run('getSelectedIssuer().name'),'発行者A1更新');
  // Expire the current session with a dirty master; only the original account can recover it.
  await field('[data-issuer-field="name"]','認証切れ保留');
  await run(`(async()=>{const s=await cloudAuthClient.getSession();await fetch(${JSON.stringify(endpoint.href+'?mode=session')},{method:'POST',body:new URLSearchParams({action:'logout',csrf:s.csrf})});void cloudMasters.reload()})()`);
  await wait('!canUseIssuerSettings()&&document.getElementById("settings-modal-backdrop").hidden','expired editor closed');
  assert.equal(await run('document.getElementById("company-settings-root").textContent'), '');
  await login(b);
  await openSettings();
  assert.equal(await run('issuerEditorList().length'),0);
  await run('closeSettingsModal()');
  await logout();
  await login(a);
  await openSettings();
  await selectIssuer(first);
  assert.equal(await run('getSelectedIssuer().name'),'認証切れ保留');
  await clickSelector('[data-issuer-discard]');
  await wait('canUseIssuerSettings()','discard recovered edit');
  await selectIssuer(first);
  await clickSelector('[data-issuer-delete]');
  await save();
  await saved();
  assert.equal((await state()).data.issuers.length,1);
  assert.deepEqual((await api('invoices',{id:invoiceId})).appState,invoiceBefore);
  await api('images',{action:'version',id:images.logo.versionId});
  await api('images',{action:'version',id:images.seal.versionId});
});
