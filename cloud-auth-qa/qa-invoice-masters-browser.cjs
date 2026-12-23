'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { test } = require('node:test');
const { waitFor, connect } = require('./browser-cdp.cjs');

test('請求書へのクラウドマスター適用とスナップショット保全を実Chrome/PHP/DBで確認する', { timeout: 180000 }, async t => {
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
  const directory = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'invoice-master-invoice-browser-'));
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
  const click = name => run(`(()=>{const control=${element(name)};const panel=control.closest('#meta-modal-dialog [role="tabpanel"]');if(panel)document.getElementById(panel.getAttribute('aria-labelledby')).click();control.click()})()`);
  const button = name => `[...document.querySelectorAll('#account-menu-items button')].find(b=>b.textContent===${JSON.stringify(name)})`;
  const wait = (expression, label) => waitFor(() => run(expression), label);
  const state = () => run('cloudMasters.getState()');
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['https://*/*'] });
  await send('Page.navigate', { url: new URL('app/', base).href });
  await wait('typeof cloudMasters!=="undefined" && typeof appState!=="undefined" && currentInvoiceBaseline!==null', 'QA page');
  await wait('document.readyState==="complete"&&typeof canUseIssuerSettings==="function"', 'issuer UI loaded');
  const id = prefix => prefix+'_'+randomUUID().replaceAll('-','');
  const issuer1=id('issuer'), issuer2=id('issuer'), bank1=id('bank'), bank2=id('bank'), bank3=id('bank'), customer=id('customer');
  const field = (name,value,event='input') => run(`(()=>{const input=${element(name)};const panel=input.closest('#meta-modal-dialog [role="tabpanel"]');if(panel)document.getElementById(panel.getAttribute('aria-labelledby')).click();input.value=${JSON.stringify(value)};input.dispatchEvent(new Event(${JSON.stringify(event)},{bubbles:true}))})()`);
  const select = (name,value) => field(name,value,'change');
  const api = (mode, params, body) => run(`(async()=>{const c=cloudAuthClient;return c.qaRequest(c.getQaSession(),${JSON.stringify(endpoint.href+'?mode=')}+${JSON.stringify(mode)},${JSON.stringify(params||{})},${body===undefined?'undefined':JSON.stringify(JSON.stringify(body))},${body===undefined?'undefined':'"application/json"'})})()`);
  const configDialogs = () => run('window.alert=()=>{};window.confirm=()=>true;void 0');
  async function login(account) {
    await click('open-account-menu');
    await wait(`${button('ログイン')}&&!${button('ログイン')}.disabled`,'login enabled');
    await run(`${button('ログイン')}.click();void 0`);
    await run(`(()=>{const f=${element('cloud-login-form')};f.elements.email.value=${JSON.stringify(account.email)};f.elements.password.value=${JSON.stringify(account.password)};f.requestSubmit()})()`);
    await wait(`${element('account-menu-button-label')}.textContent===${JSON.stringify(account.name)}&&canUseInvoiceMasterSelection()`,'master login ready');
  }
  async function logout() {
    await click('open-account-menu');
    await wait(`${button('ログアウト')}&&!${button('ログアウト')}.disabled`,'logout enabled');
    await run(`${button('ログアウト')}.click();void 0`);
    await wait(`${element('header-account-status')}.textContent==="未ログイン"`,'logged out');
  }
  async function openInvoice(subject) {
    await click('open-invoice-manager');
    await wait(`[...document.querySelectorAll('#invoice-list button')].some(b=>b.getAttribute('aria-label').includes(${JSON.stringify(subject)}))`,'invoice listed');
    await run(`[...document.querySelectorAll('#invoice-list button')].find(b=>b.getAttribute('aria-label').includes(${JSON.stringify(subject)})).click()`);
    await wait(`${element('cloud-invoice-status')}.textContent==="請求書を開きました。"`,'invoice opened');
  }
  const newSaved = () => wait(element('cloud-invoice-status')+'.textContent.includes("新規保存しました")','new save');
  const updated = () => wait(element('cloud-invoice-status')+'.textContent.includes("上書き保存しました")','overwrite');
  const meta = () => run('structuredClone(getInvoiceEditMeta())');
  const image = (kind,shade) => run(`(async()=>{const c=document.createElement('canvas');c.width=120;c.height=120;const ctx=c.getContext('2d');ctx.fillStyle=${JSON.stringify(shade)};ctx.fillRect(10,10,85,80);const blob=await new Promise(r=>c.toBlob(r,'image/png'));const client=createCloudImageClient(cloudAuthClient.imageEndpoint),session=cloudAuthClient.getQaSession(),original=await client.registerOriginal(session,blob);return client.register(session,${JSON.stringify(kind)},original,c.toDataURL('image/png'))})()`);
  assert.equal(await run('document.getElementById("select-customer-btn").disabled'),true);
  await login(a); await configDialogs();
  const logo=await image('logo','#005577'), seal=await image('seal','#990011'), otherLogo=await image('logo','#224488');
  const accounts=[{id:bank1,name:'口座1',bankName:'合成銀行',branchName:'本店',accountType:'普通',accountNumber:'00123',accountHolder:'合成名義1'},
    {id:bank2,name:'口座2',bankName:'別銀行',branchName:'支店',accountType:'当座',accountNumber:'00456',accountHolder:'合成名義2'}];
  await run(`cloudMasters.create('issuers',${JSON.stringify(issuer1)},${JSON.stringify({name:'合成発行者1',representative:'代表者A',postalCode:'123-4567',address:'合成住所',phone:'000-1234',email:'synthetic@example.test',invoiceNumber:'T1234567890123',logo:{versionId:logo.versionId},seal:{versionId:seal.versionId},sealDisplayWidthMm:21,sealDisplayWidth:79,bankAccounts:accounts})})`);
  await run(`cloudMasters.create('issuers',${JSON.stringify(issuer2)},${JSON.stringify({name:'合成発行者2',logo:{versionId:otherLogo.versionId},seal:{versionId:seal.versionId},sealDisplayWidth:56,bankAccounts:[{id:bank3,bankName:'他銀行',accountNumber:'00999'}]})})`);
  await run(`cloudMasters.create('customers',${JSON.stringify(customer)},${JSON.stringify({name:'合成顧客',honorific:'御中',postalCode:'111-2222',address:'検索用住所',phone:'111-2222',contactPerson:'担当A'})})`);
  // Seed an old invoice with a missing master and inline PNG; no live data is used.
  const legacy=await run('cloneInvoiceState(appState)');
  Object.assign(legacy.meta,{subject:'旧Base64請求書',issuerSourceId:id('issuer'),issuerName:'旧発行者',issuerSeal:{dataUrl:seal.dataUrl},issuerSealDisplayWidth:56});
  delete legacy.meta.issuerSealDisplayWidthMm;
  await api('invoices',{},legacy);
  const committedBeforeSelection = await run('structuredClone(appState.meta)');
  await click('open-meta-modal-btn');
  assert.equal(await run('!document.getElementById("meta-issuer-source").closest("[data-saved-data-visible]").hidden&&!document.getElementById("select-customer-btn").disabled'),true);
  await select('meta-issuer-source',issuer1);
  await wait(`getInvoiceEditMeta().issuerSourceId===${JSON.stringify(issuer1)}`,'issuer copied');
  let m=await meta();
  assert.equal(m.issuerName,'合成発行者1');assert.equal(m.representative,'代表者A');assert.equal(m.postalCode,'123-4567');assert.equal(m.address,'合成住所');assert.equal(m.phone,'000-1234');assert.equal(m.regNo,'T1234567890123');
  assert.ok(!Object.hasOwn(m,'issuerEmail'));assert.equal(m.issuerLogo.versionId,logo.versionId);assert.equal(m.issuerSeal.versionId,seal.versionId);assert.equal(m.issuerSealDisplayWidthMm,21);assert.equal(m.issuerBankAccountId,'');
  assert.equal(await run(element('meta-issuer-bank-account')+'.options.length'),3);
  assert.equal(await run(element('cloud-invoice-seal-width')+'.value'),'21');
  await select('meta-issuer-bank-account',bank2);
  assert.equal((await meta()).bankInfo,'別銀行 支店 当座 00456');
  await run(`applyInvoiceIssuerBankAccount(${JSON.stringify(bank3)});void 0`);
  assert.equal((await meta()).issuerBankAccountId,bank2);
  await click('select-customer-btn'); await field('customer-picker-search','検索用住所');
  assert.equal(await run(element('customer-picker-count')+'.textContent'),'1件');
  await run('document.querySelector("#customer-picker-list button").click()');
  m=await meta();assert.equal(m.customerId,customer);assert.equal(m.clientName,'合成顧客');assert.equal(m.clientAddress,'検索用住所');assert.equal(m.honorific,'御中');assert.equal(m.clientContactPerson,'担当A');
  // A failed image fetch must not apply any part of a different issuer.
  await run(`(()=>{const actual=window.fetch.bind(window);window.masterFault={images:true,save:false,posts:0,hold:false,release:null};window.fetch=async(input,options={})=>{const u=new URL(input,location.href),mode=u.searchParams.get('mode');if(mode==='images'&&options.method==='POST')masterFault.posts++;if((mode==='images'&&masterFault.images)||(mode==='invoices'&&masterFault.save&&options.method==='POST'))return new Response(JSON.stringify({error:'合成通信失敗'}),{status:503,headers:{'Content-Type':'application/json'}});const response=await actual(input,options);if(mode==='images'&&u.searchParams.get('action')==='content'&&masterFault.hold)await new Promise(resolve=>{masterFault.release=resolve});return response}})()`);
  await select('meta-issuer-source',issuer2);
  await wait(element('meta-issuer-source-status')+'.textContent.includes("合成通信失敗")','image failure');
  assert.deepEqual(await meta(),m);
  await run('masterFault.images=false;masterFault.hold=true;void 0');
  await select('meta-issuer-source',issuer2);
  await wait('typeof masterFault.release==="function"','delayed image response');
  await field('meta-issuer-name','待機中の個別入力');
  await run('masterFault.hold=false;masterFault.release();void 0');
  await wait(element('meta-issuer-source-status')+'.textContent.includes("選び直してください")','delayed response rejected');
  assert.equal((await meta()).issuerName,'待機中の個別入力');
  assert.equal((await meta()).issuerSourceId,issuer1);
  await select('meta-issuer-source',issuer2);
  await wait(`getInvoiceEditMeta().issuerSourceId===${JSON.stringify(issuer2)}`,'second issuer');
  assert.equal((await meta()).issuerBankAccountId,'');assert.equal((await meta()).bankInfo,'');assert.equal(await run(element('meta-issuer-bank-account')+'.options.length'),2);
  assert.equal((await meta()).issuerSealDisplayWidth,56);assert.ok(!Object.hasOwn(await meta(),'issuerSealDisplayWidthMm'));
  await select('meta-issuer-source',issuer1);
  await wait(`getInvoiceEditMeta().issuerSourceId===${JSON.stringify(issuer1)}`,'first issuer reapplied');
  assert.equal(await run('masterFault.posts'),0);
  await select('meta-issuer-bank-account',bank1);
  await field('meta-client-name','個別編集の宛先');await field('meta-issuer-name','個別編集の発行者');await field('meta-subject','画像参照請求書');
  assert.deepEqual(await run('structuredClone(appState.meta)'), committedBeforeSelection);
  await run('saveAndCloseMetaModal();void 0');
  await click('save-invoice-btn');await newSaved();
  const saved=(await api('invoices')).invoices.find(i=>i.subject==='画像参照請求書');
  const original=(await api('invoices',{id:saved.id})).appState;
  assert.deepEqual(original.meta.issuerLogo,{versionId:logo.versionId});assert.deepEqual(original.meta.issuerSeal,{versionId:seal.versionId});
  assert.equal(original.meta.clientName,'個別編集の宛先');assert.equal(original.meta.issuerName,'個別編集の発行者');
  await click('open-meta-modal-btn');
  assert.equal(await run('getInvoiceEditMeta().issuerLogo!==appState.meta.issuerLogo&&getInvoiceEditMeta().issuerSeal!==appState.meta.issuerSeal'),true);
  await click('cloud-invoice-seal-recrop');
  await wait('Boolean(document.querySelector("[data-crop-confirm]"))','recrop original');
  await run('(()=>{const z=document.querySelector("[data-crop-zoom]");z.value="30";z.dispatchEvent(new Event("input"));document.querySelector("[data-crop-confirm]").click()})()');
  await wait('!document.querySelector("[data-crop-confirm]")','recropped');
  const recrop=(await meta()).issuerSeal.versionId;
  assert.notEqual(recrop,seal.versionId);
  assert.equal(await run('appState.meta.issuerSeal.versionId'),seal.versionId);
  const ref1=(await api('images',{action:'version',id:seal.versionId})).version;
  const ref2=(await api('images',{action:'version',id:recrop})).version;
  assert.equal(ref1.original.id,ref2.original.id);
  assert.equal((await api('masters',{resource:'issuers',id:issuer1})).record.seal.versionId,seal.versionId);
  await run('saveAndCloseMetaModal();void 0');
  await run('masterFault.save=true;void 0');await click('save-invoice-btn');
  await wait(element('cloud-invoice-status')+'.textContent.includes("合成通信失敗")','save failure');
  assert.equal(await run('document.getElementById("save-status-pill").textContent'),'保存に失敗しました');
  assert.equal(await run('document.getElementById("save-status-pill").classList.contains("is-saved")'),false);
  assert.equal((await meta()).issuerSeal.versionId,recrop);
  assert.deepEqual((await api('invoices',{id:saved.id})).appState,original);
  await run('masterFault.save=false;void 0');await click('save-invoice-btn');await updated();
  const overwritten=(await api('invoices',{id:saved.id})).appState;
  assert.equal(overwritten.meta.issuerSeal.versionId,recrop);assert.equal((await api('invoices')).invoices.length,2);
  const issuerRec=(await state()).data.issuers.find(i=>i.id===issuer1);
  const customerRec=(await state()).data.customers.find(i=>i.id===customer);
  await run(`cloudMasters.update('issuers',${JSON.stringify(issuer1)},${JSON.stringify(issuerRec.revision)},{name:'変更後',seal:null})`);
  await run(`cloudMasters.remove('customers',${JSON.stringify(customer)},${JSON.stringify(customerRec.revision)})`);
  const newRevision=(await state()).data.issuers.find(i=>i.id===issuer1).revision;
  await run(`cloudMasters.remove('issuers',${JSON.stringify(issuer1)},${JSON.stringify(newRevision)})`);
  assert.deepEqual((await api('invoices',{id:saved.id})).appState,overwritten);
  await run('window.masterPreviousPage=true;void 0');await send('Page.reload');
  await wait('!window.masterPreviousPage&&document.readyState==="complete"&&typeof canUseInvoiceMasterSelection==="function"&&canUseInvoiceMasterSelection()','reload');
  await configDialogs();await openInvoice('画像参照請求書');
  assert.equal((await meta()).issuerName,'個別編集の発行者');assert.equal((await meta()).issuerSeal.versionId,recrop);
  await openInvoice('旧Base64請求書');
  m=await meta();assert.equal(m.issuerName,'旧発行者');assert.equal(m.issuerSeal.dataUrl,seal.dataUrl);assert.equal(m.issuerSealDisplayWidth,56);assert.ok(!Object.hasOwn(m,'issuerSealDisplayWidthMm'));
  // Hold one real image response, close the editor, then change accounts before releasing it.
  const otherAsset=(await api('images',{action:'version',id:otherLogo.versionId})).version.processed.id;
  await run(`(()=>{const actual=window.fetch.bind(window);window.fetch=async(input,options={})=>{const u=new URL(input,location.href);const response=await actual(input,options);if(u.searchParams.get('mode')==='images'&&u.searchParams.get('action')==='content'&&u.searchParams.get('id')===${JSON.stringify(otherAsset)})await new Promise(resolve=>{window.lateMasterRelease=resolve});return response}})()`);
  await click('open-meta-modal-btn');
  await select('meta-issuer-source',issuer2);
  await wait('typeof window.lateMasterRelease==="function"','old account image held');
  await run('closeMetaModal();void 0');
  await logout();await login(b);
  await run('lateMasterRelease();new Promise(resolve=>setTimeout(resolve,100))');
  assert.equal((await meta()).issuerSourceId,'');assert.ok(!(await meta()).issuerLogo);
  assert.equal((await state()).data.issuers.length,0);assert.equal((await state()).data.customers.length,0);
  await click('open-meta-modal-btn');
  assert.equal(await run(element('meta-issuer-source')+'.options.length'),1);
  await run(`applyInvoiceIssuerSelection(${JSON.stringify(issuer2)});applyCustomerToInvoice(${JSON.stringify(customer)});void 0`);
  assert.equal((await meta()).issuerSourceId,'');assert.equal((await meta()).customerId,'');
  await run('saveAndCloseMetaModal();void 0');
  assert.equal(await run(`cloudAuthClient.qaRequest(cloudAuthClient.getQaSession(),cloudAuthClient.imageEndpoint,{action:'version',id:${JSON.stringify(seal.versionId)}}).then(()=>false,e=>e.status===404)`),true);
  // Use the second account's real API to populate more than one page.
  await run(`(async()=>{const c=cloudAuthClient,s=c.getQaSession();for(let i=0;i<51;i++){const invoice=cloneInvoiceState(createNewInvoiceState());invoice.meta.subject='ページ確認 '+i;await c.qaRequest(s,c.invoiceEndpoint,{},JSON.stringify(invoice),'application/json')}})()`);
  await click('open-invoice-manager');
  await wait('document.querySelectorAll("#invoice-list [data-invoice-open]").length===50&&!document.getElementById("invoice-list-more").disabled','first page');
  assert.equal(await run('document.getElementById("invoice-list-count").textContent'),'取得済み 50件');
  assert.equal(await run('document.querySelectorAll("#invoice-list [data-invoice-delete]").length'),0);
  await click('invoice-list-more');
  await wait('document.querySelectorAll("#invoice-list [data-invoice-open]").length===51&&document.getElementById("invoice-list-more").hidden','second page');
  assert.equal(await run('new Set([...document.querySelectorAll("#invoice-list [data-invoice-open]")].map(b=>b.dataset.invoiceOpen)).size'),51);
  assert.equal(await run('document.getElementById("invoice-list-count").textContent'),'取得済み 51件');
  assert.equal(await run('document.querySelector("#invoice-list .invoice-list-item-updated").textContent'),'更新：未取得');
  await click('invoice-new-btn');
  if (await run('!document.getElementById("invoice-transition-backdrop").hidden')) await click('invoice-transition-discard-btn');
  assert.equal(await run('document.getElementById("invoice-manager-backdrop").hidden'),true);
});
