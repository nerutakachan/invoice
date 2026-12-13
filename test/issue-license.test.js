'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { generateKeyPairSync } = require('node:crypto');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { createLicenseStore } = require('../electron/license/license-store');

const script = join(__dirname, '..', 'scripts', 'issue-license.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), 'invoice-issuer-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const privateKeyFile = join(root, 'private.pem');
  const publicKeyFile = join(root, 'public.pem');
  const publicPem = publicKey.export({ format: 'pem', type: 'spki' });
  fs.writeFileSync(privateKeyFile, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });
  fs.writeFileSync(publicKeyFile, publicPem);
  const output = join(root, 'product-key.txt');
  return {
    root, publicPem, output,
    issue(licenseId, keyFile = publicKeyFile) {
      const result = spawnSync(process.execPath, [script, '--private-key', privateKeyFile,
        '--public-key', keyFile, '--license-id', licenseId, '--output', output], { encoding: 'utf8' });
      assert.ifError(result.error);
      return result;
    }
  };
}

test('対応する鍵で発行したライセンスを既存の検証が受理し、既存の出力は上書きしない', t => {
  const env = fixture(t);
  const result = env.issue('販売テスト-001');
  assert.equal(result.status, 0, result.stderr);
  const issued = fs.readFileSync(env.output);
  assert.match(issued.toString('utf8'), /^INV1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\n$/);
  const [, payload] = issued.toString('utf8').split('.');
  assert.deepEqual(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')), {
    formatVersion: 1, productId: 'com.nerutakachan.invoice', licenseId: '販売テスト-001'
  });
  const store = createLicenseStore(join(env.root, 'profile'), env.publicPem);
  assert.equal(store.activateProductKey(issued.toString('utf8')), 'ok');
  assert.equal(store.isPurchased(), true);

  const duplicate = env.issue('販売テスト-002');
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.stderr, /出力先にファイルが存在します/);
  assert.deepEqual(fs.readFileSync(env.output), issued);
});

test('対応しないEd25519公開鍵で発行を拒否し、出力ファイルを作らない', t => {
  const env = fixture(t);
  const { publicKey } = generateKeyPairSync('ed25519');
  const anotherKey = join(env.root, 'another-public.pem');
  fs.writeFileSync(anotherKey, publicKey.export({ format: 'pem', type: 'spki' }));

  const result = env.issue('販売テスト-003', anotherKey);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /秘密鍵と公開鍵が一致しません/);
  assert.equal(fs.existsSync(env.output), false);
});
