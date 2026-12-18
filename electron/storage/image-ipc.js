'use strict';

const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const { join } = require('node:path');
const { createImageStore, mapImages } = require('./image-storage');
const { sqliteStorageError } = require('./sqlite-schema');

// Provisional decode budget: 32 million RGBA pixels require about 128 MB
// before decoder/canvas overhead. Permit ordinary 10 MB photos with headroom.
const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 32_000_000;
const AREA_ID = /^area_[0-9a-f]{32}$/;
const PNG = 'image/png';

function invalidImage(message = '画像形式、容量または寸法が不正です。') {
  return sqliteStorageError('INVALID_IMAGE', message);
}

function imageDimensions(bytes) {
  if (bytes.length >= 24 && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
      bytes.readUInt32BE(8) === 13 && bytes.toString('ascii', 12, 16) === 'IHDR') {
    return { mime: PNG, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length >= 10 && /^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6))) {
    return { mime: 'image/gif', width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  }
  if (bytes.length >= 26 && bytes.toString('ascii', 0, 2) === 'BM') {
    return { mime: 'image/bmp', width: bytes.readInt32LE(18), height: Math.abs(bytes.readInt32LE(22)) };
  }
  if (bytes.length >= 25 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    const format = bytes.toString('ascii', 12, 16);
    if (format === 'VP8X' && bytes.length >= 30) return { mime: 'image/webp', width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
    if (format === 'VP8L' && bytes[20] === 0x2f) {
      const sizes = bytes.readUInt32LE(21);
      return { mime: 'image/webp', width: 1 + (sizes & 0x3fff), height: 1 + ((sizes >>> 14) & 0x3fff) };
    }
    if (format === 'VP8 ' && bytes.length >= 30 && bytes.subarray(23, 26).toString('hex') === '9d012a') {
      return { mime: 'image/webp', width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    }
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 3 < bytes.length && bytes[offset++] === 0xff) {
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) break;
      const size = bytes.readUInt16BE(offset);
      if (size < 2 || offset + size > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && size >= 8) {
        return { mime: 'image/jpeg', width: bytes.readUInt16BE(offset + 5), height: bytes.readUInt16BE(offset + 3) };
      }
      offset += size;
    }
  }
  throw invalidImage('対応する画像形式（PNG、JPEG、WebP、GIF、BMP）を選んでください。');
}

// nativeImage decodes PNG/JPEG. Use Chromium's sandboxed image decoder for the
// other supported raster formats, loading bytes from a private temporary file.
function createElectronImageDecoder(nativeImage, BrowserWindow, tempDirectory) {
  return async (bytes, mime) => {
    if (mime === PNG || mime === 'image/jpeg') {
      const image = nativeImage.createFromBuffer(bytes);
      return image.isEmpty() ? null : image.getSize();
    }
    const directory = fs.mkdtempSync(join(tempDirectory, 'invoice-image-decode-'));
    const imageFile = join(directory, 'image.' + mime.split('/')[1]);
    const page = join(directory, 'index.html');
    let window;
    let timer;
    try {
      fs.writeFileSync(imageFile, bytes, { flag: 'wx' });
      fs.writeFileSync(page, '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src file:"><img src="image.' + mime.split('/')[1] + '">', { flag: 'wx' });
      window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'invoice-image-decoder' } });
      const result = (async () => {
        await window.loadFile(page);
        return window.webContents.executeJavaScript('(async()=>{const image=document.images[0];await image.decode();return {width:image.naturalWidth,height:image.naturalHeight};})()');
      })();
      return await Promise.race([result, new Promise((_, reject) => {
        timer = setTimeout(() => reject(invalidImage('画像の検査が時間内に完了しませんでした。')), 15000);
      })]);
    } finally {
      clearTimeout(timer);
      if (window && !window.isDestroyed()) window.destroy();
      for (const file of [imageFile, page]) {
        try { fs.unlinkSync(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
      fs.rmdirSync(directory);
    }
  };
}

async function validateBinaryImage(value, decodeImage, role) {
  if (!value || !(value.bytes instanceof Uint8Array) || !value.bytes.length ||
      value.bytes.length > MAX_IMAGE_BYTES || typeof value.mime !== 'string') throw invalidImage();
  const bytes = Buffer.from(value.bytes);
  const { mime, width, height } = imageDimensions(bytes);
  if (mime !== value.mime || width < 1 || height < 1 || width * height > MAX_IMAGE_PIXELS) throw invalidImage();
  if (role && (mime !== PNG || width > (role === 'logo' ? 750 : 709) || height > (role === 'logo' ? 350 : 709))) {
    throw invalidImage('加工済み画像の形式または寸法が不正です。');
  }
  const decoded = await decodeImage?.(bytes, mime);
  if (!decoded || !Number.isSafeInteger(decoded.width) || !Number.isSafeInteger(decoded.height) ||
      decoded.width < 1 || decoded.height < 1 || decoded.width * decoded.height > MAX_IMAGE_PIXELS ||
      (decoded.width !== width || decoded.height !== height) &&
      (mime !== 'image/jpeg' || decoded.width !== height || decoded.height !== width)) {
    throw invalidImage('画像を読み込めませんでした。');
  }
  return 'data:' + mime + ';base64,' + bytes.toString('base64');
}

function activeArea(data) {
  return data?.areas.find(area => area.id === data.userEnvironmentSettings.lastManagementAreaId)?.id ?? data?.areas[0]?.id;
}

function createImageSession(decodeImage) {
  const entries = new Map();
  const fileReferences = new Map();
  const inactiveReferences = new Map();
  let selectedArea;
  let staged;
  let hasStoredSnapshot = false;

  function issue(image, areaId, role) {
    const key = image.dataUrl && typeof image.dataUrl === 'object' &&
      (!image.sourceDataUrl || typeof image.sourceDataUrl === 'object')
      ? JSON.stringify([areaId, role, image]) : null;
    let imageRef = key && fileReferences.get(key);
    if (!imageRef) {
      imageRef = randomUUID();
      entries.set(imageRef, { image, areaId, role });
      if (key) fileReferences.set(key, imageRef);
    }
    return { imageRef, name: image.name ?? '', hasOriginal: Boolean(image.sourceDataUrl) };
  }

  function load(data) {
    selectedArea ??= activeArea(data);
    hasStoredSnapshot = Boolean(data);
    staged = undefined;
    inactiveReferences.clear();
    if (!data) return data;
    return mapImages(data, (image, areaId, field, recordId) => {
      const key = recordId + '/' + field;
      const reference = issue(image, areaId, field === 'logo' || field === 'issuerLogo' ? 'logo' : 'seal');
      if (areaId !== selectedArea) inactiveReferences.set(key, reference.imageRef);
      return reference;
    });
  }

  function requireArea(areaId) {
    if (typeof areaId !== 'string' || !AREA_ID.test(areaId) || selectedArea && areaId !== selectedArea) {
      throw invalidImage('画像の所属先が一致しません。');
    }
  }

  function resolve(imageRef, areaId, role) {
    const entry = entries.get(imageRef);
    if (!entry || entry.areaId !== areaId || role && entry.role !== role) throw invalidImage('画像の参照先が不正です。');
    return entry.image;
  }

  async function stage(areaId, original, isCurrent) {
    requireArea(areaId);
    const sourceDataUrl = await validateBinaryImage(original, decodeImage);
    if (!isCurrent()) throw invalidImage('画像の登録画面が変わりました。');
    const sourceRef = randomUUID();
    staged = { sourceRef, sourceDataUrl, areaId };
    selectedArea ??= areaId;
    return { sourceRef };
  }

  async function register(directory, areaId, role, original, cropped, name, isCurrent) {
    requireArea(areaId);
    if (!['logo', 'seal'].includes(role) || typeof name !== 'string' || name.length > 1024) throw invalidImage();
    let sourceDataUrl;
    if (typeof original === 'string') {
      if (staged?.sourceRef === original && staged.areaId === areaId) sourceDataUrl = staged.sourceDataUrl;
      else {
        const stored = resolve(original, areaId, role).sourceDataUrl;
        const { bytes, header, unpadded } = readBinary(directory, stored);
        const base64 = Buffer.from(bytes).toString('base64');
        sourceDataUrl = header + (unpadded ? base64.replace(/=+$/, '') : base64);
      }
    } else sourceDataUrl = await validateBinaryImage(original, decodeImage);
    if (!sourceDataUrl) throw invalidImage('原画像がありません。');
    const dataUrl = await validateBinaryImage(cropped, decodeImage, role);
    if (!isCurrent()) throw invalidImage('画像の登録画面が変わりました。');
    const image = { dataUrl, sourceDataUrl, name };
    const prepared = createImageStore(directory).prepare({ issuers: [{ [role]: image }], invoices: [] });
    prepared.publish();
    if (staged?.sourceRef === original) staged = undefined;
    selectedArea ??= areaId;
    return issue(prepared.snapshot.issuers[0][role], areaId, role);
  }

  function readBinary(directory, value) {
    if (value && typeof value === 'object') {
      const { bytes } = createImageStore(directory).readReference(value);
      return { bytes: new Uint8Array(bytes), header: value.header, unpadded: value.unpadded };
    }
    if (!value) throw invalidImage('原画像がありません。');
    const comma = value.indexOf(',');
    const header = value.slice(0, comma + 1);
    const encoded = value.slice(comma + 1);
    const bytes = Buffer.from(encoded, 'base64');
    return { bytes: new Uint8Array(bytes), header, unpadded: !encoded.endsWith('=') };
  }

  function get(directory, areaId, imageRef, kind) {
    requireArea(areaId);
    if (!['original', 'cropped'].includes(kind)) throw invalidImage();
    const image = resolve(imageRef, areaId);
    return readBinary(directory, kind === 'original' ? image.sourceDataUrl : image.dataUrl);
  }

  function restore(directory, data) {
    if (!data || !Array.isArray(data.issuers) || !Array.isArray(data.invoices)) throw invalidImage();
    if (!hasStoredSnapshot && selectedArea && activeArea(data) !== selectedArea) throw invalidImage('保存先の所属が一致しません。');
    const remaining = new Map(inactiveReferences);
    const restored = mapImages(data, (image, areaId, field, recordId) => {
      if (Object.keys(image).length !== 1 || typeof image.imageRef !== 'string') throw invalidImage('画像は登録済みの参照で指定してください。');
      if (areaId !== selectedArea) {
        const key = recordId + '/' + field;
        if (remaining.get(key) !== image.imageRef) throw invalidImage('使用中の領域以外の画像は変更できません。');
        remaining.delete(key);
      }
      return resolve(image.imageRef, areaId, field === 'logo' || field === 'issuerLogo' ? 'logo' : 'seal');
    });
    if (remaining.size) throw invalidImage('使用中の領域以外の画像は変更できません。');
    return createImageStore(directory).hydrate(restored);
  }

  function saved(data) {
    selectedArea ??= activeArea(data);
    hasStoredSnapshot = true;
  }

  function reset() {
    entries.clear();
    fileReferences.clear();
    inactiveReferences.clear();
    selectedArea = undefined;
    staged = undefined;
    hasStoredSnapshot = false;
  }

  return { load, stage, register, get, restore, saved, reset };
}

module.exports = { createImageSession, createElectronImageDecoder, imageDimensions };
