'use strict';

const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const { deflateSync } = require('node:zlib');
const { before, test } = require('node:test');

const endpoint = process.env.INVOICE_CLOUD_QA_TEST_URL;
const id = prefix => `${prefix}_${randomBytes(16).toString('hex')}`;
let a, b, guest, issuerId, customerId, bank1, bank2, otherIssuer, otherBank, logo, seal, foreignLogo, invoiceId, invoiceSnapshot;

function client() {
  let cookie = '', csrf = '';
  async function request(query, body, type, token = csrf) {
    const url = new URL('index.php', endpoint);
    url.search = new URLSearchParams(query);
    const headers = { ...(cookie ? { Cookie: cookie } : {}), 'X-Invoice-CSRF': token };
    if (type) headers['Content-Type'] = type;
    const response = await fetch(url, { method: body === undefined ? 'GET' : 'POST', headers, body, redirect: 'manual' });
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(';', 1)[0];
      if (pair.startsWith('invoice_cloud_auth_qa=')) cookie = /Max-Age=0/i.test(line) ? '' : pair;
    }
    return response;
  }
  async function register(name) {
    const email = `master-qa-${randomUUID()}@example.test`, password = randomUUID();
    csrf = (await (await request({ mode: 'session' })).json()).csrf;
    assert.equal((await request({}, new URLSearchParams({ action: 'register', display_name: name, email, password, csrf }))).status, 303);
    const state = await json(await request({ mode: 'session' }, new URLSearchParams({ action: 'login', email, password, csrf })), 200);
    assert.equal(state.displayName, name);
    csrf = state.csrf;
  }
  const get = (resource, query = {}, token = csrf) => request({ mode: 'masters', resource, ...query }, undefined, undefined, token);
  const write = (resource, operations, token = csrf) => request({ mode: 'masters', resource }, JSON.stringify({ operations }), 'application/json', token);
  const invoices = (params = {}, snapshot) => request({ mode: 'invoices', ...params }, snapshot === undefined ? undefined : JSON.stringify(snapshot), snapshot === undefined ? undefined : 'application/json');
  const image = (action, params = {}, bytes) => request({ mode: 'images', action, ...params }, bytes, bytes === undefined ? undefined : 'image/png');
  return { register, get, write, invoices, image, request };
}

async function json(response, status) {
  assert.equal(response.status, status);
  assert.match(response.headers.get('content-type') || '', /^application\/json/);
  assert.match(response.headers.get('cache-control') || '', /no-store/);
  return response.json();
}

function png(shade) {
  function chunk(type, bytes) {
    const body = Buffer.concat([Buffer.from(type), bytes]);
    let crc = 0xffffffff;
    for (const byte of body) {
      crc ^= byte;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    const head = Buffer.alloc(4), tail = Buffer.alloc(4);
    head.writeUInt32BE(bytes.length);
    tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([head, body, tail]);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(16); header.writeUInt32BE(16, 4); header[8] = 8; header[9] = 6;
  const raw = Buffer.alloc(16 * 65, shade);
  for (let i = 0; i < 16; i++) raw[i * 65] = 0;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

async function registerImage(account, kind, shade) {
  const original = (await json(await account.image('original', {}, png(shade)), 200)).asset;
  // Existing image API returns an asset ID for the original and a version ID for the processed pair.
  const version = (await json(await account.image('processed', { originalId: original.id, kind }, png(shade + 5)), 200)).version;
  assert.match(version.id, /^[0-9a-f]{32}$/);
  return { versionId: version.id };
}

const create = (id, data) => ({ op: 'create', id, data });
const update = (id, revision, data) => ({ op: 'update', id, expectedRevision: revision, data });
const remove = (id, revision) => ({ op: 'delete', id, expectedRevision: revision });

before(async () => {
  assert.equal(process.env.INVOICE_CLOUD_QA_IMAGE_TEST_DB, '1', 'Use a disposable loopback database only');
  assert.match(endpoint || '', /^http:\/\/127\.0\.0\.1:\d+\/invoice-cloud-auth-qa\/$/);
  a = client(); b = client(); guest = client();
  await a.register('管理機能検証A'); await b.register('管理機能検証B');
  issuerId = id('issuer'); customerId = id('customer'); bank1 = id('bank'); bank2 = id('bank');
  otherIssuer = id('issuer'); otherBank = id('bank');
  logo = await registerImage(a, 'logo', 80); seal = await registerImage(a, 'seal', 100);
  foreignLogo = await registerImage(b, 'logo', 120);
  invoiceSnapshot = {
    meta: { invoiceNo: 'MASTER-QA', clientName: '過去の取引先', issuerName: '過去の発行者', bankInfo: '過去の口座',
      customerId, issuerSourceId: issuerId, issuerBankAccountId: bank1, issuerLogo: logo, issuerSeal: seal,
      issuerSealDisplayWidth: 79, issuerSealDisplayWidthMm: 21 },
    items: [{ id: 1, name: '合成明細', cost: 1000, bundleId: null }], bundles: [],
  };
  invoiceId = (await json(await a.invoices({}, invoiceSnapshot), 201)).id;
});

test('管理APIは未認証・CSRF不一致・直接アクセス・任意の所有者指定を拒否する', async () => {
  await json(await guest.get('issuers'), 401);
  await json(await guest.write('customers', [create(id('customer'), { name: 'guest' })]), 401);
  await json(await a.get('issuers', {}, 'wrong'), 403);
  await json(await a.write('customers', [create(id('customer'), { name: 'invalid token' })], 'wrong'), 403);
  await json(await a.get('customers', { account_id: '1' }), 400);
  await json(await a.write('customers', [create(id('customer'), { name: 'invalid owner', account_id: '1' })]), 422);
  assert.equal((await fetch(new URL('masters.php', endpoint))).status, 404);
});

test('取引先をアカウント内で登録・読込・更新し、他者の操作と古い更新番号を拒否する', async () => {
  const data = { name: '  検証取引先  ', postalCode: '001-0001', contactPerson: '担当者' };
  const first = (await json(await a.write('customers', [create(customerId, data)]), 201)).records[0];
  assert.equal(first.name, '検証取引先'); assert.equal(first.postalCode, '001-0001'); assert.equal(first.revision, '1');
  assert.deepEqual((await json(await a.get('customers'), 200)).records.map(row => row.id), [customerId]);
  assert.equal((await json(await b.get('customers'), 200)).records.length, 0);
  await json(await b.get('customers', { id: customerId }), 404);
  await json(await b.write('customers', [update(customerId, '1', { name: 'foreign edit' })]), 404);
  await json(await b.write('customers', [remove(customerId, '1')]), 404);
  const next = (await json(await a.write('customers', [update(customerId, '1', { name: '更新取引先' })]), 200)).records[0];
  assert.equal(next.revision, '2'); assert.equal(next.postalCode, data.postalCode);
  assert.equal(next.createdAt, first.createdAt); assert.ok(next.updatedAt >= first.updatedAt);
  await json(await a.write('customers', [update(customerId, '1', { name: 'stale' })]), 409);
  await json(await a.write('customers', [remove(customerId, '1')]), 409);
  assert.deepEqual((await json(await a.get('customers', { id: customerId }), 200)).record, next);
});

test('発行者と複数口座を同時に保存、順序・口座番号・画像組を保持し、他者の所属を拒否する', async () => {
  const record = (await json(await a.write('issuers', [create(issuerId, {
    name: '検証発行者', logo, seal, sealDisplayWidthMm: 21, sealDisplayWidth: 79,
    bankAccounts: [{ id: bank1, accountNumber: '0001234', bankName: '合成銀行A' }, { id: bank2, bankName: '静岡', bankType: '銀行' }],
  })]), 201)).records[0];
  assert.deepEqual(record.bankAccounts.map(x => x.id), [bank1, bank2]);
  assert.equal(record.bankAccounts[0].accountNumber, '0001234');
  assert.equal(Object.hasOwn(record.bankAccounts[0],'bankType'),false);
  assert.equal(record.bankAccounts[1].bankType,'銀行');
  for (const invalid of ['不明','銀\u0000行','x'.repeat(33),42,null]) {
    await json(await a.write('issuers',[update(issuerId,'1',{bankAccounts:[{id:bank1},{id:bank2,bankType:invalid}]})]),422);
  }
  assert.deepEqual((await json(await a.get('issuers',{id:issuerId}),200)).record,record);
  assert.deepEqual(record.logo, logo); assert.deepEqual(record.seal, seal);
  assert.equal(record.sealDisplayWidthMm, 21); assert.equal(record.revision, '1');
  await json(await b.write('issuers', [create(otherIssuer, { name: '別アカウント', logo: foreignLogo, bankAccounts: [{ id: otherBank }] })]), 201);
  assert.deepEqual((await json(await a.get('issuers'), 200)).records.map(x => x.id), [issuerId]);
  await json(await b.get('issuers', { id: issuerId }), 404);
  await json(await b.write('issuers', [update(issuerId, '1', { name: 'foreign' })]), 404);
  await json(await b.write('issuers', [remove(issuerId, '1')]), 404);
  await json(await a.write('issuers', [update(issuerId, '1', { logo: foreignLogo })]), 404);
  await json(await a.write('issuers', [update(issuerId, '1', { logo: seal })]), 422);
  const saved = (await json(await a.write('issuers', [update(issuerId, '1', { bankAccounts: [{ id: bank2, bankName: '更新B' }, { id: bank1 }] })]), 200)).records[0];
  assert.equal(saved.revision, '2'); assert.deepEqual(saved.bankAccounts.map(x => x.id), [bank2, bank1]);
  assert.equal(saved.bankAccounts[1].accountNumber, '0001234');
  assert.equal(saved.bankAccounts[0].bankType,'銀行');
  assert.equal(Object.hasOwn(saved.bankAccounts[1],'bankType'),false);
  assert.deepEqual(saved.logo, logo);
  assert.deepEqual((await json(await a.get('issuers', { id: issuerId }), 200)).record, saved);
});

test('一括処理途中の入力不正・口座重複で発行者と口座の全変更をロールバックする', async () => {
  const prior = (await json(await a.get('issuers', { id: issuerId }), 200)).record;
  const newIssuer = id('issuer');
  await json(await a.write('issuers', [create(newIssuer, { name: 'rollback' }), update(issuerId, '2', { bankAccounts: [{ id: bank1 }, { id: otherBank }] })]), 409);
  await json(await a.get('issuers', { id: newIssuer }), 404);
  assert.deepEqual((await json(await a.get('issuers', { id: issuerId }), 200)).record, prior);
  await json(await a.write('issuers', [update(issuerId, '2', { name: 'rollback' }), create(newIssuer, { invalid: true })]), 422);
  assert.deepEqual((await json(await a.get('issuers', { id: issuerId }), 200)).record, prior);
  await json(await a.write('issuers', [update(issuerId, '2', { bankAccounts: [{ id: bank1 }, { id: bank1 }] })]), 422);
  assert.deepEqual((await json(await a.get('issuers', { id: issuerId }), 200)).record, prior);
});

test('業務設定は本人の空オブジェクトを取得・保存・初期化し、未承認の項目を拒否する', async () => {
  assert.deepEqual((await json(await a.get('business-settings'), 200)).record, { exists: false, revision: null, settings: {} });
  const first = (await json(await a.write('business-settings', [{ op: 'create', data: { settings: {} } }]), 201)).records[0];
  assert.equal(first.revision, '1');
  assert.equal((await json(await b.get('business-settings'), 200)).record.exists, false);
  await json(await a.write('business-settings', [{ op: 'update', expectedRevision: '1', data: { settings: { unapproved: 1 } } }]), 422);
  await json(await a.write('business-settings', [{ op: 'update', expectedRevision: '1', data: { settings: { invoiceMetaPreviewMode: 'invalid' } } }]), 422);
  await json(await a.write('business-settings', [{ op: 'update', expectedRevision: '2', data: { settings: {} } }]), 409);
  const next = (await json(await a.write('business-settings', [{ op: 'update', expectedRevision: '1', data: { settings: { invoiceMetaPreviewMode: 'confirmed' } } }]), 200)).records[0];
  assert.equal(next.revision, '2');
  assert.deepEqual(next.settings, { invoiceMetaPreviewMode: 'confirmed' });
  assert.deepEqual((await json(await a.get('business-settings'), 200)).record.settings, next.settings);
  assert.equal((await json(await b.get('business-settings'), 200)).record.exists, false);
  const reset = (await json(await a.write('business-settings', [{ op: 'delete', expectedRevision: '2' }]), 200)).records[0];
  assert.equal(reset.revision, '3');
  assert.deepEqual(reset.settings, {});
});

test('入力形式・容量・管理ID・未許可項目を検証する', async () => {
  await json(await a.write('customers', [create('customer_invalid', { name: 'bad' })]), 422);
  await json(await a.write('customers', [create(id('customer'), { name: ' ' })]), 422);
  await json(await a.write('customers', [create(id('customer'), { name: 'あ'.repeat(256) })]), 422);
  await json(await a.write('customers', [create(id('customer'), { name: 'valid', address: 'x'.repeat(256 * 1024) })]), 413);
  await json(await a.request({ mode: 'masters', resource: 'customers' }, '{invalid', 'application/json'), 422);
  await json(await a.request({ mode: 'masters', resource: 'customers' }, '{}', 'text/plain'), 415);
  await json(await a.get('customers', { cursor: 'invalid' }), 400);
  await json(await a.get('issuers', { cursor: '9999999999:issuer_' + '0'.repeat(32) }), 400);
});

test('マスター変更・口座削除・発行者削除・取引先削除後も既存請求書と画像参照を保全する', async () => {
  const next = (await json(await a.write('issuers', [update(issuerId, '2', { name: '更新発行者', logo: null, bankAccounts: [{ id: bank2 }] })]), 200)).records[0];
  assert.equal(next.revision, '3'); assert.deepEqual(next.bankAccounts.map(x => x.id), [bank2]);
  assert.equal((await json(await a.write('issuers', [remove(issuerId, '3')]), 200)).deleted[0], issuerId);
  assert.equal((await json(await a.write('customers', [remove(customerId, '2')]), 200)).deleted[0], customerId);
  await json(await a.get('issuers', { id: issuerId }), 404);
  await json(await a.get('customers', { id: customerId }), 404);
  assert.deepEqual((await json(await a.invoices({ id: invoiceId }), 200)).appState, invoiceSnapshot);
  await json(await b.invoices({ id: invoiceId }), 404);
  for (const reference of [logo, seal]) {
    const version = (await json(await a.image('version', { id: reference.versionId }), 200)).version;
    assert.equal(version.id, reference.versionId);
    const bytes = await a.image('content', { id: version.processed.id });
    assert.equal(bytes.status, 200); assert.ok((await bytes.arrayBuffer()).byteLength > 0);
    await json(await b.image('version', { id: reference.versionId }), 404);
  }
  assert.equal((await json(await a.invoices({}, invoiceSnapshot), 201)).id !== invoiceId, true);
});

test('一覧のカーソルは同一アカウントで重複・欠落なくページングする', async () => {
  const data = Array.from({ length: 102 }, (_, i) => create(id('customer'), { name: `合成ページ${i}` }));
  await json(await a.write('customers', data), 200);
  const page1 = await json(await a.get('customers'), 200);
  assert.equal(page1.records.length, 100); assert.ok(page1.nextCursor);
  const page2 = await json(await a.get('customers', { cursor: page1.nextCursor }), 200);
  assert.equal(page2.records.length, 2); assert.equal(page2.nextCursor, null);
  assert.deepEqual([...page1.records, ...page2.records].map(x => x.id).sort(), data.map(x => x.id).sort());
  assert.deepEqual((await json(await b.get('customers'), 200)).records, []);
});
