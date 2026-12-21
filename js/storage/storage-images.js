// Desktop image transport. Rendered crops stay in the editor; durable saves carry
// only main-process-issued references. Web and memory-only editing keep DataURLs.
function forEachStoredImage(data, visit) {
	for (const issuer of data.issuers) {
		for (const field of ['logo', 'seal']) {
			if (issuer[field] && typeof issuer[field] === 'object') visit(issuer, field, issuer.areaId);
		}
	}
	for (const invoice of data.invoices) {
		const meta = invoice.appState?.meta;
		for (const field of ['issuerLogo', 'issuerSeal']) {
			if (meta?.[field] && typeof meta[field] === 'object') visit(meta, field, invoice.areaId);
		}
	}
}

function binaryFromImageDataUrl(url) {
	const comma = url.indexOf(',');
	const mime = url.slice(5, comma).split(';')[0];
	const decoded = atob(url.slice(comma + 1));
	const bytes = Uint8Array.from(decoded, char => char.charCodeAt(0));
	return { mime, bytes };
}

let desktopImageStagePending = false;

function readImageFileDataUrl(file) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result));
		reader.onerror = () => reject(new Error('画像を読み込めませんでした。'));
		reader.readAsDataURL(file);
	});
}

async function stageDesktopImageFile(areaId, file) {
	if (desktopImageStagePending) throw new Error('別の画像を読み込み中です。完了してから選択してください。');
	if (file.size > 32 * 1024 * 1024) throw new Error('画像の容量が現在の取り込み上限32 MiBを超えています。');
	desktopImageStagePending = true;
	try {
		const result = await window.electronAPI.images.stage(areaId, { mime: file.type, bytes: new Uint8Array(await file.arrayBuffer()) });
		if (result.status !== 'ok') throw new Error(result.message || '画像を登録できませんでした。');
		return result.sourceRef;
	} finally {
		desktopImageStagePending = false;
	}
}

async function registerDesktopCrop(areaId, kind, original, dataUrl, name) {
	const result = await window.electronAPI.images.register(areaId, kind, original, binaryFromImageDataUrl(dataUrl), name);
	if (result.status !== 'ok') throw new Error(result.message || '画像を登録できませんでした。');
	return { imageRef: result.imageRef, hasOriginal: result.hasOriginal, name: result.name, dataUrl };
}

async function getStoredImageDataUrl(areaId, imageRef, kind) {
	const result = await window.electronAPI.images.get(areaId, imageRef, kind);
	if (result.status !== 'ok') throw new Error(result.message || '画像を読み込めませんでした。');
	const canonical = await new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result).split(',')[1]);
		reader.onerror = () => reject(new Error('画像を読み込めませんでした。'));
		reader.readAsDataURL(new Blob([result.bytes]));
	});
	return result.header + (result.unpadded ? canonical.replace(/=+$/, '') : canonical);
}

async function loadStorageImageReferences(data) {
	const activeArea = data.areas.find(area => area.id === data.userEnvironmentSettings.lastManagementAreaId) ?? data.areas[0];
	const images = [];
	forEachStoredImage(data, (record, field, areaId) => {
		if (areaId === activeArea.id && record[field].imageRef) images.push(record[field]);
	});
	const crops = new Map();
	for (const image of images) {
		if (!crops.has(image.imageRef)) crops.set(image.imageRef, await getStoredImageDataUrl(activeArea.id, image.imageRef, 'cropped'));
		image.dataUrl = crops.get(image.imageRef);
	}
	return data;
}

function storageImageReferencesForSave(data) {
	forEachStoredImage(data, (record, field) => {
		const image = record[field];
		if (!image.imageRef) throw new Error('画像の登録が必要です。');
		record[field] = { imageRef: image.imageRef };
	});
	return data;
}
