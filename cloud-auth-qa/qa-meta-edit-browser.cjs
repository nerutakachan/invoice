'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { test } = require('node:test');
const { waitFor, connect } = require('./browser-cdp.cjs');

test('請求先編集用コピーとアカウント別プレビュー設定を実Chrome/PHP/DBで確認する', { timeout: 180000 }, async t => {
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
  const directory = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'invoice-meta-edit-browser-'));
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
  const field = (name,value) => run(`(()=>{const input=${element(name)};const panel=input.closest('[role="tabpanel"]');document.getElementById(panel.getAttribute('aria-labelledby')).click();input.value=${JSON.stringify(value)};input.dispatchEvent(new Event(input.tagName==='SELECT'?'change':'input',{bubbles:true}))})()`);
  const waitPreview = value => wait(`document.getElementById('paper-frame').textContent.includes(${JSON.stringify(value)})`,'preview');
  const committed = () => run('structuredClone(appState.meta)');
  const current = () => run('structuredClone(getInvoiceEditMeta())');
  async function login(account) {
    await click('open-account-menu');
    await wait(`${button('ログイン')}&&!${button('ログイン')}.disabled`,'login enabled');
    await run(`${button('ログイン')}.click();void 0`);
    await run(`(()=>{const f=${element('cloud-login-form')};f.elements.email.value=${JSON.stringify(account.email)};f.elements.password.value=${JSON.stringify(account.password)};f.requestSubmit()})()`);
    await wait(`${element('account-menu-button-label')}.textContent===${JSON.stringify(account.name)}&&canUseCloudMasterData()`,'login ready');
  }
  async function logout() {
    await click('open-account-menu'); await wait(`${button('ログアウト')}&&!${button('ログアウト')}.disabled`,'logout enabled');
    await run(`${button('ログアウト')}.click();void 0`);
    await wait(element('header-account-status')+'.textContent==="未ログイン"','logout');
  }
  const dialogs = () => run('window.confirmCount=0;window.allowDiscard=true;window.confirm=()=>{confirmCount++;return allowDiscard};window.alert=()=>{};window.printCalls=0;window.print=()=>{printCalls++};void 0');
  await click('open-meta-modal-btn');
  assert.equal(await run(element('register-invoice-customer-btn')+'.disabled'),true);
  await run('closeMetaModal();void 0');
  await login(a);await dialogs();
  assert.equal(await run('getMetaPreviewMode()'),'realtime');
  const original=await committed();
  await click('open-meta-modal-btn');
  assert.equal(await run('document.getElementById("meta-tab-invoice").getAttribute("aria-selected")==="true"&&document.activeElement.id==="meta-tab-invoice"'),true);
  await run('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}));void 0');
  assert.equal(await run('document.activeElement.id==="meta-tab-customer"&&!document.getElementById("meta-panel-customer").hidden'),true);
  await run('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"End",bubbles:true}));void 0');
  assert.equal(await run('document.activeElement.id==="meta-tab-bank"'),true);
  await run('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Home",bubbles:true}));void 0');
  assert.equal(await run('document.activeElement.id==="meta-tab-invoice"'),true);
  assert.equal(await run('invoiceMetaEdit.meta!==appState.meta'),true);
  await field('meta-client-name','リアルタイム試験');
  await waitPreview('リアルタイム試験');
  assert.deepEqual(await committed(),original);
  assert.equal(await run('getInvoiceIsDirty()'),false);
  await click('save-invoice-btn');
  await run('printInvoice();void 0');
  assert.equal(await run('printCalls'),0);
  assert.equal(await run('requestInvoiceTransition(()=>{throw Error("transition executed")})'),false);
  await run('window.dispatchEvent(new Event("beforeprint"))');
  assert.equal(await run(element('paper-frame')+'.style.display'),'none');
  await run('window.dispatchEvent(new Event("afterprint"))');
  await run('allowDiscard=false;closeMetaModal();void 0');
  assert.equal(await run('isInvoiceMetaEditing()'),true);
  await run('allowDiscard=true;document.querySelector("#meta-modal-dialog .modal-close-btn").click();void 0');
  assert.equal(await run('isInvoiceMetaEditing()'),false);
  assert.deepEqual(await committed(),original);
  await run('waitForInvoicePagination()');
  assert.equal(await run(element('paper-frame')+'.textContent.includes("リアルタイム試験")'),false);
  await click('open-meta-modal-btn');
  await run('window.confirmCount=0;closeMetaModal();void 0');
  assert.equal(await run('confirmCount'),0);
  for(const action of ['document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))','document.getElementById("meta-modal-backdrop").click()']){
    await click('open-meta-modal-btn');await field('meta-client-name','破棄対象');
    await run(action+';void 0');assert.equal(await run('isInvoiceMetaEditing()'),false);assert.deepEqual(await committed(),original);
  }
  await run('document.querySelector(".header-settings-btn").click();selectSettingsSection("preview");void 0');
  await run('document.getElementById("invoice-meta-preview-mode").value="confirmed";document.getElementById("invoice-meta-preview-mode").dispatchEvent(new Event("change"));void 0');
  await wait('getMetaPreviewMode()==="confirmed"&&!metaPreviewPreferenceSaving','setting saved');
  assert.equal((await state()).data.businessSettings.settings.invoiceMetaPreviewMode,'confirmed');
  await run('closeSettingsModal();void 0');
  await click('open-meta-modal-btn');await field('meta-client-name','確定時試験');
  const allFields={ 'meta-subject':'四タブ試験', 'meta-invoice-no':'QA-123','meta-issue-date':'2026/12/21','meta-due-date':'2027/01/31','meta-notes':'備考試験',
    'meta-client-honorific':'御中','meta-client-postal-code':'123-4567','meta-client-address':'宛先住所','meta-client-phone':'000-1234','meta-client-contact-person':'担当者',
    'meta-issuer-name':'発行者試験','meta-issuer-representative':'代表試験','meta-issuer-postal-code':'234-5678','meta-reg-no':'T1234567890123','meta-phone':'000-5678','meta-address':'発行者住所',
    'meta-bank-info':'合成銀行 支店 普通 1234567','meta-bank-holder':'合成名義' };
  for(const [name,value] of Object.entries(allFields)) await field(name,value);
  for(const [name,value] of Object.entries(allFields)) assert.equal(await run(element(name)+'.value'),value);
  await click('meta-tab-invoice');
  assert.equal(await run('document.getElementById("meta-panel-bank").hidden&&document.querySelectorAll("#meta-modal-dialog [role=tabpanel]:not([hidden])").length===1'),true);
  const completeDraft=await current();
  assert.deepEqual(await committed(),original);
  assert.equal(await run(element('paper-frame')+'.textContent.includes("確定時試験")'),false);
  await run('saveAndCloseMetaModal();void 0');
  assert.deepEqual(await committed(),completeDraft);
  await waitPreview('確定時試験');assert.equal((await committed()).clientName,'確定時試験');
  await click('save-invoice-btn');
  await wait(element('cloud-invoice-status')+'.textContent.includes("新規保存しました")','saved');
  const saved=await committed();
  await run('window.metaPreviousPage=true;void 0');await send('Page.reload');
  await wait('!window.metaPreviousPage&&document.readyState==="complete"&&typeof getMetaPreviewMode==="function"&&getMetaPreviewMode()==="confirmed"&&canUseCloudMasterData()','setting reload');
  await dialogs();
  await click('open-invoice-manager');
  await wait('document.querySelector("#invoice-list button")','list');
  await run('document.querySelector("#invoice-list button").click()');
  await wait(element('cloud-invoice-status')+'.textContent==="請求書を開きました。"','load invoice');
  assert.deepEqual(await committed(),saved);
  await click('open-meta-modal-btn');
  await field('meta-client-name','認証切れの保留');
  await run(`(async()=>{const s=await cloudAuthClient.getSession();await fetch(${JSON.stringify(endpoint.href+'?mode=session')},{method:'POST',body:new URLSearchParams({action:'logout',csrf:s.csrf})});void cloudMasters.reload()})()`);
  await wait('!isInvoiceMetaEditing()&&!canUseCloudMasterData()','expired');
  await login(b);
  assert.equal(await run('getMetaPreviewMode()'),'realtime');
  assert.equal(await run('isInvoiceMetaEditing()'),false);
  assert.notEqual((await committed()).clientName,'認証切れの保留');
  await logout();await login(a);
  await wait('isInvoiceMetaEditing()','owner draft restored');
  assert.equal((await current()).clientName,'認証切れの保留');
  assert.deepEqual(await committed(),saved);
  assert.equal(await run('getMetaPreviewMode()'),'confirmed');
  await run('saveAndCloseMetaModal();void 0');
  assert.equal((await committed()).clientName,'認証切れの保留');

  const registerCustomer = () => run('registerInvoiceCustomer()');
  const customerStatus = () => run(element('invoice-customer-register-status')+'.textContent');
  const originalInvoice = await committed();
  await click('open-meta-modal-btn');
  await field('meta-client-name','');
  await registerCustomer();
  assert.match(await customerStatus(),/顧客名を入力/);
  await field('meta-client-name','登録試験');
  await field('meta-client-address','合成住所1');
  await field('meta-client-phone','000-0001');
  await field('meta-client-postal-code','000-0000');
  await field('meta-client-contact-person','合成担当');
  await run('window.confirmMessages=[];window.confirm=m=>{confirmMessages.push(m);return allowDiscard};void 0');
  await run('Promise.all([registerInvoiceCustomer(),registerInvoiceCustomer()])');
  assert.match(await customerStatus(),/登録しました/);
  const firstId=(await current()).customerId;
  assert.ok(firstId);
  assert.deepEqual(await committed(),originalInvoice);
  assert.equal((await state()).data.customers.length,1);
  assert.equal((await state()).data.customers[0].postalCode,'000-0000');
  assert.equal((await state()).data.customers[0].contactPerson,'合成担当');
  await run('closeMetaModal();void 0');
  assert.deepEqual(await committed(),originalInvoice);
  await click('open-meta-modal-btn');
  await run(`applyCustomerToInvoice(${JSON.stringify(firstId)});void 0`);
  await registerCustomer();
  assert.match(await customerStatus(),/登録済み/);
  assert.equal((await current()).customerId,firstId);
  assert.equal((await state()).data.customers.length,1);
  await field('meta-client-address','合成住所2');
  await run('allowDiscard=false;void 0');
  await registerCustomer();
  assert.match(await customerStatus(),/キャンセル/);
  assert.match(await run('confirmMessages.at(-1)'),/合成住所1.*\n電話: 000-0001/);
  await run('allowDiscard=true;void 0');
  await registerCustomer();
  const secondId=(await current()).customerId;
  assert.notEqual(secondId,firstId);
  assert.equal((await state()).data.customers.find(c=>c.id===firstId).address,'合成住所1');
  assert.deepEqual(await committed(),originalInvoice);
  await run('saveAndCloseMetaModal();void 0');
  assert.equal((await committed()).customerId,secondId);

  // Simulate lost acknowledgement after the real DB commit, then reconcile on a manual retry.
  await click('open-meta-modal-btn');await field('meta-client-name','長'.repeat(256));
  const invalidInput=await current();
  await registerCustomer();assert.match(await customerStatus(),/登録を確認できません/);
  assert.deepEqual(await current(),invalidInput);
  assert.equal((await state()).data.customers.length,2);
  await field('meta-client-name','応答消失試験');
  await run(`window.originalCustomerFetch=window.fetch;window.customerWriteCount=0;window.fetch=async (url,opts)=>{
    const u=new URL(url,location.href);if(u.searchParams.get('resource')==='customers'&&opts?.method==='POST'){
      customerWriteCount++;const response=await originalCustomerFetch(url,opts);if(response.ok)throw new Error('合成応答消失');return response;
    }return originalCustomerFetch(url,opts);};void 0`);
  const failedInput=await current();
  await registerCustomer();assert.match(await customerStatus(),/登録を確認できません/);
  assert.deepEqual(await current(),failedInput);
  await run('window.fetch=originalCustomerFetch;void 0');
  await registerCustomer();assert.match(await customerStatus(),/登録済み/);
  assert.equal(await run('customerWriteCount'),1);
  assert.equal((await state()).data.customers.filter(c=>c.name==='応答消失試験').length,1);

  // A response arriving after closing the editor must not attach to another invoice draft.
  await field('meta-client-name','遅延登録試験');
  await run(`window.fetch=async(url,opts)=>{const response=await originalCustomerFetch(url,opts);if(new URL(url,location.href).searchParams.get('resource')==='customers'&&opts?.method==='POST')await new Promise(resolve=>window.releaseCustomerResponse=resolve);return response;};void registerInvoiceCustomer()`);
  await wait('typeof releaseCustomerResponse==="function"','delayed registration');
  await run('closeMetaModal();openMetaModal();void 0');
  const nextDraft=await current();
  await run('releaseCustomerResponse();window.fetch=originalCustomerFetch;void 0');
  await wait('!cloudMasters.isWriting()','delayed completion');
  assert.deepEqual(await current(),nextDraft);
  await run('closeMetaModal();void 0');
  await run('window.confirm=()=>true;void 0');
  // The invoice is already dirty; the existing transition confirmation is required on logout.
  await click('save-invoice-btn');
  await wait(element('cloud-invoice-status')+'.textContent.includes("上書き保存しました")','updated invoice');
  await logout();await login(b);
  assert.equal((await state()).data.customers.length,0);
  await logout();await login(a);
  assert.equal((await state()).data.customers.length,4);
  await click('open-meta-modal-btn');await field('meta-client-name','認証切れ登録試験');
  await run(`window.originalCustomerFetch=window.fetch;window.fetch=async(url,opts)=>{
    if(new URL(url,location.href).searchParams.get('resource')==='customers'&&opts?.method==='POST'){
      const s=await cloudAuthClient.getSession();await originalCustomerFetch(${JSON.stringify(endpoint.href+'?mode=session')},{method:'POST',body:new URLSearchParams({action:'logout',csrf:s.csrf})});
    }return originalCustomerFetch(url,opts);};void registerInvoiceCustomer()`);
  await wait('!isInvoiceMetaEditing()&&!canUseCloudMasterData()','registration expired');
  await run('window.fetch=originalCustomerFetch;void 0');
  await login(b);assert.equal((await state()).data.customers.length,0);
  assert.equal(await run('isInvoiceMetaEditing()'),false);
  await logout();await login(a);
  await wait('isInvoiceMetaEditing()&&canUseCloudMasterData()','registration draft restored');
  assert.equal((await current()).clientName,'認証切れ登録試験');
  assert.equal((await state()).data.customers.length,4);
  await registerCustomer();assert.match(await customerStatus(),/登録しました/);
  await field('meta-issuer-name','直接登録試験社');
  await field('meta-reg-no','T1234567890123');
  const issuerStatus=()=>run(element('invoice-issuer-register-status')+'.textContent');
  const confirmIssuer=async(value='new')=>{
    await run('document.getElementById("register-invoice-issuer-btn").click();void registerInvoiceIssuer()');
    await wait(element('issuer-registration-dialog')+'.open','issuer confirmation');
    const candidates=await run(element('issuer-registration-candidates')+'.textContent');
    await run(element('issuer-registration-choice')+'.value='+JSON.stringify(value));
    await click('issuer-registration-submit');
    return candidates;
  };
  const doneIssuer=()=>wait('!isInvoiceIssuerRegistrationPending()','issuer finished');
  await click('meta-tab-issuer');
  await run('document.getElementById("register-invoice-issuer-btn").scrollIntoView({block:"center"})');
  assert.equal(await run('(()=>{const b=document.getElementById("register-invoice-issuer-btn"),r=b.getBoundingClientRect();return r.width>0&&r.height>0&&b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()'),true);
  await run('window.savedIssuerLogo=getInvoiceEditMeta().issuerLogo;getInvoiceEditMeta().issuerLogo={dataUrl:"data:image/png;base64,AAAA"};window.confirm=()=>false;registerInvoiceIssuer()');
  assert.equal(await run('getInvoiceEditMeta().issuerLogo.dataUrl.endsWith("AAAA")&&!document.getElementById("issuer-registration-dialog").open'),true);
  await run('getInvoiceEditMeta().issuerLogo=savedIssuerLogo;window.confirm=()=>true;void 0');
  await run(`window.beforeIssuerFetch=window.fetch;window.fetch=async(url,opts)=>{
    if(new URL(url,location.href).searchParams.get('resource')==='issuers')throw new Error('合成通信切断');
    return beforeIssuerFetch(url,opts);
  };void registerInvoiceIssuer()`);
  await doneIssuer();
  assert.match(await issuerStatus(),/確認できません/);
  assert.equal((await current()).issuerName,'直接登録試験社');
  await run('window.fetch=beforeIssuerFetch;void 0');
  await run(`window.issuerFetch=window.fetch;window.postCount=0;window.fetch=async(url,opts)=>{
    if(new URL(url,location.href).searchParams.get('resource')==='issuers'&&opts?.method==='POST'){
      postCount++;const response=await issuerFetch(url,opts);if(response.ok)throw new Error('合成応答消失');
    }return issuerFetch(url,opts);
  };void 0`);
  const beforeIssuer=await current();
  await confirmIssuer();await doneIssuer();
  assert.match(await issuerStatus(),/確認できません/);
  assert.deepEqual(await current(),beforeIssuer);
  await run('window.fetch=issuerFetch;void 0');
  const savedIssuers=await run('cloudMasters.list("issuers")');
  assert.equal(savedIssuers.length,1);
  const direct=savedIssuers[0];
  assert.match(await confirmIssuer(direct.id),/完全一致/);await doneIssuer();
  assert.equal((await current()).issuerSourceId,direct.id);
  assert.equal(await run('postCount'),1);
  await field('meta-address','別拠点');
  assert.match(await confirmIssuer(),/登録番号一致/);await doneIssuer();
  assert.notEqual((await current()).issuerSourceId,direct.id);
  assert.deepEqual((await state()).data.issuers.find(i=>i.id===direct.id),direct);
  await field('meta-issuer-name','遅延試験社');
  await run(`window.fetch=async(url,opts)=>{const response=await issuerFetch(url,opts);
    if(new URL(url,location.href).searchParams.get('resource')==='issuers'&&opts?.method==='POST')
      await new Promise(resolve=>window.releaseIssuerResponse=resolve);
    return response;};void 0`);
  await confirmIssuer();
  await wait('typeof releaseIssuerResponse==="function"','delayed issuer registration');
  assert.equal(await run('isInvoiceIssuerRegistrationPending()&&document.getElementById("register-invoice-issuer-btn").disabled&&document.getElementById("register-invoice-customer-btn").disabled'),true);
  await run('closeMetaModal();openMetaModal();void 0');
  const freshDraft=await current();
  await run('window.fetch=issuerFetch;releaseIssuerResponse();void 0');
  await wait('!cloudMasters.isWriting()','delayed issuer completion');
  assert.deepEqual(await current(),freshDraft);
  await field('meta-issuer-name','認証切れ発行者');
  await run(`window.fetch=async(url,opts)=>{
    if(new URL(url,location.href).searchParams.get('resource')==='issuers'&&opts?.method==='POST'){
      const s=await cloudAuthClient.getSession();await issuerFetch(${JSON.stringify(endpoint.href+'?mode=session')},{method:'POST',body:new URLSearchParams({action:'logout',csrf:s.csrf})});
    }return issuerFetch(url,opts);};void 0`);
  await confirmIssuer();
  await wait('!isInvoiceMetaEditing()&&!canUseCloudMasterData()','issuer registration expired');
  await run('window.fetch=issuerFetch;void 0');
  await login(b);assert.equal((await state()).data.issuers.length,0);
  assert.equal(await run('isInvoiceMetaEditing()'),false);
  await logout();await login(a);
  await wait('isInvoiceMetaEditing()&&canUseCloudMasterData()','issuer draft restored');
  assert.equal((await current()).issuerName,'認証切れ発行者');
  assert.equal((await state()).data.issuers.length,3);
  await confirmIssuer();await doneIssuer();assert.match(await issuerStatus(),/登録しました/);
  // The bank form is private to the same owner as the suspended invoice draft.
  await click('meta-tab-bank');
  await run(`directBankInputs().forEach((input,i)=>{
    input.value=['静岡','銀行','本店','普通','0000100','専用名義'][i];input.dispatchEvent(new Event('input',{bubbles:true}));
  });window.fetch=async(url,opts)=>{
    if(new URL(url,location.href).searchParams.get('resource')==='issuers'&&opts?.method==='POST'){
      const s=await cloudAuthClient.getSession();await issuerFetch(${JSON.stringify(endpoint.href+'?mode=session')},{method:'POST',body:new URLSearchParams({action:'logout',csrf:s.csrf})});
    }return issuerFetch(url,opts);};void registerInvoiceBank()`);
  await wait(element('bank-registration-dialog')+'.open','bank confirmation');
  await click('bank-registration-submit');
  await wait('!isInvoiceMetaEditing()&&!canUseCloudMasterData()','bank session expired');
  await run('window.fetch=issuerFetch;void 0');
  await login(b);
  assert.equal((await state()).data.issuers.length,0);
  assert.equal(await run('isInvoiceMetaEditing()||directBankInputs().some(input=>input.value)||document.getElementById("bank-registration-summary").textContent.length>0'),false);
  await logout();await login(a);
  await wait('isInvoiceMetaEditing()&&canUseCloudMasterData()','owner bank draft restored');
  assert.equal(await run('readDirectBank().accountNumber'),'0000100');
  assert.equal(await run('readDirectBank().accountHolder'),'専用名義');
  assert.equal((await current()).issuerBankAccountId,'');
  await run('void registerInvoiceBank()');
  await wait(element('bank-registration-dialog')+'.open','restored bank confirmation');
  await click('bank-registration-submit');await wait('!isInvoiceBankRegistrationPending()','restored bank saving');
  const ownerId=(await current()).issuerSourceId;
  const registered=(await state()).data.issuers.find(item=>item.id===ownerId);
  assert.equal(registered.bankAccounts.length,1);
  assert.equal((await current()).issuerBankAccountId,registered.bankAccounts[0].id);
  await run('closeMetaModal();void 0');
  assert.notEqual((await committed()).issuerBankAccountId,registered.bankAccounts[0].id);
  assert.equal((await run('cloudMasters.get("issuers",'+JSON.stringify(ownerId)+')')).bankAccounts.length,1);
  // Deletion from a second client after the modal opened must not resurrect an issuer.
  await run('openMetaModal();document.getElementById("meta-tab-issuer").click();void 0');
  await field('meta-issuer-source',ownerId);
  await wait('getInvoiceEditMeta().issuerSourceId==='+JSON.stringify(ownerId),'current owner selected');
  await click('meta-tab-bank');
  await run(`directBankInputs().forEach((input,i)=>{input.value=['静岡','銀行','本店','普通','0010203','削除試験'][i]});
    void registerInvoiceBank()`);
  await wait(element('bank-registration-dialog')+'.open','stale owner confirmation');
  await run(`(async()=>{const context=cloudAuthClient.getQaSession();
    await cloudAuthClient.qaRequest(context,cloudAuthClient.masterEndpoint,{resource:"issuers"},JSON.stringify({operations:[
      {op:"delete",id:${JSON.stringify(ownerId)},expectedRevision:${JSON.stringify(registered.revision)}}
    ]}),"application/json");})()`);
  await click('bank-registration-submit');await wait('!isInvoiceBankRegistrationPending()','removed issuer refused');
  assert.equal(await run(element('register-invoice-bank-btn')+'.disabled'),true);
  assert.equal((await current()).issuerBankAccountId,'');
  assert.equal(await run('readDirectBank().accountNumber'),'0010203');
  assert.equal((await state()).data.issuers.some(record=>record.id===ownerId),false);

});
