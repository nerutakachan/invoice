'use strict';

const fs = require('node:fs');
const { createPublicKey, randomUUID, verify } = require('node:crypto');
const { join } = require('node:path');
const embeddedPublicKey = require('./public-key');

const MAX_LICENSE_BYTES = 16 * 1024;
const PRODUCT_ID = 'com.nerutakachan.invoice';
const FORMAT_VERSION = 1;

function decodeBase64Url(value) {
  if (typeof value !== 'string') return null;
  const bytes = Buffer.from(value, 'base64url');
  return bytes.length && bytes.toString('base64url') === value ? bytes : null;
}

function validLicense(bytes, key) {
  try {
    const envelope = JSON.parse(bytes.toString('utf8'));
    const payload = decodeBase64Url(envelope.payload);
    const signature = decodeBase64Url(envelope.signature);
    if (!payload || signature?.length !== 64 || !verify(null, payload, key, signature)) return false;
    const { formatVersion, productId, licenseId } = JSON.parse(payload.toString('utf8'));
    return formatVersion === FORMAT_VERSION && productId === PRODUCT_ID &&
      typeof licenseId === 'string' && licenseId.trim().length > 0 && licenseId.length <= 128;
  } catch {
    return false;
  }
}

function readLicenseFile(file) {
  if (!fs.lstatSync(file).isFile()) return null;
  const fd = fs.openSync(file, 'r');
  try {
    if (!fs.fstatSync(fd).isFile()) return null;
    const bytes = Buffer.alloc(MAX_LICENSE_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = fs.readSync(fd, bytes, length, bytes.length - length, null);
      if (count === 0) return bytes.subarray(0, length);
      length += count;
    }
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

function createLicenseStore(userData, publicKey = embeddedPublicKey) {
  const key = createPublicKey(publicKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('The license public key must be Ed25519.');
  const directory = join(userData, 'license');
  const filename = join(directory, 'license.json');

  function isPurchased() {
    try {
      if (!fs.lstatSync(directory).isDirectory()) return false;
      const bytes = readLicenseFile(filename);
      return !!bytes && validLicense(bytes, key);
    } catch {
      return false;
    }
  }

  function activateProductKey(value) {
    if (typeof value !== 'string' || value.length > MAX_LICENSE_BYTES) return 'invalid';
    const parts = /^INV1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(value.trim());
    if (!parts) return 'invalid';
    const [, payload, signature] = parts;
    const bytes = Buffer.from(JSON.stringify({ payload, signature }), 'utf8');
    if (bytes.length > MAX_LICENSE_BYTES || !validLicense(bytes, key)) return 'invalid';

    const temporary = join(directory, `license-${randomUUID()}.tmp`);
    let fd;
    let created = false;
    try {
      fs.mkdirSync(directory, { recursive: true });
      if (!fs.lstatSync(directory).isDirectory()) return 'save-failed';
      fd = fs.openSync(temporary, 'wx', 0o600);
      created = true;
      try {
        fs.writeFileSync(fd, bytes);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(temporary, filename);
      return 'ok';
    } catch {
      if (created) {
        try { fs.unlinkSync(temporary); } catch { /* The previous license is still in place. */ }
      }
      return 'save-failed';
    }
  }

  return { isPurchased, activateProductKey };
}

module.exports = { createLicenseStore };
