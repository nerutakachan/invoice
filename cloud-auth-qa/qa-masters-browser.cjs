'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID, randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');
const { test } = require('node:test');
const { waitFor, connect } = require('./browser-cdp.cjs');

test('クラウド管理通信・利用条件・セッション境界を実Chrome/PHP/DBで確認する', { timeout: 120000 }, async t => {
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
  const directory = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'invoice-master-browser-'));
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
  // Only the injected failure/delay responses are simulated. All ordinary requests use the real QA server.
  await run(`(()=>{
    const original=window.fetch.bind(window);
    window.fault={failMasters:false,failSave:false,failLoginOnce:false,hold:null,held:null};
    window.fetch=async(input,options={})=>{
      const url=new URL(input,location.href),mode=url.searchParams.get('mode');
      if(mode==='session'&&fault.failLoginOnce&&options.body?.get('action')==='login'){
        fault.failLoginOnce=false;
        return new Response(JSON.stringify({error:'合成CSRF不一致'}),{status:403,headers:{'Content-Type':'application/json'}});
      }
      if(mode==='masters'&&fault.failMasters) return new Response(JSON.stringify({error:'合成管理通信失敗'}),{status:503,headers:{'Content-Type':'application/json'}});
      if(mode==='invoices'&&options.method==='POST'&&fault.offline) throw new TypeError('合成オフライン');
      if(mode==='invoices'&&options.method==='POST'&&fault.failSave) return new Response(JSON.stringify({error:'合成保存失敗'}),{status:503,headers:{'Content-Type':'application/json'}});
      const hold=fault.hold && mode===fault.hold.mode && (!fault.hold.resource||url.searchParams.get('resource')===fault.hold.resource) && (!fault.hold.method||options.method===fault.hold.method);
      if(hold) fault.hold=null;
      const response=await original(input,options);
      if(hold) await new Promise(resolve=>{fault.held=resolve});
      return response;
    };
  })()`);
  async function login(account) {
    await click('open-account-menu');
    await wait(`${button('ログイン')}&&!${button('ログイン')}.disabled`, 'login enabled');
    await run(`${button('ログイン')}.click();void 0`);
    await run(`(()=>{const f=${element('cloud-login-form')};f.elements.email.value=${JSON.stringify(account.email)};f.elements.password.value=${JSON.stringify(account.password)};f.requestSubmit()})()`);
    await wait(`${element('account-menu-button-label')}.textContent===${JSON.stringify(account.name)}&&!${element('save-invoice-btn')}.hidden`, 'logged in');
  }
  async function logout() {
    await click('open-account-menu');
    await wait(`${button('ログアウト')}&&!${button('ログアウト')}.disabled`, 'logout enabled');
    await run(`${button('ログアウト')}.click();void 0`);
  }
  const id = prefix => prefix + '_' + randomBytes(16).toString('hex');
  const customer = id('customer'), issuer = id('issuer'), bank = id('bank'), bank2 = id('bank');
  assert.equal(await run('canUseCloudMasterData()||canUseSavedData()'), false);
  await run('appState.meta.subject="未ログイン下書き";fault.failMasters=true;void 0');
  await login(a);
  await wait('cloudMasters.getState().phase==="error"', 'first read failed');
  assert.equal((await state()).data, null);
  assert.equal(await run('appState.meta.subject'), '未ログイン下書き');
  assert.equal(await run('canUseCloudMasterData()||canUseSavedData()'), false);
  assert.equal(await run('document.getElementById("settings-tab-company").disabled'), true);
  await run('fault.failMasters=false;fault.hold={mode:"masters",resource:"issuers"};void cloudMasters.reload()');
  await wait('cloudMasters.getState().phase==="loading"&&Boolean(fault.held)', 'reading paused');
  assert.equal(await run('canUseCloudMasterData()'), false);
  assert.equal(await run('document.getElementById("settings-tab-company").disabled'), true);
  await run('fault.held();fault.held=null;void 0');
  await wait('canUseCloudMasterData()', 'empty master ready');
  assert.deepEqual((await state()).data.customers, []);
  assert.deepEqual((await state()).data.issuers, []);
  assert.equal((await state()).data.businessSettings.exists, false);
  assert.equal(await run(`!canUseSavedData()&&!${element('settings-tab-company')}.disabled&&!${element('settings-tab-clients')}.disabled&&!${element('select-customer-btn')}.disabled`), true);

  await run(`cloudMasters.create('customers',${JSON.stringify(customer)},{name:'本人取引先'})`);
  await run(`cloudMasters.saveIssuers([{op:'create',id:${JSON.stringify(issuer)},data:{name:'本人発行者',bankAccounts:[{id:${JSON.stringify(bank)},accountNumber:'001'},{id:${JSON.stringify(bank2)},accountNumber:'002'}]}}])`);
  const issuerRecord = await run(`cloudMasters.get('issuers',${JSON.stringify(issuer)})`);
  assert.deepEqual(issuerRecord.bankAccounts.map(account => account.id), [bank, bank2]);
  const updatedIssuer = await run(`cloudMasters.saveIssuers([{op:'update',id:${JSON.stringify(issuer)},expectedRevision:'1',data:{bankAccounts:[{id:${JSON.stringify(bank2)}},{id:${JSON.stringify(bank)}}]}}])`);
  assert.deepEqual(updatedIssuer.records[0].bankAccounts.map(account => account.id), [bank2, bank]);
  assert.equal(updatedIssuer.records[0].revision, '2');
  await run('cloudMasters.saveBusinessSettings({},null)');
  assert.equal((await run('cloudMasters.getBusinessSettings()')).revision, '1');
  assert.equal((await run('cloudMasters.saveBusinessSettings({},"1")')).records[0].revision, '2');
  const customerRecord = await run(`cloudMasters.get('customers',${JSON.stringify(customer)})`);
  assert.equal(customerRecord.revision, '1');
  const updated = await run(`cloudMasters.update('customers',${JSON.stringify(customer)},'1',{name:'更新済み取引先'})`);
  assert.equal(updated.records[0].revision, '2');
  assert.equal(await run(`cloudMasters.update('customers',${JSON.stringify(customer)},'1',{name:'古い変更'}).then(()=>false,e=>e.status===409)`), true);
  assert.equal((await state()).data.customers[0].name, '更新済み取引先');
  const additional = Array.from({ length: 100 }, (_, i) => ({op:'create',id:id('customer'),data:{name:`追加 ${i}`}}));
  await run(`(async()=>{const s=cloudAuthClient.getQaSession();return cloudAuthClient.qaRequest(s,cloudAuthClient.masterEndpoint,{resource:'customers'},JSON.stringify({operations:${JSON.stringify(additional)}}),'application/json')})()`);
  assert.equal(await run('cloudMasters.reload()'), true);
  assert.equal((await state()).data.customers.length, 101);
  assert.equal((await run('cloudMasters.list("customers")')).length, 101);
  await run(`cloudMasters.remove('customers',${JSON.stringify(additional[0].id)},'1')`);
  assert.equal((await state()).data.customers.length, 100);
  await run('fault.failMasters=true;void cloudMasters.reload()');
  await wait('cloudMasters.getState().phase==="error"', 'reload failed');
  assert.equal((await state()).data.customers.length, 100);
  assert.equal(await run('canUseCloudMasterData()'), false);
  await run('fault.failMasters=false;void cloudMasters.reload()');
  await wait('canUseCloudMasterData()', 'retry ready');

  // Start a real old-account read and hold its response across logout and login.
  await run('fault.hold={mode:"masters",resource:"customers"};void cloudMasters.reload()');
  await wait('Boolean(fault.held)', 'old response held');
  await logout();
  await wait(`!${element('invoice-transition-backdrop')}.hidden`, 'unsaved dialog');
  await run(`document.querySelector('#invoice-transition-backdrop [onclick="cancelInvoiceTransition()"]').click()`);
  assert.equal(await run('appState.meta.subject'), '未ログイン下書き');
  await logout();
  await wait(`!${element('invoice-transition-backdrop')}.hidden`, 'unsaved dialog again');
  await run('fault.failSave=true;void 0');
  await click('invoice-transition-save-btn');
  await wait(`${element('cloud-invoice-transition-status')}.textContent.includes('合成保存失敗')`, 'save failed');
  assert.equal(await run('appState.meta.subject'), '未ログイン下書き');
  assert.equal(await run(`${element('account-menu-button-label')}.textContent`), a.name);
  await run('fault.failSave=false;void 0');
  await click('invoice-transition-save-btn');
  await wait(`${element('header-account-status')}.textContent==="未ログイン"`, 'logged out after save');
  assert.equal((await state()).data, null);
  assert.equal(await run('appState.meta.subject'), '');
  await login(b);
  await wait('canUseCloudMasterData()', 'B ready');
  assert.equal((await state()).data.customers.length, 0);
  assert.deepEqual((await state()).data.issuers, []);
  assert.equal((await state()).data.businessSettings.exists, false);
  await run('fault.held();fault.held=null;void 0');
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal((await state()).data.customers.length, 0);
  assert.equal(await run('appState.meta.subject'), '');
  await run('appState.meta.subject="B破棄";void 0');
  await logout();
  await wait(`!${element('invoice-transition-backdrop')}.hidden`, 'discard dialog');
  await click('invoice-transition-discard-btn');
  await wait(`${element('header-account-status')}.textContent==="未ログイン"`, 'logged out after discard');
  assert.equal(await run('appState.meta.subject'), '');

  // Exercise the real two-click reset and the same transition dialog as new/open/logout.
  await login(a);
  await wait('canUseCloudMasterData()', 'A ready again');
  const reset = async () => {
    await click('reset-btn');
    assert.equal(await run(element('reset-btn')+'.dataset.armed'), 'true');
    await click('reset-btn');
  };
  const confirmOpen = '!' + element('invoice-transition-backdrop') + '.hidden';
  const initial = await run('JSON.stringify(cloneInvoiceState(createFreshState()))');
  await reset();
  assert.equal(await run(confirmOpen),false);
  assert.equal(await run('JSON.stringify(cloneInvoiceState(appState))'),initial);
  await run('appState.meta.subject="リセット前";noteInvoiceStateChanged();void 0');
  await reset();
  assert.equal(await run(confirmOpen + '&&!document.getElementById("invoice-transition-save-btn").hidden'),true);
  await run('document.querySelector("#invoice-transition-backdrop .btn-ghost").click()');
  assert.equal(await run('appState.meta.subject'), 'リセット前');
  await reset();
  await click('invoice-transition-discard-btn');
  assert.equal(await run('JSON.stringify(cloneInvoiceState(appState))'),initial);
  await run('appState.meta.subject="新規リセット保護";noteInvoiceStateChanged();fault.failSave=true;void 0');
  await reset();
  await click('invoice-transition-save-btn');
  await wait(element('cloud-invoice-transition-status')+'.textContent.includes("合成保存失敗")','reset save failed');
  assert.equal(await run(confirmOpen+'&&getInvoiceIsDirty()&&appState.meta.subject==="新規リセット保護"'),true);
  await run('fault.failSave=false;fault.offline=true;void 0');
  await click('invoice-transition-save-btn');
  await wait(element('cloud-invoice-transition-status')+'.textContent.includes("合成オフライン")','reset network failure');
  assert.equal(await run(confirmOpen+'&&getInvoiceIsDirty()&&appState.meta.subject==="新規リセット保護"'),true);
  await run('fault.offline=false;fault.hold={mode:"invoices",method:"POST"};void 0');
  await click('invoice-transition-save-btn');
  await wait('Boolean(fault.held)','transition waiting for save');
  await run('saveAndContinueInvoiceTransition();discardAndContinueInvoiceTransition();createNewInvoice();document.getElementById("reset-btn").click();void 0');
  assert.equal(await run(confirmOpen+'&&appState.meta.subject==="新規リセット保護"&&document.getElementById("invoice-transition-discard-btn").disabled'),true);
  await run('fault.held();fault.held=null;void 0');
  await wait('!pendingInvoiceTransition&&!cloudInvoiceBoundary.isBusy()','saved then reset');
  assert.equal(await run('JSON.stringify(cloneInvoiceState(appState))'),initial);
  assert.equal(await run('cloudInvoiceBoundary.currentId()'),null);
  const savedList = () => run('cloudAuthClient.qaRequest(cloudAuthClient.getQaSession(),cloudAuthClient.invoiceEndpoint)');
  const saved = (await savedList()).invoices.filter(row=>row.subject==='新規リセット保護');
  assert.equal(saved.length,1);
  await click('open-invoice-manager');
  await wait('!!document.querySelector("#invoice-list [data-invoice-open]")&&!cloudInvoiceBoundary.isBusy()','reset list');
  await run(`[...document.querySelectorAll('#invoice-list [data-invoice-open]')].find(b=>b.dataset.invoiceOpen===${JSON.stringify(saved[0].id)}).click()`);
  await wait('appState.meta.subject==="新規リセット保護"','load after reset');
  // Cancelling each pending switch must keep both the draft and the original overwrite target.
  await run('appState.meta.subject="切替保留";noteInvoiceStateChanged();window.confirm=()=>true;void 0');
  await click('open-invoice-manager');
  await wait('!!document.querySelector("#invoice-list .is-current [data-invoice-delete]")&&!cloudInvoiceBoundary.isBusy()','current row');
  for (const control of ['#invoice-new-btn','#invoice-list .is-current [data-invoice-delete]','#invoice-list .invoice-list-item:not(.is-current) [data-invoice-open]']) {
    await run(`document.querySelector(${JSON.stringify(control)}).click();void 0`);
    await wait(confirmOpen, 'dirty confirmation for '+control);
    await run('document.querySelector("#invoice-transition-backdrop .btn-ghost").click();void 0');
    assert.equal(await run('appState.meta.subject'),'切替保留');
    assert.equal(await run('cloudInvoiceBoundary.currentId()'),saved[0].id);
  }
  await run('closeInvoiceManager();fault.hold={mode:"invoices",method:"POST"};void 0');
  await reset();
  await click('invoice-transition-save-btn');
  await wait('Boolean(fault.held)','overwrite awaiting response');
  await run('appState.meta.subject="遅延中の追加入力";noteInvoiceStateChanged();fault.held();fault.held=null;void 0');
  await wait('!cloudInvoiceBoundary.isBusy()&&!pendingInvoiceTransition.saving','hold newer changes');
  assert.equal(await run(confirmOpen+'&&getInvoiceIsDirty()&&appState.meta.subject==="遅延中の追加入力"'),true);
  await run('document.querySelector("#invoice-transition-backdrop .btn-ghost").click();void 0');
  await run('appState.meta.subject="上書きリセット保護";noteInvoiceStateChanged();void 0');
  await reset();
  await click('invoice-transition-save-btn');
  await wait('!pendingInvoiceTransition&&!cloudInvoiceBoundary.isBusy()','overwrite then reset');
  assert.equal((await savedList()).invoices.find(row=>row.id===saved[0].id).subject,'上書きリセット保護');
  assert.equal(await run('JSON.stringify(cloneInvoiceState(appState))'),initial);
  await click('open-invoice-manager');
  await wait('!cloudInvoiceBoundary.isBusy()','new from list');
  await click('invoice-new-btn');
  assert.equal(await run('appState.items.length'),0);
  // Expire during save-and-reset. Its late response may not affect B.
  await run('appState.meta.subject="期限切れ保留";fault.hold={mode:"invoices",method:"POST"};void 0');
  await reset();
  await click('invoice-transition-save-btn');
  await wait('Boolean(fault.held)', 'old save response held');
  await run(`(async()=>{const s=await cloudAuthClient.getSession();await fetch(${JSON.stringify(endpoint.href+'?mode=session')},{method:'POST',body:new URLSearchParams({action:'logout',csrf:s.csrf})});void cloudMasters.reload()})()`);
  await wait('cloudMasters.getState().phase==="unavailable"', 'expired');
  assert.equal(await run('appState.meta.subject'), '');
  await run('fault.failLoginOnce=true;void 0');
  await login(b);
  await wait('canUseCloudMasterData()', 'B after expiry');
  assert.equal(await run('pendingInvoiceTransition===null&&document.getElementById("invoice-transition-backdrop").hidden&&!document.getElementById("invoice-transition-discard-btn").disabled'),true);
  await run('fault.held();fault.held=null;void 0');
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(await run('appState.meta.subject'), '');
  assert.equal(await run('cloudInvoiceBoundary.hasRecovery()'), false);
  assert.equal((await state()).data.customers.length, 0);
  await logout();
  await wait(`${element('header-account-status')}.textContent==="未ログイン"`, 'B logout');
  await login(a);
  await wait('canUseCloudMasterData()', 'A recovery login');
  assert.equal(await run('Boolean(cloudAuthClient.getQaSession().accountId)'), true);
  assert.equal(await run('appState.meta.subject'), '期限切れ保留');
});
