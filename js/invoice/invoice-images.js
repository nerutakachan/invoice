// Invoice image editing shares the cropper; only the image transport varies by environment.
const invoiceImageFields = [
	{ kind: 'logo', key: 'issuerLogo', label: 'ロゴ' },
	{ kind: 'seal', key: 'issuerSeal', label: '印影' }
];
let invoiceImageOperation = null;
let displayedInvoiceMeta = null;
let displayedInvoiceSeal = null;
let displayedInvoiceSealWidth;

function invoiceImageEnvironment() {
	if (window.electronAPI && canUseSavedData()) {
		if (storagePersistenceMode === 'memory') return { kind: 'memory' };
		if (storagePersistenceMode === 'ready' && window.electronAPI.images) return { kind: 'desktop', area: activeManagementAreaId };
		return null;
	}
	const cloud = window.cloudAuthClient;
	const session = cloud?.invoiceEndpoint && cloud.getQaSession();
	return session ? { kind: 'cloud', session } : null;
}

function invoiceImageEnvironmentMatches(environment) {
	const current = invoiceImageEnvironment();
	return current?.kind === environment.kind && current.area === environment.area && current.session === environment.session;
}

function isInvoiceImageOperationPending() {
	return invoiceImageOperation !== null;
}

function invoiceImageStatus(message) {
	document.getElementById('cloud-invoice-image-status').textContent = message;
}

function invoiceImageHasOriginal(image) {
	return Boolean(image?.versionId || (image?.imageRef && image.hasOriginal) || image?.sourceDataUrl);
}

function invoiceSealPreference() {
	return window.cloudAuthClient?.invoiceEndpoint ? cloudSealWidthPreference : desktopSealWidthPreference;
}

function setInvoiceImageSealWidth(meta, width) {
	meta.issuerSealDisplayWidthMm = width;
	meta.issuerSealDisplayWidth = sealWidthPxFromMm(width);
	rememberInvoiceSealWidth(width, invoiceSealPreference());
}

function syncInvoiceImageControls() {
	const root = document.getElementById('cloud-invoice-images');
	if (!root) return;
	const environment = invoiceImageEnvironment();
	root.hidden = !environment;
	const meta = getInvoiceEditMeta();
	const busy = isInvoiceImageOperationPending() || Boolean(pendingInvoiceIssuerSelection) || storageSaveInProgress || invoiceSaveInProgress;
	const width = document.getElementById('cloud-invoice-seal-width');
	if (displayedInvoiceMeta !== meta || displayedInvoiceSeal !== meta.issuerSeal || displayedInvoiceSealWidth !== meta.issuerSealDisplayWidthMm) {
		width.value = initialSealWidthMm(meta.issuerSealDisplayWidthMm, meta.issuerSealDisplayWidth, Boolean(meta.issuerSeal?.dataUrl), invoiceSealPreference());
		displayedInvoiceMeta = meta;
		displayedInvoiceSeal = meta.issuerSeal;
		displayedInvoiceSealWidth = meta.issuerSealDisplayWidthMm;
	}
	width.disabled = !environment || busy;
	document.getElementById('cloud-invoice-seal-width-confirm').disabled = width.disabled || !meta.issuerSeal?.dataUrl;
	const note = document.getElementById('cloud-invoice-seal-width-note');
	note.hidden = !meta.issuerSeal || validSealWidthMm(meta.issuerSealDisplayWidthMm);
	note.textContent = note.hidden ? '' : '旧形式の表示幅を保持しています。mm単位で変更するには表示幅を確定してください。';
	for (const { kind, key, label } of invoiceImageFields) {
		const image = environment ? meta[key] : null;
		const input = document.getElementById(`cloud-invoice-${kind}`);
		input.accept = environment?.kind === 'cloud' ? 'image/png,image/jpeg,image/webp' : 'image/*';
		input.disabled = !environment || busy;
		document.getElementById(`invoice-${kind}-upload-label`).textContent = image ? '画像を差し替え' : '画像を登録';
		const remove = document.getElementById(`cloud-invoice-${kind}-remove`);
		const recrop = document.getElementById(`cloud-invoice-${kind}-recrop`);
		remove.hidden = !image;
		remove.disabled = input.disabled;
		recrop.hidden = !image;
		recrop.disabled = input.disabled || !invoiceImageHasOriginal(image);
		document.getElementById(`invoice-${kind}-original-note`).hidden = !image || invoiceImageHasOriginal(image);
		const preview = document.getElementById(`invoice-${kind}-preview`);
		if (image?.dataUrl) {
			const img = preview.querySelector('img') || document.createElement('img');
			img.alt = `${label}のプレビュー`;
			if (img.getAttribute('src') !== image.dataUrl) img.src = image.dataUrl;
			if (!img.isConnected) preview.replaceChildren(img);
		} else preview.textContent = image ? '画像を表示できません。' : '画像は登録されていません';
	}
}

function releaseInvoiceImageOperation(operation) {
	if (invoiceImageOperation !== operation || operation.pending) return;
	invoiceImageOperation = null;
	syncInvoiceImageControls();
}

function cancelInvoiceImageOperation() {
	const operation = invoiceImageOperation;
	if (!operation) return;
	operation.cancelled = true;
	if (activeCropContext?.onClose === operation.onClose) closeCropDialog(true);
	releaseInvoiceImageOperation(operation);
}

function canStartInvoiceImageOperation() {
	return isInvoiceMetaEditing() && Boolean(invoiceImageEnvironment()) && !isInvoiceImageOperationPending() &&
		!pendingInvoiceIssuerSelection && !activeCropContext && !desktopImageStagePending &&
		!storageSaveInProgress && !invoiceSaveInProgress && !window.cloudInvoiceBoundary?.isBusy();
}

function startInvoiceImageOperation(key) {
	if (!canStartInvoiceImageOperation()) return null;
	const meta = getInvoiceEditMeta();
	const environment = invoiceImageEnvironment();
	const previous = meta[key];
	const operation = { meta, environment, pending: true, cancelled: false };
	operation.isCurrent = () => invoiceImageOperation === operation && !operation.cancelled && isInvoiceMetaEditing() &&
		getInvoiceEditMeta() === meta && meta[key] === previous && invoiceImageEnvironmentMatches(environment);
	operation.onClose = () => releaseInvoiceImageOperation(operation);
	invoiceImageOperation = operation;
	syncInvoiceImageControls();
	return operation;
}

async function selectInvoiceImage(field, file) {
	const { kind, key, label } = field;
	const width = document.getElementById('cloud-invoice-seal-width');
	if (!canStartInvoiceImageOperation()) return;
	if (kind === 'seal' && !validSealWidthMm(width.valueAsNumber)) {
		invoiceImageStatus('印影の表示幅は5〜30mmの整数で指定してください。');
		width.focus();
		return;
	}
	const operation = startInvoiceImageOperation(key);
	const { meta, environment, isCurrent } = operation;
	const existing = meta[key];
	const client = environment.kind === 'cloud' ? createCloudImageClient(window.cloudAuthClient.imageEndpoint) : null;
	let original;
	let sourceRef;
	let cropOpened = false;
	const showError = message => { if (isCurrent()) invoiceImageStatus(message); };
	invoiceImageStatus(`${label}を読み込み中です。`);
	try {
		if (file) {
			if (client) {
				if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('PNG、JPEG、WebPの画像を選んでください。');
				if (file.size > 16 * 1024 * 1024) throw new Error('原画像は現在の画像登録上限16 MiBまでです。');
				sourceRef = await client.registerOriginal(environment.session, file);
			} else {
				if (!file.type.startsWith('image/')) throw new Error('画像ファイルを選択してください。');
				if (environment.kind === 'desktop') sourceRef = await stageDesktopImageFile(environment.area, file);
			}
			if (!isCurrent()) return;
			original = await (client ? client.dataUrl(file) : readImageFileDataUrl(file));
		} else if (client) {
			const stored = await client.original(environment.session, existing.versionId, kind);
			sourceRef = stored.id;
			original = stored.dataUrl;
		} else if (existing?.imageRef) {
			sourceRef = existing.imageRef;
			original = await getStoredImageDataUrl(environment.area, sourceRef, 'original');
		} else original = existing?.sourceDataUrl;
		if (!isCurrent()) return;
		if (!original) throw new Error('元画像がありません。');
		let confirmedWidth;
		const name = file?.name || existing?.name || label;
		operation.pending = false;
		invoiceImageStatus(`${label}の切り抜きを確定してください。`);
		openImageCropperForTarget(original, kind, name, {
			isCurrent,
			canConfirm: () => !storageSaveInProgress && !invoiceSaveInProgress,
			onError(message) { showError(message); releaseInvoiceImageOperation(operation); },
			onDiscard: operation.onClose,
			onCancel() { showError(`${label}の変更をキャンセルしました。`); },
			onClose: operation.onClose,
			renderCroppedPng(w, h, renderPng) {
				if (kind === 'seal') {
					confirmedWidth = readSealWidthMm(width);
					const error = sealHeightError(confirmedWidth, w, h);
					if (error) throw new Error(error);
				}
				return renderIssuerCroppedPng(kind, w, h, (outputWidth, outputHeight) => {
					const error = kind === 'seal' ? sealHeightError(confirmedWidth, outputWidth, outputHeight) : '';
					if (error) throw new Error(error);
					return renderPng(outputWidth, outputHeight);
				});
			},
			async onConfirm(crop) {
				operation.pending = true;
				try {
					let registered;
					if (client) registered = await client.register(environment.session, kind, sourceRef, crop.dataUrl);
					else if (environment.kind === 'desktop') registered = await registerDesktopCrop(environment.area, kind, sourceRef || binaryFromImageDataUrl(original), crop.dataUrl, name);
					else registered = { dataUrl: crop.dataUrl, sourceDataUrl: original, name };
					if (!isCurrent()) throw new Error('編集中の請求書またはログイン状態が変わりました。');
					meta[key] = registered;
					if (kind === 'seal') setInvoiceImageSealWidth(meta, confirmedWidth);
					syncInvoiceImageControls();
					invoiceImageStatus(`${label}を編集中の請求書に反映しました。`);
					refreshInvoiceIssuerSealStatus();
					noteInvoiceMetaEdit();
				} finally {
					operation.pending = false;
					if (operation.cancelled) releaseInvoiceImageOperation(operation);
				}
			}
		});
		cropOpened = true;
	} catch (error) {
		showError(error.message);
	} finally {
		if (!cropOpened) {
			operation.pending = false;
			releaseInvoiceImageOperation(operation);
		}
	}
}

async function confirmInvoiceSealWidth() {
	if (!canStartInvoiceImageOperation() || !getInvoiceEditMeta().issuerSeal?.dataUrl) return;
	const input = document.getElementById('cloud-invoice-seal-width');
	let width;
	try { width = readSealWidthMm(input); }
	catch (error) { invoiceImageStatus(error.message); input.focus(); return; }
	const operation = startInvoiceImageOperation('issuerSeal');
	try {
		const image = await inspectInvoicePreviewImage(operation.meta.issuerSeal.dataUrl, true).promise;
		if (!operation.isCurrent() || input.valueAsNumber !== width) return;
		const error = image.loaded ? sealHeightError(width, image.width, image.height) : '印影画像の寸法を確認できませんでした。';
		if (error) { invoiceImageStatus(error); return; }
		setInvoiceImageSealWidth(operation.meta, width);
		invoiceImageStatus('印影の表示幅を確定しました。');
		refreshInvoiceIssuerSealStatus();
		noteInvoiceMetaEdit();
	} finally {
		operation.pending = false;
		releaseInvoiceImageOperation(operation);
	}
}

document.addEventListener('DOMContentLoaded', () => {
	for (const field of invoiceImageFields) {
		const { kind, key, label } = field;
		const input = document.getElementById(`cloud-invoice-${kind}`);
		input.addEventListener('change', () => {
			const file = input.files[0];
			input.value = '';
			if (file) void selectInvoiceImage(field, file);
		});
		document.getElementById(`cloud-invoice-${kind}-recrop`).addEventListener('click', () => {
			if (invoiceImageHasOriginal(getInvoiceEditMeta()[key])) void selectInvoiceImage(field, null);
		});
		document.getElementById(`cloud-invoice-${kind}-remove`).addEventListener('click', () => {
			if (!canStartInvoiceImageOperation()) return;
			getInvoiceEditMeta()[key] = null;
			syncInvoiceImageControls();
			invoiceImageStatus(`${label}を編集中の請求書から外しました。`);
			refreshInvoiceIssuerSealStatus();
			noteInvoiceMetaEdit();
			input.focus();
		});
	}
	document.getElementById('cloud-invoice-seal-width-confirm').addEventListener('click', confirmInvoiceSealWidth);
	document.addEventListener('invoice-meta-edit-opened', () => { invoiceImageStatus(''); syncInvoiceImageControls(); });
	document.addEventListener('qa-cloud-session', () => { cancelInvoiceImageOperation(); syncInvoiceImageControls(); });
	syncInvoiceImageControls();
});
