'use strict';

const { createPrivateKey, createPublicKey, sign, verify } = require('node:crypto');
const { closeSync, openSync, readFileSync, unlinkSync, writeFileSync } = require('node:fs');
const { parseArgs } = require('node:util');

const usage = '使い方: node scripts/issue-license.cjs --private-key "<秘密鍵PEM>" --public-key "<公開鍵PEM>" --license-id "<ライセンスID>" --output "<出力JSON>"';

function readOptions(args) {
  const options = Object.fromEntries(['private-key', 'public-key', 'license-id', 'output']
    .map(name => [name, { type: 'string', multiple: true }]));
  let values;
  try {
    ({ values } = parseArgs({ args, options, strict: true, allowPositionals: false }));
  } catch {
    throw new Error(usage);
  }
  if (Object.keys(options).some(name => values[name]?.length !== 1 || !values[name][0].trim())) {
    throw new Error(usage);
  }
  return Object.fromEntries(Object.entries(values).map(([name, [value]]) => [name, value]));
}

function writeNewFile(file, content) {
  let fd;
  try {
    fd = openSync(file, 'wx', 0o600);
    try {
      writeFileSync(fd, content, 'utf8');
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    if (fd === undefined && error.code === 'EEXIST') {
      throw new Error('出力先にファイルが存在します。別の出力先を指定してください。');
    }
    if (fd !== undefined) {
      try { unlinkSync(file); } catch { /* Keep the original write failure. */ }
    }
    throw new Error('ライセンスファイルを書き出せませんでした。');
  }
}

function main(args) {
  const { 'private-key': privateKeyFile, 'public-key': publicKeyFile, 'license-id': licenseId, output } = readOptions(args);
  if (licenseId.length > 128) throw new Error('ライセンスIDは128文字以内で指定してください。');

  let privateKey;
  let publicKey;
  try {
    privateKey = createPrivateKey(readFileSync(privateKeyFile));
    const publicPem = readFileSync(publicKeyFile, 'utf8').trim();
    if (!publicPem.startsWith('-----BEGIN PUBLIC KEY-----')) throw new Error();
    publicKey = createPublicKey(publicPem);
  } catch {
    throw new Error('秘密鍵または公開鍵のPEMファイルを読み込めませんでした。');
  }
  if (privateKey.asymmetricKeyType !== 'ed25519' || publicKey.asymmetricKeyType !== 'ed25519') {
    throw new Error('Ed25519の秘密鍵と公開鍵を指定してください。');
  }

  const payload = Buffer.from(JSON.stringify({ formatVersion: 1, productId: 'com.nerutakachan.invoice', licenseId }), 'utf8');
  const signature = sign(null, payload, privateKey);
  if (!verify(null, payload, publicKey, signature)) {
    throw new Error('秘密鍵と公開鍵が一致しません。');
  }
  writeNewFile(output, JSON.stringify({
    payload: payload.toString('base64url'),
    signature: signature.toString('base64url')
  }));
}

try {
  main(process.argv.slice(2));
  console.log('ライセンスファイルを発行しました。');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
