'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');

const url = new URL(process.env.INVOICE_CLOUD_QA_TEST_URL || 'http://127.0.0.1:8088/');
assert.equal(url.protocol, 'http:');
assert.equal(url.hostname, '127.0.0.1');

function browser(initialCookie = '') {
  let cookie = initialCookie;
  let csrf = '';
  async function request(body) {
    const headers = cookie ? { Cookie: cookie } : {};
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers,
      body: body && new URLSearchParams({ ...body, csrf }),
      redirect: 'manual'
    });
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(';', 1)[0];
      if (pair.startsWith('invoice_cloud_auth_qa=')) {
        cookie = /;\s*Max-Age=0(?:;|$)/i.test(line) ? '' : pair;
      }
    }
    const html = await response.text();
    csrf = /name="csrf" value="([a-f0-9]{64})"/.exec(html)?.[1] ?? '';
    return { status: response.status, html };
  }
  async function invoices(query = {}, state, csrfOverride = csrf) {
    const endpoint = new URL('/invoice-cloud-auth-qa/index.php', url);
    endpoint.search = new URLSearchParams({ mode: 'invoices', ...query });
    const response = await fetch(endpoint, {
      method: state ? 'POST' : 'GET',
      headers: { Cookie: cookie, 'X-Invoice-CSRF': csrfOverride, ...(state && { 'Content-Type': 'application/json' }) },
      body: state && JSON.stringify(state)
    });
    assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
    return { status: response.status, body: await response.json() };
  }
  return { request, invoices, get cookie() { return cookie; } };
}

async function register(session, name) {
  assert.equal((await session.request()).status, 200);
  const credentials = { email: `qa-${randomUUID()}@example.test`, password: 'Synthetic-Password-12' };
  assert.equal((await session.request({ ...credentials, display_name: name, action: 'register' })).status, 303);
  assert.match((await session.request()).html, /登録しました/);
  return credentials;
}

test('ローカルで登録・ログイン・表示名の確認・ログアウトができる', async () => {
  const registration = browser();
  const credentials = await register(registration, '合成登録者');
  const session = browser();
  assert.equal((await session.request()).status, 200);
  const anonymousCookie = session.cookie;
  const rejected = await session.request({ ...credentials, password: 'Synthetic-Wrong-12', action: 'login' });
  assert.equal(rejected.status, 401);
  assert.doesNotMatch(rejected.html, /id="signed-in-name"/);
  assert.equal((await session.request({ ...credentials, action: 'login' })).status, 303);
  assert.notEqual(session.cookie, anonymousCookie);
  assert.match((await session.request()).html, /id="signed-in-name">合成登録者</);
  const previousCookie = session.cookie;
  assert.equal((await session.request({ action: 'logout' })).status, 303);
  assert.equal(session.cookie, '');
  for (const guest of [session, browser(previousCookie)]) {
    const page = await guest.request();
    assert.equal(page.status, 200);
    assert.doesNotMatch(page.html, /id="signed-in-name"/);
    assert.match(page.html, /name="action" value="login"/);
  }
});

test('画像なし請求書を保存・取得でき、別のログインセッションには公開しない', async () => {
  const accounts = await Promise.all(['検証A', '検証B'].map(async name => {
    const account = browser();
    const credentials = await register(account, name);
    assert.equal((await account.request({ ...credentials, action: 'login' })).status, 303);
    assert.equal((await account.request()).status, 200);
    return account;
  }));
  const [a, b] = accounts;
  const state = {
    meta: { clientName: '架空の請求先', subject: '検証用請求書', issuerLogo: null, issuerSeal: '' },
    items: [{ id: 1, name: '検証明細', cost: 1750, bundleId: null }],
    bundles: []
  };
  const saved = await a.invoices({}, state);
  assert.equal(saved.status, 201);
  assert.match(saved.body.id, /^[1-9][0-9]*$/);
  const reloaded = browser(a.cookie);
  assert.equal((await reloaded.request()).status, 200);
  assert.deepEqual((await reloaded.invoices()).body.invoices.map(invoice => invoice.id), [saved.body.id]);
  assert.deepEqual(await reloaded.invoices({ id: saved.body.id }), { status: 200, body: { appState: state } });
  assert.deepEqual(await b.invoices(), { status: 200, body: { invoices: [], nextBefore: null, total: 0 } });
  assert.equal((await b.invoices({ id: saved.body.id })).status, 404);
  assert.equal((await browser().invoices({ id: saved.body.id })).status, 401);
  assert.equal((await b.invoices({}, { ...state, meta: { ...state.meta, issuerSeal: { dataUrl: 'data:image/png;base64,AA==' } } })).status, 422);
  const first = (await a.invoices()).body.invoices[0];
  assert.ok(first.updatedAt && first.createdAt);
  const revised = { ...state, meta: { ...state.meta, issueDate: '2026-12-23', subject: '更新' } };
  assert.equal((await a.invoices({id: saved.body.id}, revised)).status, 200);
  const updated = (await a.invoices()).body.invoices[0];
  assert.equal(updated.createdAt, first.createdAt);
  assert.ok(updated.updatedAt > first.updatedAt);
  assert.equal(updated.issueDate, '2026-12-23');
  assert.equal((await a.invoices({id: saved.body.id}, {})).status, 422);
  assert.deepEqual((await a.invoices()).body.invoices[0], updated);
  const deletion = { id: saved.body.id, action: 'delete' };
  assert.equal((await b.invoices(deletion, {})).status, 404);
  assert.equal((await browser().invoices(deletion, {})).status, 401);
  assert.equal((await a.invoices(deletion, {}, 'invalid')).status, 403);
  assert.equal((await a.invoices({ action: 'delete', id: '0' }, {})).status, 400);
  assert.equal((await a.invoices(deletion)).status, 400);
  assert.equal((await a.invoices()).body.total, 1);
  assert.equal((await a.invoices(deletion, {})).status, 200);
  assert.equal((await a.invoices(deletion, {})).status, 404);
  assert.equal((await a.invoices()).body.total, 0);
  if (process.env.INVOICE_QA_MIGRATION_FIXTURE === '1') {
    const legacy = browser();
    await legacy.request();
    assert.equal((await legacy.request({email:'migration@example.test',password:'Synthetic-Password-12',action:'login'})).status,303);
    await legacy.request();
    const firstPage = (await legacy.invoices()).body;
    assert.equal(firstPage.total,51);
    assert.equal(firstPage.invoices.length,50);
    assert.ok(firstPage.invoices.every(row => row.updatedAt === null));
    const secondPage = (await legacy.invoices({before:firstPage.nextBefore})).body;
    const all = [...firstPage.invoices,...secondPage.invoices];
    assert.equal(new Set(all.map(row=>row.id)).size,51);
    assert.deepEqual(all.map(row=>BigInt(row.id)),all.map(row=>BigInt(row.id)).sort((a,b)=>a>b?-1:a<b?1:0));
    const original = (await legacy.invoices({id:all[50].id})).body.appState;
    assert.equal(original.meta.issuerLogo.versionId,'33333333333333333333333333333333');
    assert.equal((await legacy.invoices({id:all[50].id,action:'delete'},{})).status,200);
    assert.equal((await legacy.invoices()).body.total,50);
  }
});

test('旧pxと新mmの印影幅を区別して保存・取得し、不正なmmを拒否する', async () => {
  const account = browser();
  const credentials = await register(account, '印影サイズ検証');
  assert.equal((await account.request({ ...credentials, action: 'login' })).status, 303);
  assert.equal((await account.request()).status, 200);
  const state = {
    meta: {
      issuerSeal: { dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAA7EAAAOxAGVKw4bAAAAC0lEQVQImWNgQAYAAA4AAbGa6gYAAAAASUVORK5CYII=' },
      issuerSealDisplayWidth: 56
    },
    items: [],
    bundles: []
  };
  const legacy = await account.invoices({}, state);
  assert.equal(legacy.status, 201);
  assert.deepEqual((await account.invoices({ id: legacy.body.id })).body.appState, state);
  const tall = {
    ...state,
    meta: {
      ...state.meta,
      issuerSeal: { dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAAECAIAAAArjXluAAAACXBIWXMAAA7EAAAOxAGVKw4bAAAAC0lEQVQImWNgwA0AABwAAUzphykAAAAASUVORK5CYII=' }
    }
  };
  assert.equal((await account.invoices({}, tall)).status, 201);
  for (const width of [5, 15]) {
    const invoice = { ...tall, meta: { ...tall.meta, issuerSealDisplayWidthMm: width } };
    assert.equal((await account.invoices({}, invoice)).status, 201);
  }
  for (const width of [16, 30]) {
    const invoice = { ...tall, meta: { ...tall.meta, issuerSealDisplayWidthMm: width } };
    const rejected = await account.invoices({ id: legacy.body.id }, invoice);
    assert.equal(rejected.status, 422);
    assert.match(rejected.body.error, /高さは30mmまで/);
  }
  const wide = { ...state, meta: { ...state.meta, issuerSealDisplayWidthMm: 30,
    issuerSeal: { dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAACXBIWXMAAA7EAAAOxAGVKw4bAAAAC0lEQVQImWNgwAUAABoAAaQ3efYAAAAASUVORK5CYII=' } } };
  assert.equal((await account.invoices({}, wide)).status, 201);
  for (const width of [5, 21, 30]) {
    const invoice = { ...state, meta: { ...state.meta, issuerSealDisplayWidthMm: width } };
    const saved = await account.invoices({}, invoice);
    assert.equal(saved.status, 201);
    assert.deepEqual((await account.invoices({ id: saved.body.id })).body.appState, invoice);
  }
  for (const width of [4, 31, 5.5, '21', null]) {
    const invoice = { ...state, meta: { ...state.meta, issuerSealDisplayWidthMm: width } };
    assert.equal((await account.invoices({ id: legacy.body.id }, invoice)).status, 422);
  }
  assert.deepEqual((await account.invoices({ id: legacy.body.id })).body.appState, state);
});

test('サーバー向けの設定なし・無効・不正・HTTPでは画面を開かない', t => {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'invoice-auth-hosted-test-'));
  t.after(() => {
    assert.equal(realpathSync(root), root);
    rmSync(root, { recursive: true, force: true });
  });
  const web = join(root, 'public_html', 'invoice-cloud-auth-qa');
  mkdirSync(web, { recursive: true });
  const index = join(web, 'index.php');
  const config = join(root, 'invoice-cloud-auth-qa-config.json');
  copyFileSync(join(__dirname, 'public', 'index.php'), index);
  const probe = join(root, 'probe.php');
  writeFileSync(probe, `<?php
$_SERVER['HTTPS'] = $argv[2];
$_SERVER['HTTP_HOST'] = 'qa.example.test';
$_SERVER['REQUEST_METHOD'] = 'GET';
ob_start();
register_shutdown_function(static function (): void {
    $body = ob_get_clean();
    echo json_encode([
        'status' => http_response_code() ?: 200,
        'body' => $body,
        'session' => session_status() === PHP_SESSION_ACTIVE,
        'cookie' => session_get_cookie_params(),
    ], JSON_THROW_ON_ERROR);
});
require $argv[1];
`, 'utf8');
  function page(https) {
    const result = spawnSync(process.env.INVOICE_CLOUD_QA_PHP || 'php', [
      '-n', '-d', `session.save_path=${root}`, probe, index, https ? 'on' : 'off'
    ], { encoding: 'utf8' });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    return JSON.parse(result.stdout);
  }
  function blocked(https) {
    const { status, body, session } = page(https);
    assert.deepEqual({ status, body, session }, { status: 404, body: '', session: false });
  }
  const valid = {
    enabled: true, host: 'localhost', database: 'test_invoice_cloud_auth_qa',
    username: 'qa-test', password: 'synthetic-password'
  };
  blocked(true);
  writeFileSync(config, JSON.stringify({ ...valid, enabled: false }));
  blocked(true);
  writeFileSync(config, '{invalid-json');
  blocked(true);
  writeFileSync(config, JSON.stringify({ ...valid, database: 'qa;host=other' }));
  blocked(true);
  writeFileSync(config, JSON.stringify(valid));
  blocked(false);
  const available = page(true);
  assert.equal(available.status, 200);
  assert.match(available.body, /アカウント登録/);
  assert.doesNotMatch(available.body, /synthetic-password|qa-test|test_invoice_cloud_auth_qa/);
  assert.equal(available.cookie.path, '/invoice-cloud-auth-qa/');
  assert.equal(available.cookie.secure, true);
});
