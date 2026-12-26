'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { test } = require('node:test');

const repo = path.join(__dirname, '..');
const artifacts = process.env.INVOICE_HEADER_ARTIFACT_DIR;
const baseline = process.env.INVOICE_HEADER_BASELINE_DIR;
const profile = () => fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'invoice-header-'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(check, label) {
  for (let i = 0; i < 150; i++) {
    if (await Promise.resolve().then(check).catch(() => false)) return;
    await pause(100);
  }
  throw new Error('Timed out: ' + label);
}

function fixtureServer() {
  let name = null;
  let useBaseline = false;
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    res.setHeader('Cache-Control', 'no-store');
    if (url.pathname === '/fixture-baseline') {
      useBaseline = Boolean(baseline && url.searchParams.get('value') === '1');
      res.end('ok');
      return;
    }
    if (url.pathname === '/invoice-cloud-auth-qa/index.php') {
      res.setHeader('Content-Type', 'application/json');
      if (url.searchParams.get('mode') === 'session') {
        if (req.method === 'POST') {
          let body = '';
          for await (const chunk of req) body += chunk;
          const action = new URLSearchParams(body).get('action');
          name = action === 'login' ? '合成テスト利用者・長いアカウント表示名' : null;
        }
        res.end(JSON.stringify({ displayName: name, csrf: 'fixture', error: '' }));
      } else {
        res.end(JSON.stringify(req.method === 'POST' ? { id: '1' } : { invoices: [], nextBefore: null, total: 0 }));
      }
      return;
    }
    const prefix = url.pathname.startsWith('/invoice-cloud-auth-qa/app/') ? '/invoice-cloud-auth-qa/app/' : '/invoice/';
    const relative = url.pathname.slice(prefix.length) || 'index.html';
    if (!url.pathname.startsWith(prefix) || !/^(?:index\.html|(?:js|css)\/[a-z0-9/.-]+)$/.test(relative) || relative.split('/').includes('..')) {
      res.writeHead(404).end(); return;
    }
    const oldFile = useBaseline && ['index.html', 'css/layout/shell-header.css'].includes(relative);
    const file = path.join(oldFile ? baseline : repo, relative);
    if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.setHeader('Content-Type', { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' }[path.extname(file)]);
    fs.createReadStream(file).pipe(res);
  });
}

async function setup(t) {
  const directory = profile();
  const server = fixtureServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { directory, url: 'http://127.0.0.1:' + server.address().port };
}

function cleanup(directory) {
  assert.equal(fs.realpathSync(directory), directory);
  fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
}

async function connect(tab) {
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    const callback = pending.get(message.id);
    if (callback) {
      pending.delete(message.id);
      if (message.error) callback.reject(new Error(message.error.message)); else callback.resolve(message.result);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  async function run(expression) {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  return { send, run, close: () => socket.close() };
}

// Compare visible controls only. Invisible status wrappers must not reserve space.
function headerGeometry() {
  const selectors = ['.app-title-group', '#save-status-pill', '#storage-startup-status', '#header-license-status', '#open-account-menu', '#header-account-status', '.header-settings-btn', '#cloud-invoice-status'];
  const elements = selectors.map(selector => document.querySelector(selector)).filter(el => el?.getClientRects().length);
  const rects = elements.map(el => ({ name: el.id || el.className, ...el.getBoundingClientRect().toJSON() }));
  const overlaps = [];
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j];
    if (a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top + 1 && b.bottom > a.top + 1) overlaps.push([a.name, b.name]);
  }
  return { width: innerWidth, overlaps, outside: rects.filter(r => r.left < -1 || r.right > innerWidth + 1).map(r => r.name),
    structure: document.querySelector('.app-subtitle').children.length === 0 && ['save-status-pill', 'storage-startup-status', 'cloud-invoice-status'].every(id => document.getElementById(id).closest('.header-storage-status')?.closest('.header-account-area')),
    statusesHidden: getComputedStyle(document.querySelector('.header-storage-status')).display === 'none', rects };
}

function verifyGeometry(geometry) {
  assert.ok(geometry.structure, 'Header status parent');
  assert.deepEqual(geometry.overlaps, []);
  assert.deepEqual(geometry.outside, []);
}

function useSyntheticInvoice() {
  const state = createEmptyInvoiceState();
  Object.assign(state.meta, { clientName:'合成取引先', honorific:'御中', issuerName:'合成発行者', subject:'画面検証用', issueDate:'2026-12-19', invoiceNo:'TEST-001' });
  state.items = [{ id:1, name:'検証明細', qty:'1式', cost:1000, marginOverride:'', labor:0, note:'', bundleId:null }];
  state.nextItemId = 2;
  applyInvoiceState(state, null);
}

test('Chrome header displays QA login/logout, cloud save and simple mode without overlap', { timeout: 90000 }, async t => {
  const { directory, url } = await setup(t);
  const chromeProfile = path.join(directory, 'chrome');
  const chrome = spawn(process.env.INVOICE_QA_CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    ['--headless', '--disable-gpu', '--disable-background-networking', '--no-first-run', '--user-data-dir=' + chromeProfile, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let browser;
  t.after(async () => {
    browser?.close();
    if (chrome.exitCode === null) {
      chrome.kill();
      await new Promise(resolve => chrome.once('exit', resolve));
    }
    cleanup(directory);
  });
  await waitFor(() => fs.existsSync(path.join(chromeProfile, 'DevToolsActivePort')), 'Chrome');
  const port = fs.readFileSync(path.join(chromeProfile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)[0];
  browser = await connect((await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(tab => tab.type === 'page'));
  const { send, run } = browser;
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['https://*'] });
  const wait = (expression, label) => waitFor(() => run(expression), label);
  const resize = width => send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  async function open(suffix, before = false) {
    await fetch(url + '/fixture-baseline?value=' + (before ? 1 : 0));
    const search = '?fixture=' + (before ? 'before' : 'after') + '-' + Date.now();
    await send('Page.navigate', { url: url + suffix + search });
    await wait('location.search === ' + JSON.stringify(search) + ' && document.readyState === "complete" && document.getElementById("save-status-pill")?.textContent === "簡易モード"', 'simple startup');
    await run('(' + useSyntheticInvoice.toString() + ')();void 0');
  }
  async function shot(name) {
    if (!artifacts) return;
    await pause(180);
    const png = await send('Page.captureScreenshot', { format:'png' });
    fs.writeFileSync(path.join(artifacts, name + '.png'), Buffer.from(png.data, 'base64'));
  }
  async function menus() {
    await run('document.getElementById("open-account-menu").click()');
    assert.equal(await run('document.getElementById("account-menu-dialog").open'), true);
    await run('document.getElementById("account-menu-dialog").close();document.querySelector(".header-settings-btn").click()');
    assert.equal(await run('document.getElementById("settings-modal-backdrop").hidden'), false);
    await run('closeSettingsModal()');
  }
  await resize(1440);
  if (baseline && artifacts) {
    await open('/invoice/', true);
    await shot('before-web-simple-1440');
    await resize(560);
    await shot('before-web-simple-560');
    await resize(1440);
  }
  await open('/invoice/');
  assert.equal(await run('document.getElementById("open-invoice-manager").hidden && document.getElementById("save-invoice-btn").hidden'), true);
  assert.equal(await run('!canUseSavedData() && !canUseCloudMasterData() && !canUseIssuerSettings() && document.getElementById("settings-tab-company").disabled'), true);
  for (const width of [1440, 560, 360]) {
    await resize(width);
    verifyGeometry(await run('(' + headerGeometry.toString() + ')()'));
    if (width !== 360) await shot('after-web-simple-' + width);
  }
  assert.equal(await run('document.getElementById("header-license-status").hidden && document.getElementById("storage-startup-status").hidden'), true);
  await menus();
  assert.equal(await run('getMetaPreviewMode()'), 'realtime');
  await run('window.simpleBefore=JSON.stringify(appState.meta);window.confirm=()=>true;openMetaModal();void 0');
  for (const width of [1440,560,360]) {
    await resize(width);
    for (const tab of ['invoice','customer','issuer','bank']) {
      assert.equal(await run(`(()=>{document.getElementById('meta-tab-${tab}').click();const dialog=document.getElementById('meta-modal-dialog'),r=dialog.getBoundingClientRect(),panel=document.getElementById('meta-panel-${tab}'),footer=dialog.querySelector('.modal-footer').getBoundingClientRect();return !panel.hidden&&r.left>=0&&r.right<=innerWidth+1&&footer.bottom<=innerHeight+1&&panel.scrollWidth<=panel.clientWidth+1})()`),true,`${width}px ${tab}`);
    }
  }
  await run('document.getElementById("meta-tab-customer").click();updateMeta("clientName","簡易版の下書き");void 0');
  assert.equal(await run('document.getElementById("register-invoice-customer-btn").disabled'),true);
  await run('registerInvoiceCustomer()');
  assert.equal(await run('document.getElementById("invoice-issuer-registration").hidden && document.getElementById("register-invoice-issuer-btn").disabled'),true);
  assert.equal(await run('document.getElementById("invoice-bank-registration").hidden && document.getElementById("register-invoice-bank-btn").disabled'),true);
  await run('registerInvoiceIssuer()');
  assert.equal(await run('companyIssuers.length'),0);
  assert.equal(await run('customerRecords.length'),0);
  assert.equal(await run('JSON.stringify(appState.meta)===simpleBefore&&getInvoiceEditMeta().clientName==="簡易版の下書き"'),true);
  await run('document.getElementById("meta-tab-invoice").click();document.getElementById("meta-subject").value="取消件名";updateMeta("subject","取消件名");document.getElementById("meta-tab-issuer").click();document.getElementById("meta-issuer-name").value="取消発行者";updateMeta("issuerName","取消発行者");document.getElementById("meta-tab-bank").click();document.getElementById("meta-bank-info").value="取消口座";updateMeta("bankInfo","取消口座");void 0');
  assert.equal(await run('getInvoiceEditMeta().subject==="取消件名"&&getInvoiceEditMeta().issuerName==="取消発行者"&&getInvoiceEditMeta().bankInfo==="取消口座"'),true);
  await run('closeMetaModal();saveMetaPreviewMode("confirmed")');
  assert.equal(await run('JSON.stringify(appState.meta)===simpleBefore'),true);
  await open('/invoice/');
  assert.equal(await run('getMetaPreviewMode()'), 'confirmed');
  await run('window.simpleBefore=JSON.stringify(appState.meta);openMetaModal();document.getElementById("meta-tab-customer").click();updateMeta("clientName","簡易版の確定");void 0');
  assert.equal(await run('JSON.stringify(appState.meta)===simpleBefore&&!document.getElementById("paper-frame").textContent.includes("簡易版の確定")'),true);
  await run('document.getElementById("meta-client-name").value="簡易版の確定";document.getElementById("meta-tab-bank").click();saveAndCloseMetaModal();void 0');
  assert.equal(await run('appState.meta.clientName'), '簡易版の確定');
  await run('document.getElementById("reset-btn").click();document.getElementById("reset-btn").click();void 0');
  assert.equal(await run('!document.getElementById("invoice-transition-backdrop").hidden&&document.getElementById("invoice-transition-save-btn").hidden'),true);
  await run('document.querySelector("#invoice-transition-backdrop .btn-ghost").click()');
  assert.equal(await run('appState.meta.clientName'), '簡易版の確定');
  await run('document.getElementById("reset-btn").click();document.getElementById("reset-btn").click();document.getElementById("invoice-transition-discard-btn").click();void 0');
  assert.equal(await run('JSON.stringify(cloneInvoiceState(appState))===JSON.stringify(cloneInvoiceState(createFreshState()))&&!canUseSavedData()'),true);
  await resize(1440);
  const qaPath = '/invoice-cloud-auth-qa/app/';
  async function loginAndSave() {
    await run('document.getElementById("open-account-menu").click()');
    await wait('[...document.querySelectorAll("#account-menu-items button")].some(b => b.textContent === "ログイン" && !b.disabled)', 'QA login enabled');
    await run('[...document.querySelectorAll("#account-menu-items button")].find(b=>b.textContent==="ログイン").click();const f=document.getElementById("cloud-login-form");f.elements.email.value="fixture@example.test";f.elements.password.value="synthetic";f.requestSubmit();void 0');
    await wait('document.getElementById("header-account-status").textContent === "ログイン済み" && !document.getElementById("save-status-pill").hidden && !document.getElementById("save-invoice-btn").hidden', 'QA login');
    await run('document.getElementById("save-invoice-btn").click()');
    await wait('document.getElementById("cloud-invoice-status").textContent.includes("保存")', 'QA save result');
    assert.equal(await run('document.getElementById("save-status-pill").classList.contains("is-saved")'), true);
  }
  async function logout() {
    await run('document.getElementById("open-account-menu").click();[...document.querySelectorAll("#account-menu-items button")].find(b=>b.textContent==="ログアウト").click()');
    await wait('document.getElementById("header-account-status").textContent === "未ログイン" && !document.getElementById("save-status-pill").hidden', 'QA logout');
  }
  if (baseline && artifacts) {
    await open(qaPath, true);
    await loginAndSave();
    await shot('before-qa-logged-in-1440');
    await resize(560);
    await shot('before-qa-logged-in-560');
    await logout();
    await resize(1440);
  }
  await open(qaPath);
  await loginAndSave();
  assert.deepEqual(await run('[...document.querySelectorAll(".header-actions > button:not([hidden])")].map(b=>b.textContent.trim())'), ['請求書一覧','保存','CSV','リセット','A4印刷']);
  assert.equal(await run('document.querySelectorAll("#cloud-invoices-dialog,#cloud-invoice-new,#cloud-invoice-save,#open-cloud-invoices").length'), 0);
  await run('document.getElementById("open-invoice-manager").focus();document.getElementById("open-invoice-manager").click()');
  await wait('!document.getElementById("invoice-manager-backdrop").hidden&&!document.getElementById("invoice-new-btn").disabled','shared list');
  assert.equal(await run('document.getElementById("invoice-list-count").textContent'), '0件');
  await wait('document.activeElement.id === "invoice-new-btn"','shared list focus');
  await run('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}));void 0');
  assert.equal(await run('document.getElementById("invoice-manager-backdrop").hidden && document.activeElement.id === "open-invoice-manager"'),true);
  await run('document.getElementById("open-invoice-manager").click()');
  await wait('!document.getElementById("invoice-new-btn").disabled','shared list reopened');
  await run('document.getElementById("invoice-new-btn").click()');
  assert.match(await run('document.getElementById("save-status-pill").textContent'), /未保存/);
  await run('appState.meta.subject="共通一覧から新規作成";noteInvoiceStateChanged();void 0');
  assert.equal(await run('window.pendingSave=saveCurrentInvoice(); document.getElementById("save-status-pill").classList.contains("is-saving")&&document.getElementById("save-invoice-btn").disabled&&document.getElementById("open-invoice-manager").disabled'), true);
  assert.equal(await run('pendingSave'), true);
  await run('appState.meta.subject="編集後";noteInvoiceStateChanged();void 0');
  assert.equal(await run('document.getElementById("save-status-pill").classList.contains("is-saved")'), false);
  assert.equal(await run('document.getElementById("cloud-invoice-status").textContent'), '');
  assert.equal(await run('saveCurrentInvoice()'), true);
  for (const width of [1440, 560, 360]) {
    await resize(width);
    const geometry = await run('(' + headerGeometry.toString() + ')()');
    verifyGeometry(geometry);
    assert.equal(geometry.statusesHidden, false);
    if (width !== 360) await shot('after-qa-logged-in-' + width);
  }
  await logout();
  await shot('after-qa-logged-out-360');
  await menus();
});

test('Electron header displays purchase and local save updates with responsive controls', { timeout: 90000 }, async t => {
  const { directory, url } = await setup(t);
  const preload = path.join(directory, 'preload.cjs');
  fs.writeFileSync(preload, `
    let purchased = false, failNextSave = false;
    const listeners = [];
    window.electronAPI = { license: { isPurchased: async () => purchased, onUpdated(fn) { listeners.push(fn); return () => {}; } },
      storage: { loadAtStartup: async () => { const data=localStorage.getItem('fixture:saved-storage'); return data ? {status:'ok',data:JSON.parse(data),startupToken:'fixture'} : {status:'missing',startupToken:'fixture'}; }, confirmStartup: async () => ({ status:'ok' }), save: async data => { if (failNextSave) { failNextSave = false; return {status:'error',message:'合成保存エラー'}; } window.fixtureLastSave = structuredClone(data); return {status:'ok'}; } } };
    window.fixturePurchase = () => { purchased = true; for (const listener of listeners) listener(); };
    window.fixtureFailSave = () => { failNextSave = true; window.alert = () => {}; };
  `);
  const fixture = path.join(directory, 'main.cjs');
  fs.writeFileSync(fixture, `
    const {app, BrowserWindow} = require('electron');
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const path = require('node:path');
    app.setPath('userData', ${JSON.stringify(path.join(directory, 'electron'))});
    app.whenReady().then(async () => {
      const win = new BrowserWindow({show:false,width:1440,height:900,useContentSize:true, webPreferences:{preload:${JSON.stringify(preload)},contextIsolation:false,backgroundThrottling:false}});
      win.webContents.session.webRequest.onBeforeRequest({urls:['https://*/*']}, (_,callback) => callback({cancel:true}));
      const run = expression=>win.webContents.executeJavaScript(expression);
      const wait = async expression=>{for(let i=0;i<150;i++){if(await run(expression).catch(()=>false))return;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out: '+expression);};
      const shot = async name=>{if(${Boolean(artifacts)}){await new Promise(r=>setTimeout(r,180));fs.writeFileSync(path.join(${JSON.stringify(artifacts || '')},name+'.png'),(await win.webContents.capturePage()).toPNG());}};
      const load = async before=>{await fetch(${JSON.stringify(url)}+'/fixture-baseline?value='+(before?1:0));await win.loadURL(${JSON.stringify(url+'/invoice/')});await wait('document.getElementById("save-status-pill").textContent==="簡易モード" && !document.body.inert');await run(${JSON.stringify('(' + useSyntheticInvoice.toString() + ')();void 0')});};
      if(${Boolean(baseline && artifacts)}){
        await load(true);await shot('before-electron-unlicensed-1440');await run('fixturePurchase();void 0');
        await wait('!document.getElementById("header-license-status").hidden && canUseSavedData()');
        await run('appState.meta.subject="合成確認";noteInvoiceStateChanged();saveCurrentInvoice()');
        await shot('before-electron-purchased-1440');
        win.setContentSize(560,900);await new Promise(r=>setTimeout(r,200));await shot('before-electron-purchased-560');
        win.setContentSize(1440,900);
      }
      await load(false);
      assert.equal(await run('!canUseSavedData() && !canUseCloudMasterData() && !canUseIssuerSettings()'),true);
      await run('openMetaModal();void 0');
      assert.equal(await run('document.getElementById("register-invoice-customer-btn").disabled'),true);
      assert.equal(await run('document.getElementById("register-invoice-issuer-btn").disabled'),true);
      assert.equal(await run('document.getElementById("invoice-bank-registration").hidden && document.getElementById("register-invoice-bank-btn").disabled'),true);
      await run('closeMetaModal();void 0');
      assert.equal(await run('document.getElementById("header-license-status").hidden'),true);
      await shot('after-electron-unlicensed-1440');
      await run('fixturePurchase();void 0');
      await wait('!document.getElementById("header-license-status").hidden && canUseSavedData() && !document.body.inert');
      assert.deepEqual(await run('[...document.querySelectorAll(".header-actions > button:not([hidden])")].map(b=>b.textContent.trim())'), ['請求書一覧','保存','CSV','リセット','A4印刷']);
      assert.equal(await run('!canUseCloudMasterData() && canUseIssuerSettings() && !document.getElementById("settings-tab-company").disabled'),true);
      assert.match(await run('document.getElementById("storage-startup-status").textContent'),/まだありません/);
      await run('appState.meta.subject="合成確認";noteInvoiceStateChanged();void 0');
      assert.match(await run('document.getElementById("save-status-pill").textContent'),/未保存/);
      assert.equal(await run('saveCurrentInvoice()'),true);
      assert.match(await run('document.getElementById("save-status-pill").textContent'),/保存済み/);
      assert.match(await run('document.getElementById("storage-startup-status").textContent'),/保存しました/);
      await run('document.getElementById("open-invoice-manager").click()');
      assert.equal(await run('!document.getElementById("invoice-manager-backdrop").hidden && !!document.querySelector("#invoice-list .is-current [data-invoice-delete]")'), true);
      await run('document.getElementById("invoice-new-btn").click();void 0');
      assert.match(await run('document.getElementById("save-status-pill").textContent'),/未保存/);
      await run('document.getElementById("open-invoice-manager").click();document.querySelector("#invoice-list [data-invoice-open]").click();void 0');
      assert.equal(await run('appState.meta.subject'), '合成確認');
      assert.equal(await run('document.getElementById("invoice-manager-backdrop").hidden'), true);
      assert.equal(await run('document.getElementById("header-account-status").textContent'), '未ログイン');
      assert.equal(await run('fixtureFailSave();appState.meta.subject="合成再確認";noteInvoiceStateChanged();saveCurrentInvoice()'),false);
      assert.equal(await run('document.getElementById("save-status-pill").textContent'),'保存に失敗しました');
      assert.equal(await run('document.getElementById("storage-startup-status").hidden || !document.getElementById("storage-startup-status").textContent.includes("保存しました")'),true);
      await shot('after-electron-save-error-1440');
      await run('appState.meta.subject="合成確認";noteInvoiceStateChanged();saveCurrentInvoice()');
      const results=[];
      for(const width of [1440,560,360]){win.setContentSize(width,900);await new Promise(r=>setTimeout(r,200));results.push(await run(${JSON.stringify('(' + headerGeometry.toString() + ')()')}));await shot('after-electron-purchased-'+width);}
      await run('document.getElementById("storage-startup-status").textContent="保存先の確認を完了できませんでした。".repeat(6);void 0');
      results.push(await run(${JSON.stringify('(' + headerGeometry.toString() + ')()')}));
      await shot('after-electron-long-status-360');
      await run('document.getElementById("open-account-menu").click()');
      assert.equal(await run('document.getElementById("account-menu-dialog").open'),true);
      await run('document.getElementById("account-menu-dialog").close();document.querySelector(".header-settings-btn").click()');
      assert.equal(await run('document.getElementById("settings-modal-backdrop").hidden'),false);
      assert.equal(await run('canUseCustomerSettings() && !document.getElementById("settings-tab-clients").disabled'),true);
      await run('selectSettingsSection("clients");startCustomerCreate();document.getElementById("customer-name").value="合成取引先";saveCustomerFromForm({preventDefault(){}})');
      assert.equal(await run('fixtureLastSave.customers.some(c=>c.name==="合成取引先"&&(fixtureLastSave.schemaVersion===2?c.areaId===activeManagementAreaId:c.ownerId===sessionOwner.id))'),true);
      await run('startCustomerEdit(listCustomers("合成取引先")[0].id);document.getElementById("customer-name").value="変更失敗";fixtureFailSave();saveCustomerFromForm({preventDefault(){}})');
      assert.equal(await run('listCustomers("合成取引先").length===1 && document.getElementById("customer-name").value==="変更失敗"'),true);
      await run('cancelCustomerEdit();void 0');
      await run('openMetaModal();document.getElementById("meta-tab-issuer").click();updateMeta("issuerName","   ");registerInvoiceIssuer()');
      assert.match(await run('document.getElementById("invoice-issuer-register-status").textContent'),/発行者名/);
      await run('window.confirm=()=>true;updateMeta("issuerName","直接登録試験社");window.tryIssuer=async()=>{const saving=registerInvoiceIssuer();document.getElementById("issuer-registration-submit").click();await saving};fixtureFailSave();tryIssuer()');
      assert.match(await run('document.getElementById("invoice-issuer-register-status").textContent'),/合成保存エラー/);
      assert.equal(await run('getInvoiceEditMeta().issuerName==="直接登録試験社"&&!listActiveIssuers().some(i=>i.name==="直接登録試験社")'),true);
      assert.equal(await run('isInvoiceMetaEditing()&&!document.getElementById("register-invoice-issuer-btn").disabled'),true);
      await run('window.registerWithExtra=registerInvoiceIssuer();document.getElementById("issuer-registration-type").value="法人";document.getElementById("issuer-registration-email").value="qa@example.invalid";fixtureFailSave();document.getElementById("issuer-registration-submit").click();registerWithExtra');
      assert.equal(await run('!listActiveIssuers().some(i=>i.name==="直接登録試験社")'),true);
      await run('window.retryIssuer=registerInvoiceIssuer();void 0');
      assert.equal(await run('document.getElementById("issuer-registration-type").value==="法人"&&document.getElementById("issuer-registration-email").value==="qa@example.invalid"'),true);
      await run('document.getElementById("issuer-registration-dialog").close();retryIssuer');
      await run('tryIssuer()');
      assert.equal(await run('fixtureLastSave.issuers.some(i=>i.name==="直接登録試験社"&&i.id===getInvoiceEditMeta().issuerSourceId&&i.areaId===activeManagementAreaId&&!i.logo&&!i.seal)'),true);
      await run('document.getElementById("meta-tab-bank").click();window.bankOwner=findInvoiceIssuer(getInvoiceEditMeta().issuerSourceId);window.fillBank=()=>directBankInputs().forEach((input,n)=>{input.value=["静岡","銀行","浜松支店","普通","0001234","試験名義"][n];input.dispatchEvent(new Event("input",{bubbles:true}))});fillBank();void 0');
      assert.equal(await run('document.getElementById("invoice-bank-fields").querySelectorAll("[required]").length===6&&directBankInputs().filter(input=>input.tagName==="SELECT").length===2'),true);
      assert.equal(await run('directBankInputs()[0].value="静岡銀行";validateDirectBank()'),false);
      assert.equal(await run('fillBank();directBankInputs()[2].value="  ";validateDirectBank()'),false);
      await run('fillBank();void 0');
      const bankLayout=()=>run('directBankInputs().map(input=>[input.offsetLeft,input.offsetTop,input.offsetWidth])');
      const narrowBank=await bankLayout();
      assert.ok(narrowBank.every(([left,top,width],i)=>left===narrowBank[0][0]&&width>0&&(!i||top>narrowBank[i-1][1])));
      win.setContentSize(1440,900);await new Promise(r=>setTimeout(r,200));
      const wideBank=await bankLayout();
      assert.ok(wideBank[0][1]===wideBank[1][1]&&wideBank[0][0]+wideBank[0][2]<=wideBank[1][0]&&wideBank[3][1]>wideBank[0][1]);
      await run('window.tryBank=async()=>{const pending=registerInvoiceBank();document.getElementById("bank-registration-submit").click();await pending};fixtureFailSave();tryBank()');
      assert.match(await run('document.getElementById("invoice-bank-register-status").textContent'),/合成保存エラー/);
      assert.equal(await run('!bankOwner.bankAccounts.length&&!getInvoiceEditMeta().issuerBankAccountId&&readDirectBank().accountNumber==="0001234"'),true);
      await run('tryBank()');
      assert.equal(await run('bankOwner.bankAccounts.length===1&&bankOwner.bankAccounts[0].id===getInvoiceEditMeta().issuerBankAccountId'),true);
      await run('applyInvoiceIssuerBankAccount(getInvoiceEditMeta().issuerBankAccountId);void 0');
      assert.equal(await run('getInvoiceEditMeta().bankInfo==="静岡銀行 浜松支店 普通 0001234"'),true);
      await run('window.beforeBankArea=activeManagementAreaId;activeManagementAreaId=createManagementId("area");syncIssuerInvoiceSelectors();registerInvoiceBank()');
      assert.equal(await run('document.getElementById("register-invoice-bank-btn").disabled&&bankOwner.bankAccounts.length===1'),true);
      await run('activeManagementAreaId=beforeBankArea;syncIssuerInvoiceSelectors();void 0');
      await run('closeMetaModal()');
      assert.equal(await run('appState.meta.issuerName!=="直接登録試験社"&&listActiveIssuers().some(i=>i.name==="直接登録試験社")'),true);
      assert.equal(await run('bankOwner.bankAccounts.length===1&&!appState.meta.issuerBankAccountId'),true);
      await run('closeSettingsModal()');
      await run('window.confirm=()=>true;window.desktopRegistrationBefore=JSON.stringify(appState.meta);openMetaModal();document.getElementById("meta-tab-customer").click();document.getElementById("meta-client-name").value="登録失敗試験";updateMeta("clientName","登録失敗試験");fixtureFailSave();registerInvoiceCustomer()');
      assert.equal(await run('(()=>{const a=document.getElementById("select-customer-btn").getBoundingClientRect(),b=document.getElementById("register-invoice-customer-btn").getBoundingClientRect(),p=document.getElementById("meta-client-name").getBoundingClientRect(),last=document.getElementById("meta-client-contact-person").getBoundingClientRect(),panel=document.getElementById("meta-panel-customer").getBoundingClientRect();return a.bottom<=p.top&&b.top>=last.bottom&&b.right<=panel.right+1&&b.left>=panel.left-1&&b.width>0})()'),true);
      assert.equal(await run('getInvoiceEditMeta().clientName==="登録失敗試験"&&listCustomers("登録失敗試験").length===0&&JSON.stringify(appState.meta)===desktopRegistrationBefore'),true);
      assert.match(await run('document.getElementById("invoice-customer-register-status").textContent'),/合成保存エラー/);
      await run('registerInvoiceCustomer()');
      assert.equal(await run('listCustomers("登録失敗試験").length===1&&getInvoiceEditMeta().customerId===listCustomers("登録失敗試験")[0].id&&JSON.stringify(appState.meta)===desktopRegistrationBefore'),true);
      await run('closeMetaModal();void 0');
      assert.equal(await run('JSON.stringify(appState.meta)===desktopRegistrationBefore&&listCustomers("登録失敗試験").length===1'),true);
      await run('saveMetaPreviewMode("confirmed")');
      assert.equal(await run('fixtureLastSave.userEnvironmentSettings.invoiceMetaPreviewMode==="confirmed"&&getMetaPreviewMode()==="confirmed"'),true);
      await run('window.desktopBefore=JSON.stringify(appState.meta);window.confirm=()=>true;openMetaModal();applyCustomerToInvoice(listCustomers("合成取引先")[0].id);void 0');
      assert.equal(await run('JSON.stringify(appState.meta)===desktopBefore&&getInvoiceEditMeta().clientName==="合成取引先"'),true);
      await run('closeMetaModal();void 0');
      assert.equal(await run('JSON.stringify(appState.meta)===desktopBefore'),true);
      await run('localStorage.setItem("fixture:saved-storage",JSON.stringify(fixtureLastSave));void 0');
      await load(false);
      await run('fixturePurchase();void 0');
      await wait('canUseSavedData()&&!document.body.inert');
      assert.equal(await run('storagePersistenceMode==="ready"&&getMetaPreviewMode()==="confirmed"'),true);
      await run('window.confirm=()=>true;document.getElementById("open-invoice-manager").click();void 0');
      const localCount = await run('listInvoiceRecords().length');
      assert.ok(localCount > 0);
      await run('document.querySelector("#invoice-list [data-invoice-delete]").click();void 0');
      await wait('!storageSaveInProgress&&listInvoiceRecords().length==='+String(localCount-1));
      assert.equal(await run('fixtureLastSave.invoices.length'),localCount-1);
      await run('closeInvoiceManager();window.resetTwice=()=>{const btn=document.getElementById("reset-btn");btn.click();btn.click()};setInvoiceBaseline();resetTwice();void 0');
      assert.equal(await run('document.getElementById("invoice-transition-backdrop").hidden&&JSON.stringify(cloneInvoiceState(appState))===JSON.stringify(cloneInvoiceState(createFreshState()))'),true);
      await run('appState.meta.subject="編集中の合成データ";noteInvoiceStateChanged();resetTwice();void 0');
      assert.equal(await run('!document.getElementById("invoice-transition-save-btn").hidden&&!document.getElementById("invoice-transition-backdrop").hidden'),true);
      await run('document.querySelector("#invoice-transition-backdrop .btn-ghost").click();void 0');
      assert.equal(await run('appState.meta.subject'), '編集中の合成データ');
      await run('resetTwice();document.getElementById("invoice-transition-discard-btn").click();void 0');
      assert.equal(await run('JSON.stringify(cloneInvoiceState(appState))===JSON.stringify(cloneInvoiceState(createFreshState()))'),true);
      await run('appState.meta.subject="失敗時に保持";noteInvoiceStateChanged();fixtureFailSave();resetTwice();document.getElementById("invoice-transition-save-btn").click();void 0');
      await wait('!invoiceSaveInProgress&&!document.getElementById("invoice-transition-save-btn").disabled');
      assert.equal(await run('getInvoiceIsDirty()&&appState.meta.subject==="失敗時に保持"&&!document.getElementById("invoice-transition-backdrop").hidden'),true);
      await run('document.getElementById("invoice-transition-save-btn").click();void 0');
      await wait('!pendingInvoiceTransition&&!invoiceSaveInProgress');
      assert.equal(await run('fixtureLastSave.invoices.some(i=>i.appState.meta.subject==="失敗時に保持")&&currentInvoiceId===null&&!getInvoiceIsDirty()'),true);
      console.log('RESULT:'+JSON.stringify(results));app.exit(0);
    }).catch(error=>{console.error(error);app.exit(1);});
  `);
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const child = spawn(require('electron'), [fixture, '--disable-background-networking'], { env:environment, stdio:['ignore','pipe','pipe'], windowsHide:true });
  let output = '', errors = '';
  child.stdout.on('data', data => { output += data; });
  child.stderr.on('data', data => { errors += data; });
  t.after(async () => {
    if (child.exitCode === null) {
      child.kill();
      await new Promise(resolve => child.once('exit', resolve));
    }
    cleanup(directory);
  });
  const exit = await new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject); });
  assert.equal(exit, 0, errors);
  for (const geometry of JSON.parse(output.match(/^RESULT:(.+)$/m)[1])) verifyGeometry(geometry);
});
