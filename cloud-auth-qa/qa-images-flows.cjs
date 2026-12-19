'use strict';

// Run against a disposable loopback MySQL/MariaDB instance only. The tests
// start their own PHP server, files and sessions, and create synthetic rows.
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const zlib = require('node:zlib');
const { test, before, after } = require('node:test');

const php = process.env.INVOICE_CLOUD_QA_PHP || 'php';
const maxBytes = 16 * 1024 * 1024;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
let root, publicRoot, images, endpoint, server, a, b, c, accountA, accountB, accountC;
let original, processed, originalBytes, processedBytes, invoiceId, invoiceState;

function phpRun(code, args = []) {
  const result = spawnSync(php, ['-d', 'display_errors=0', '-r', code, ...args], { encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, 0, 'Local PHP command failed');
  return result.stdout;
}

function sql(query, params = [], ddl = false) {
  return JSON.parse(phpRun(`
    try {
      $port=(int)(getenv('INVOICE_CLOUD_QA_DB_PORT') ?: 3306);
      $db=new PDO("mysql:host=127.0.0.1;port=$port;dbname=invoice_cloud_auth_qa;charset=utf8mb4",
        getenv('INVOICE_CLOUD_QA_DB_USER'),getenv('INVOICE_CLOUD_QA_DB_PASSWORD'),
        [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
      if ($argv[3]==='1') { $db->exec($argv[1]); echo 'null'; }
      else { $stmt=$db->prepare($argv[1]); $stmt->execute(json_decode($argv[2],true)); echo json_encode($stmt->fetchAll(PDO::FETCH_ASSOC)); }
    } catch (Throwable) { exit(1); }
  `, [query, JSON.stringify(params), ddl ? '1' : '0']));
}

async function freePort() {
  const socket = net.createServer();
  await new Promise((resolve, reject) => { socket.once('error', reject); socket.listen(0, '127.0.0.1', resolve); });
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return port;
}

function client() {
  let cookie = '', csrf = '';
  async function request(query = {}, body, mime, token = csrf) {
    const url = new URL(endpoint);
    url.search = new URLSearchParams(query);
    const headers = { ...(cookie ? { Cookie: cookie } : {}), 'X-Invoice-CSRF': token };
    if (mime) headers['Content-Type'] = mime;
    const response = await fetch(url, { method: body === undefined ? 'GET' : 'POST', headers, body, redirect: 'manual' });
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(';', 1)[0];
      if (pair.startsWith('invoice_cloud_auth_qa=')) cookie = /;\s*Max-Age=0(?:;|$)/i.test(line) ? '' : pair;
    }
    return response;
  }
  async function register(name) {
    const email = 'image-qa-' + randomUUID() + '@example.test';
    const password = randomUUID();
    const initial = await request({ mode: 'session' });
    csrf = (await initial.json()).csrf;
    assert.equal((await request({}, new URLSearchParams({ action: 'register', display_name: name, email, password, csrf }))).status, 303);
    const login = await request({ mode: 'session' }, new URLSearchParams({ action: 'login', email, password, csrf }));
    assert.equal(login.status, 200);
    const state = await login.json();
    assert.equal(state.displayName, name);
    csrf = state.csrf;
    return email;
  }
  async function image(action, query = {}, body, mime = 'image/png', token = csrf) {
    return request({ mode: 'images', action, ...query }, body, body === undefined ? undefined : mime, token);
  }
  return { register, image, request };
}

const crcTable = Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let i = 0; i < 8; i++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});
function chunk(type, bytes) {
  const body = Buffer.concat([Buffer.from(type), bytes]);
  let crc = 0xffffffff;
  for (const byte of body) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  const head = Buffer.alloc(4), tail = Buffer.alloc(4);
  head.writeUInt32BE(bytes.length);
  tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([head, body, tail]);
}
function png(width, height, shade = 0, headerOnly = false) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const chunks = [Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header)];
  if (!headerOnly) {
    const stride = width * 4 + 1;
    const raw = shade === null ? randomBytes(stride * height) : Buffer.alloc(stride * height, shade);
    for (let y = 0; y < height; y++) raw[y * stride] = 0;
    chunks.push(chunk('IDAT', zlib.deflateSync(raw)));
  }
  chunks.push(chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(chunks);
}

async function expectJson(response, status) {
  assert.equal(response.status, status);
  assert.match(response.headers.get('content-type') || '', /^application\/json/);
  return response.json();
}

before(async () => {
  assert.equal(process.env.INVOICE_CLOUD_QA_IMAGE_TEST_DB, '1', 'Use an explicitly disposable loopback database');
  assert.ok(process.env.INVOICE_CLOUD_QA_DB_USER && process.env.INVOICE_CLOUD_QA_DB_PASSWORD, 'Disposable DB credentials required');
  // Check required tables; never apply schema to an existing database automatically.
  sql('SELECT id FROM invoice_qa_image_assets LIMIT 0');
  sql('SELECT id FROM invoice_qa_image_versions LIMIT 0');
  sql('SELECT id FROM invoice_qa_invoices LIMIT 0');
  assert.equal(phpRun('echo extension_loaded("gd") && extension_loaded("pdo_mysql") ? "yes" : "no";'), 'yes');
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'invoice-qa-images-'));
  publicRoot = path.join(root, 'www');
  images = path.join(root, 'images');
  const web = path.join(publicRoot, 'invoice-cloud-auth-qa');
  const sessions = path.join(root, 'sessions');
  for (const directory of [web, images, sessions]) fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  for (const file of ['index.php', 'invoices.php', 'images.php', 'style.css']) fs.copyFileSync(path.join(__dirname, 'public', file), path.join(web, file));
  const port = await freePort();
  endpoint = 'http://127.0.0.1:' + port + '/invoice-cloud-auth-qa/index.php';
  server = spawn(php, ['-d', 'display_errors=0', '-d', 'memory_limit=256M', '-d', 'post_max_size=16M',
    '-d', 'session.save_path=' + sessions, '-S', '127.0.0.1:' + port, '-t', publicRoot], {
    env: { ...process.env, INVOICE_CLOUD_QA_ENABLED: '1', INVOICE_CLOUD_QA_IMAGE_DIRECTORY: images },
    stdio: 'ignore', windowsHide: true
  });
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { ready = (await fetch(endpoint + '?mode=session')).ok; } catch { /* wait for PHP */ }
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, 'Local PHP server did not start');
  a = client(); b = client(); c = client();
  const [emailA, emailB, emailC] = [await a.register('合成画像A'), await b.register('合成画像B'), await c.register('合成画像C')];
  [accountA, accountB, accountC] = [emailA, emailB, emailC].map(email =>
    sql('SELECT CAST(id AS CHAR) AS id FROM invoice_qa_registered_accounts WHERE email = ?', [email])[0].id);
  originalBytes = png(14, 16, 0);
  processedBytes = png(7, 8, 18);
  invoiceState = { meta: { subject: '旧画像請求書', issuerSeal: { dataUrl: 'data:image/png;base64,' + processedBytes.toString('base64') }, issuerSealDisplayWidth: 19, issuerSealDisplayWidthMm: 5 }, items: [], bundles: [] };
  invoiceId = (await expectJson(await a.request({ mode: 'invoices' }, JSON.stringify(invoiceState), 'application/json'), 201)).id;
  original = (await expectJson(await a.image('original', {}, originalBytes), 200)).asset;
  processed = (await expectJson(await a.image('processed', { originalId: original.id, kind: 'seal' }, processedBytes), 200)).version;
});

after(async () => {
  if (server && server.exitCode === null) {
    const stopped = new Promise(resolve => server.once('exit', resolve));
    server.kill();
    await stopped;
  }
  if (root) {
    assert.equal(fs.realpathSync(root), root);
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
});

function ownerDirectory() { return path.join(images, 'account-' + accountA); }

test('Web画像の原画像・加工済みPNGを登録し、所属別のハッシュと関連を保持する', async () => {
  assert.equal(original.sha256, sha(originalBytes));
  assert.deepEqual([original.width, original.height, original.byteLength, original.mime, original.isOriginal], [14,16,originalBytes.length,'image/png',true]);
  assert.deepEqual((await expectJson(await a.image('original', {}, originalBytes), 200)).asset, original);
  assert.deepEqual((await expectJson(await a.image('hash', { sha256: original.sha256 }), 200)).asset, original);
  assert.equal(processed.original.id, original.id);
  assert.equal(processed.processed.sha256, sha(processedBytes));
  assert.equal(processed.processed.isOriginal, false);
  assert.deepEqual((await expectJson(await a.image('processed', { originalId: original.id, kind: 'seal' }, processedBytes), 200)).version, processed);
  assert.deepEqual((await expectJson(await a.image('version', { id: processed.id }), 200)).version, processed);
  for (const [asset, bytes] of [[original, originalBytes], [processed.processed, processedBytes]]) {
    assert.deepEqual((await expectJson(await a.image('asset', { id: asset.id }), 200)).asset, asset);
    const response = await a.image('content', { id: asset.id });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
    assert.deepEqual(fs.readFileSync(path.join(ownerDirectory(), asset.sha256 + '.bin')), bytes);
  }
  assert.equal(fs.readdirSync(ownerDirectory()).length, 2);
  const other = (await expectJson(await b.image('original', {}, originalBytes), 200)).asset;
  assert.notEqual(other.id, original.id);
  assert.equal(other.sha256, original.sha256);
  assert.equal(sql('SELECT account_id FROM invoice_qa_image_assets WHERE sha256 = ? AND account_id IN (?, ?)', [original.sha256, accountA, accountB]).length, 2);
});

test('Web画像APIは未ログイン・CSRF・他利用者・不正IDと直接URLを拒否する', async () => {
  const guest = client();
  assert.equal((await guest.image('original', {}, originalBytes)).status, 401);
  assert.equal((await guest.image('content', { id: original.id })).status, 401);
  assert.equal((await a.image('original', {}, originalBytes, 'image/png', 'bad')).status, 403);
  assert.equal((await a.image('content', { id: original.id }, undefined, undefined, 'bad')).status, 403);
  for (const [action, id] of [['asset', original.id], ['content', original.id], ['version', processed.id]]) {
    assert.equal((await b.image(action, { id })).status, 404);
  }
  assert.equal((await b.image('processed', { originalId: original.id, kind: 'seal' }, processedBytes)).status, 404);
  assert.equal((await b.image('hash', { sha256: processed.processed.sha256 })).status, 404);
  assert.equal((await a.image('hash', { sha256: '../x' })).status, 400);
  assert.equal((await a.image('processed', { originalId: processed.processed.id, kind: 'seal' }, processedBytes)).status, 404);
  assert.equal((await a.image('content', { id: '../invoice.sqlite' })).status, 400);
  assert.equal((await a.image('processed', { originalId: '../x', kind: 'seal' }, processedBytes)).status, 400);
  assert.equal((await a.image('content', { id: 'f'.repeat(32) })).status, 404);
  assert.equal((await b.image('delete', { id: original.id }, originalBytes)).status, 400);
  assert.equal((await fetch(new URL('/images/account-' + accountA + '/' + original.sha256 + '.bin', endpoint))).status, 404);
  assert.equal((await fetch(new URL('images.php', endpoint))).status, 404);
});

test('Web画像APIは形式・破損・容量・画素数・加工寸法の境界を検査する', { timeout: 90000 }, async () => {
  assert.equal((await a.image('original', {}, originalBytes, 'image/svg+xml')).status, 415);
  assert.equal((await a.image('original', {}, originalBytes, 'image/jpeg')).status, 422);
  assert.equal((await a.image('original', {}, png(14, 16, 0, true))).status, 422);
  assert.equal((await a.image('original', {}, Buffer.alloc(maxBytes + 1))).status, 413);
  assert.equal((await a.image('original', {}, Buffer.alloc(maxBytes))).status, 422);
  assert.equal((await a.image('original', {}, png(4001, 4000, 0, true))).status, 413);
  const boundary = (await expectJson(await a.image('original', {}, png(4000, 4000)), 200)).asset;
  assert.equal(boundary.width * boundary.height, 16_000_000);
  const large = png(1600, 1600, null);
  assert.ok(large.length > 9 * 1024 * 1024 && large.length < maxBytes);
  assert.equal((await expectJson(await a.image('original', {}, large), 200)).asset.sha256, sha(large));
  const seal = await expectJson(await a.image('processed', { originalId: boundary.id, kind: 'seal' }, png(709, 709)), 200);
  assert.equal(seal.version.processed.width, 709);
  assert.equal((await a.image('processed', { originalId: boundary.id, kind: 'seal' }, png(710, 709))).status, 422);
  assert.equal((await a.image('processed', { originalId: boundary.id, kind: 'logo' }, png(750, 350))).status, 200);
  assert.equal((await a.image('processed', { originalId: boundary.id, kind: 'logo' }, png(750, 351))).status, 422);
  assert.equal((await a.image('processed', { originalId: original.id, kind: 'seal' }, png(15, 16))).status, 422);
});

test('Web画像のファイル公開失敗とDB登録失敗は既存画像と請求書を保持する', async () => {
  const before = fs.readFileSync(path.join(ownerDirectory(), original.sha256 + '.bin'));
  const conflicting = png(10, 12, 43);
  const conflictFile = path.join(ownerDirectory(), sha(conflicting) + '.bin');
  fs.writeFileSync(conflictFile, 'synthetic conflicting file');
  assert.equal((await a.image('original', {}, conflicting)).status, 503);
  assert.equal(fs.readFileSync(conflictFile, 'utf8'), 'synthetic conflicting file');
  assert.equal(sql('SELECT id FROM invoice_qa_image_assets WHERE account_id = ? AND sha256 = ?', [accountA, sha(conflicting)]).length, 0);

  // A regular file where the account directory must be prevents any upload.
  const blocked = path.join(images, 'account-' + accountC);
  fs.writeFileSync(blocked, 'not a directory');
  assert.equal((await c.image('original', {}, originalBytes)).status, 503);
  assert.equal(fs.readFileSync(blocked, 'utf8'), 'not a directory');

  const newCrop = png(6, 7, 96);
  const trigger = 'qa_image_failure_' + randomUUID().replaceAll('-', '');
  const versionCount = sql('SELECT id FROM invoice_qa_image_versions WHERE account_id = ?', [accountA]).length;
  assert.match(accountA, /^[0-9]+$/);
  sql('CREATE TRIGGER ' + trigger + ' BEFORE INSERT ON invoice_qa_image_versions FOR EACH ROW BEGIN IF NEW.account_id = ' +
    accountA + " THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'synthetic failure'; END IF; END", [], true);
  try {
    assert.equal((await a.image('processed', { originalId: original.id, kind: 'seal' }, newCrop)).status, 503);
    assert.equal(sql('SELECT id FROM invoice_qa_image_assets WHERE account_id = ? AND sha256 = ?', [accountA, sha(newCrop)]).length, 0);
    assert.equal(sql('SELECT id FROM invoice_qa_image_versions WHERE account_id = ?', [accountA]).length, versionCount);
  } finally {
    sql('DROP TRIGGER ' + trigger, [], true);
  }
  // A fully written orphan is safe to reuse on retry; it had no committed asset.
  const recovered = await expectJson(await a.image('processed', { originalId: original.id, kind: 'seal' }, newCrop), 200);
  assert.equal(recovered.version.processed.sha256, sha(newCrop));
  assert.deepEqual(fs.readFileSync(path.join(ownerDirectory(), original.sha256 + '.bin')), before);
  assert.deepEqual((await expectJson(await a.image('version', { id: processed.id }), 200)).version, processed);
  assert.deepEqual((await expectJson(await a.request({ mode: 'invoices', id: invoiceId }), 200)).appState, invoiceState);
  assert.ok(!fs.readdirSync(ownerDirectory()).some(name => name.startsWith('.upload-')));
});

test('Web画像の保存ルートは公開領域内・相対パス・不正設定を拒否する', () => {
  const modulePath = path.join(__dirname, 'public', 'images.php');
  const alias = path.join(root, 'alias');
  fs.symlinkSync(images, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const result = phpRun(`
    require $argv[1];
    $_SERVER['DOCUMENT_ROOT']=$argv[2];
    $valid=qaImageDirectory($argv[3],null);
    if ($valid!==realpath($argv[3])) exit(1);
    foreach ([$argv[2], dirname($argv[2]), 'relative', '', $argv[3].'/../images', $argv[3].'/missing', $argv[4]] as $invalid) {
      try { qaImageDirectory($invalid,null); exit(2); } catch (QaImageError $error) { if($error->status!==503) exit(3); }
    }
    echo 'ok';
  `, [modulePath, publicRoot, images, alias]);
  assert.equal(result, 'ok');
});

test('請求書は画像の組IDを保存し、上書きと再取得でも過去の画像を保持する', async () => {
  const logoSource = (await expectJson(await a.image('original', {}, png(750, 350, null)), 200)).asset;
  const logoBytes = png(500, 250, null);
  assert.ok(logoBytes.length > 64 * 1024);
  const logo = (await expectJson(await a.image('processed', { originalId: logoSource.id, kind: 'logo' }, logoBytes), 200)).version;
  const snapshot = { meta: { subject: '画像参照', issuerLogo: { versionId: logo.id },
    issuerSeal: { versionId: processed.id }, issuerSealDisplayWidth: 32, issuerSealDisplayWidthMm: 21 }, items: [], bundles: [] };
  const save = (state, id) => a.request({ mode: 'invoices', ...(id ? { id } : {}) }, JSON.stringify(state), 'application/json');
  const read = id => a.request({ mode: 'invoices', id });
  const id = (await expectJson(await save(snapshot), 201)).id;
  const historyId = (await expectJson(await save(snapshot), 201)).id;
  const stored = sql('SELECT app_state FROM invoice_qa_invoices WHERE id = ?', [id])[0].app_state;
  assert.deepEqual(JSON.parse(stored), snapshot);
  assert.deepEqual((await expectJson(await read(id), 200)).appState, snapshot);
  const list = await expectJson(await a.request({ mode: 'invoices' }), 200);
  assert.ok(list.invoices.some(row => row.id === id));
  assert.ok(!JSON.stringify(list).includes(processed.id));
  const newCrop = png(4, 5, 44);
  const recropped = (await expectJson(await a.image('processed', { originalId: original.id, kind: 'seal' }, newCrop), 200)).version;
  const changed = structuredClone(snapshot);
  changed.meta.issuerSeal.versionId = recropped.id;
  changed.meta.issuerSealDisplayWidthMm = 15;
  assert.equal((await expectJson(await save(changed, id), 200)).id, id);
  assert.deepEqual((await expectJson(await read(id), 200)).appState, changed);
  assert.deepEqual((await expectJson(await a.image('version', { id: processed.id }), 200)).version, processed);
  assert.deepEqual(Buffer.from(await (await a.image('content', { id: original.id })).arrayBuffer()), originalBytes);
  assert.deepEqual(Buffer.from(await (await a.image('content', { id: recropped.processed.id })).arrayBuffer()), newCrop);
  assert.deepEqual((await expectJson(await read(historyId), 200)).appState, snapshot);
  assert.deepEqual(Buffer.from(await (await a.image('content', { id: logo.processed.id })).arrayBuffer()), logoBytes);
  assert.deepEqual((await expectJson(await read(invoiceId), 200)).appState, invoiceState);
});

test('請求書の画像参照は所有者・用途・高さ・ファイルを検証し、不正な上書きを拒否する', async () => {
  const state = { meta: { issuerSeal: { versionId: processed.id }, issuerSealDisplayWidth: 32,
    issuerSealDisplayWidthMm: 21 }, items: [], bundles: [] };
  const save = (client, snapshot, id) => client.request({ mode: 'invoices', ...(id ? { id } : {}) }, JSON.stringify(snapshot), 'application/json');
  const id = (await expectJson(await save(a, state), 201)).id;
  assert.equal((await save(b, state)).status, 404);
  assert.equal((await save(b, state, id)).status, 404);
  assert.equal((await b.request({ mode: 'invoices', id })).status, 404);
  for (const [image, mm, status] of [
    [{ versionId: '../invalid' }, 21, 422],
    [{ versionId: processed.id, dataUrl: 'invalid' }, 21, 422],
    [{ versionId: '0'.repeat(32) }, 21, 404],
    [{ versionId: processed.id }, 30, 422]
  ]) {
    const invalid = { ...state, meta: { ...state.meta, issuerSeal: image, issuerSealDisplayWidthMm: mm } };
    assert.equal((await save(a, invalid, id)).status, status);
  }
  assert.equal((await save(a, { ...state, meta: { issuerLogo: { versionId: processed.id } } }, id)).status, 422);
  const file = path.join(ownerDirectory(), processed.processed.sha256 + '.bin');
  const moved = file + '.test-moved';
  fs.renameSync(file, moved);
  try { assert.equal((await save(a, state, id)).status, 503); }
  finally { fs.renameSync(moved, file); }
  assert.deepEqual((await expectJson(await a.request({ mode: 'invoices', id }), 200)).appState, state);
});
