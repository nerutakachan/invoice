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
  const field = (name,value) => run(`(()=>{const input=${element(name)};input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}))})()`);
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
  await login(a);await dialogs();
  assert.equal(await run('getMetaPreviewMode()'),'realtime');
  const original=await committed();
  await click('open-meta-modal-btn');
  assert.equal(await run('invoiceMetaEdit.meta!==appState.meta'),true);
  await field('meta-client-name','リアルタイム試験');
  await waitPreview('リアルタイム試験');
  assert.deepEqual(await committed(),original);
  assert.equal(await run('getInvoiceIsDirty()'),false);
  await click('cloud-invoice-save');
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
  assert.deepEqual(await committed(),original);
  assert.equal(await run(element('paper-frame')+'.textContent.includes("確定時試験")'),false);
  await run('saveAndCloseMetaModal();void 0');
  await waitPreview('確定時試験');assert.equal((await committed()).clientName,'確定時試験');
  await click('cloud-invoice-save');
  await wait(element('cloud-invoice-status')+'.textContent.includes("新規保存しました")','saved');
  const saved=await committed();
  await run('window.metaPreviousPage=true;void 0');await send('Page.reload');
  await wait('!window.metaPreviousPage&&document.readyState==="complete"&&typeof getMetaPreviewMode==="function"&&getMetaPreviewMode()==="confirmed"&&canUseCloudMasterData()','setting reload');
  await dialogs();
  await click('open-cloud-invoices');
  await wait('document.querySelector("#cloud-invoice-list button")','list');
  await run('document.querySelector("#cloud-invoice-list button").click()');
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
});