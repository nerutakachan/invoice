'use strict';

const fs = require('node:fs');
const { createHash, randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { sqliteStorageError } = require('./sqlite-schema');

const IMAGE_HEADER = /^data:image\/[a-z0-9.+-]+(?:;[^,;]+)*;base64,$/i;
const IMAGE_PATH = /^images\/(originals|cropped)\/([0-9a-f]{64})\.(png|jpg|gif|webp|bmp|ico|img)$/;

function isStorageImagePath(path) {
  return typeof path === 'string' && IMAGE_PATH.exec(path)?.[0] === path;
}

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function imageExtension(bytes) {
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'png';
  if (bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'jpg';
  if (/^GIF8[79]a$/.test(bytes.subarray(0, 6).toString('ascii'))) return 'gif';
  if (bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  if (bytes.subarray(0, 2).toString('ascii') === 'BM') return 'bmp';
  if (bytes.subarray(0, 4).toString('hex') === '00000100') return 'ico';
  return 'img';
}

function mapImages(data, transform) {
  function mapFields(record, fields, areaId, recordId) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return record;
    const result = { ...record };
    for (const field of fields) {
      const image = record[field];
      if (image && typeof image === 'object' && !Array.isArray(image)) result[field] = transform(image, areaId, field, recordId);
    }
    return result;
  }
  return {
    ...data,
    issuers: data.issuers.map(issuer => mapFields(issuer, ['logo', 'seal'], issuer.areaId, issuer.id)),
    invoices: data.invoices.map(invoice => {
      const state = invoice.appState;
      if (!state || !Object.hasOwn(state, 'meta')) return invoice;
      return { ...invoice, appState: { ...state, meta: mapFields(state.meta, ['issuerLogo', 'issuerSeal'], invoice.areaId, invoice.id) } };
    })
  };
}

function createImageStore(directory) {
  function imageFile(relativePath, createDirectories = false) {
    const parts = relativePath.split('/');
    let parent = directory;
    for (const segment of parts.slice(0, -1)) {
      parent = join(parent, segment);
      if (createDirectories) {
        try { fs.mkdirSync(parent); } catch (error) { if (error.code !== 'EEXIST') throw error; }
      }
      const entry = fs.lstatSync(parent, { throwIfNoEntry: false });
      if (!entry) return null;
      if (!entry.isDirectory()) throw new Error('The image directory is not a regular directory.');
    }
    return join(parent, parts.at(-1));
  }

  function readBytes(relativePath, length) {
    const match = IMAGE_PATH.exec(relativePath);
    if (!match || match[0] !== relativePath) throw new Error('Invalid relative image path.');
    const filename = imageFile(relativePath);
    const entry = filename && fs.lstatSync(filename, { throwIfNoEntry: false });
    if (!entry?.isFile() || entry.size !== length) throw new Error('Missing image or incorrect file size.');
    const bytes = fs.readFileSync(filename);
    if (bytes.length !== length || digest(bytes) !== match[2] || imageExtension(bytes) !== match[3]) {
      throw new Error('Image checksum or file type mismatch.');
    }
    return bytes;
  }

  function readReference(value, cache = new Map(), onImage) {
    const { path, header, byteLength, unpadded } = value;
    if (typeof path !== 'string' || typeof header !== 'string' || !header.endsWith(',') || !IMAGE_HEADER.test(header) ||
        !Number.isSafeInteger(byteLength) || byteLength <= 0 || typeof unpadded !== 'boolean') {
      throw new Error('Invalid image metadata.');
    }
    if (!cache.has(path)) {
      const bytes = readBytes(path, byteLength);
      if (onImage) onImage(path, bytes);
      cache.set(path, { bytes });
    }
    const entry = cache.get(path);
    if (entry.bytes.length !== byteLength) throw new Error('Inconsistent image file size.');
    return entry;
  }

  function hydrate(data, onImage) {
    const cache = new Map();
    function read(value) {
      if (!value || typeof value !== 'object') return value; // Legacy inline DataURL.
      const { header, unpadded } = value;
      const entry = readReference(value, cache, onImage);
      entry.base64 ??= entry.bytes.toString('base64');
      return header + (unpadded ? entry.base64.replace(/=+$/, '') : entry.base64);
    }
    try {
      return mapImages(data, image => {
        const result = { ...image };
        if (Object.hasOwn(image, 'dataUrl')) result.dataUrl = read(image.dataUrl);
        if (Object.hasOwn(image, 'sourceDataUrl')) result.sourceDataUrl = read(image.sourceDataUrl);
        return result;
      });
    } catch (cause) {
      throw sqliteStorageError('SQLITE_IMAGE_READ_FAILED', '保存済み画像ファイルが見つからないか、内容が破損しています。', { cause });
    }
  }

  function prepare(data) {
    const assets = new Map();
    function store(dataUrl, role) {
      const comma = dataUrl.indexOf(',');
      const header = dataUrl.slice(0, comma + 1);
      const base64 = dataUrl.slice(comma + 1);
      const bytes = Buffer.from(base64, 'base64');
      const canonical = bytes.toString('base64');
      const unpadded = canonical !== base64;
      if (!IMAGE_HEADER.test(header) || !bytes.length || (unpadded && canonical.replace(/=+$/, '') !== base64)) {
        throw sqliteStorageError('SQLITE_INVALID_IMAGE_DATA', '画像を保存できません。元の画像ファイルを選び直してください。');
      }
      const hash = digest(bytes);
      if (!assets.has(hash)) {
        const name = `${hash}.${imageExtension(bytes)}`;
        let path = `images/${role}/${name}`;
        for (const folder of ['originals', 'cropped']) {
          const candidate = `images/${folder}/${name}`;
          const filename = imageFile(candidate);
          if (filename && fs.lstatSync(filename, { throwIfNoEntry: false })) {
            readBytes(candidate, bytes.length);
            path = candidate;
            break;
          }
        }
        assets.set(hash, { path, bytes });
      }
      return { path: assets.get(hash).path, header, byteLength: bytes.length, unpadded };
    }

    try {
      // Prefer the originals directory when the source and the crop have identical bytes.
      const withOriginals = mapImages(data, image => image.sourceDataUrl ?
        { ...image, sourceDataUrl: store(image.sourceDataUrl, 'originals') } : image);
      const snapshot = mapImages(withOriginals, image => ({ ...image, dataUrl: store(image.dataUrl, 'cropped') }));
      return { snapshot, publish: () => publish(assets.values()) };
    } catch (cause) {
      if (cause.code === 'SQLITE_INVALID_IMAGE_DATA') throw cause;
      throw sqliteStorageError('SQLITE_IMAGE_WRITE_FAILED', '画像の保存先を確認できませんでした。', { cause });
    }
  }

  function publish(assets) {
    try {
      for (const { path, bytes } of assets) {
        const filename = imageFile(path, true);
        if (fs.lstatSync(filename, { throwIfNoEntry: false })) {
          readBytes(path, bytes.length);
          continue;
        }
        const temporary = `${filename}.${randomUUID()}.tmp`;
        const fd = fs.openSync(temporary, 'wx', 0o600);
        try {
          try {
            fs.writeFileSync(fd, bytes);
            fs.fsyncSync(fd);
          } finally {
            fs.closeSync(fd);
          }
          // Publish atomically without replacing a file another writer may already use.
          try { fs.linkSync(temporary, filename); } catch (error) { if (error.code !== 'EEXIST') throw error; }
          readBytes(path, bytes.length);
        } finally {
          fs.unlinkSync(temporary);
        }
      }
    } catch (cause) {
      throw sqliteStorageError('SQLITE_IMAGE_WRITE_FAILED', '画像ファイルを保存できませんでした。', { cause });
    }
  }

  return { hydrate, prepare, readReference };
}

module.exports = { createImageStore, isStorageImagePath, mapImages };
