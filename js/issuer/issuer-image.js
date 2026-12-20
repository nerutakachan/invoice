let activeCropContext = null;
let issuerImageSelection = 0;
const cloudIssuerImageCache = new Map();
const cloudIssuerImageClient = window.cloudAuthClient?.imageEndpoint ? createCloudImageClient(window.cloudAuthClient.imageEndpoint) : null;

function clearCloudIssuerImageCache() {
	issuerImageSelection++;
	cloudIssuerImageCache.clear();
}

function cacheCloudIssuerImage(key, promise) {
	cloudIssuerImageCache.set(key, promise);
	while (cloudIssuerImageCache.size > 12) cloudIssuerImageCache.delete(cloudIssuerImageCache.keys().next().value);
}

function loadCloudIssuerImage(session, kind, versionId) {
	window.cloudAuthClient.assertQaSession(session);
	const key = `${kind}:${versionId}`;
	let pending = cloudIssuerImageCache.get(key);
	if (!pending) {
		pending = cloudIssuerImageClient.restore(session, versionId, kind).then(image => image.dataUrl).catch(error => {
			if (cloudIssuerImageCache.get(key) === pending) cloudIssuerImageCache.delete(key);
			throw error;
		});
		cacheCloudIssuerImage(key, pending);
	}
	return pending;
}

function refreshCloudIssuerPreviews(issuer) {
	const session = window.cloudAuthClient.getQaSession();
	for (const kind of issuerImageFields) {
		const reference = issuer[kind];
		const preview = document.querySelector(`[data-image-preview="${kind}"]`);
		const retry = document.querySelector(`[data-image-preview-retry="${kind}"]`);
		if (!reference?.versionId || !preview || !retry) continue;
		const isCurrent = () => preview.isConnected && issuer === getSelectedIssuer() && issuer[kind] === reference &&
			session === window.cloudAuthClient.getQaSession() && !document.getElementById('settings-modal-backdrop').hidden;
		retry.hidden = true;
		preview.textContent = '画像を読み込み中です。';
		void loadCloudIssuerImage(session, kind, reference.versionId).then(async dataUrl => {
			if (!isCurrent()) return;
			const image = document.createElement('img');
			image.alt = kind === 'logo' ? 'ロゴのプレビュー' : '印影のプレビュー';
			image.src = dataUrl;
			preview.replaceChildren(image);
			if (kind === 'seal') {
				const info = await inspectInvoicePreviewImage(dataUrl, true).promise;
				if (!isCurrent()) return;
				if (validSealWidthMm(issuer.sealDisplayWidthMm)) {
					const error = info.loaded ? sealHeightError(issuer.sealDisplayWidthMm, info.width, info.height) : '印影画像の寸法を確認できませんでした。';
					if (error) showIssuerSealWidthStatus(error);
				}
				showCroppedSealNotice({ dataUrl });
			}
		}).catch(error => {
			if (!isCurrent()) return;
			preview.textContent = `画像を取得できませんでした。${error.message}`;
			retry.hidden = false;
		});
	}
}

function renderImageControl(issuer, property, label) {
	const image = issuer[property];
	const cloudMode = isCloudIssuerEnvironment();
	return `<div class="company-image-card"><div class="company-image-heading"><strong>${label}</strong>${image ? `<button type="button" class="btn btn-ghost btn-sm" data-image-remove="${property}">画像を削除</button>` : ``}</div>
		<div class="company-image-preview" ${cloudMode ? `data-image-preview="${property}"` : ``}>${image ? (cloudMode ? `<span>画像を読み込み中です。</span>` : `<img src="${image.dataUrl}" alt="${label}のプレビュー">`) : `<span>画像は登録されていません</span>`}</div>
		${cloudMode && image ? `<button type="button" class="btn btn-ghost btn-sm" data-image-preview-retry="${property}" hidden>画像を再取得</button>` : ``}
		${property === `seal` && image ? `<small data-crop-seal-notice role="status"></small>` : ``}
		<label class="btn btn-secondary btn-sm image-upload-button">${image ? `画像を差し替え` : `画像を登録`}<input type="file" accept="${cloudMode ? `image/png,image/jpeg,image/webp` : `image/*`}" data-image-upload="${property}"></label>
		${image ? `<button type="button" class="btn btn-ghost btn-sm" data-image-recrop="${property}">切り抜き直す</button>` : ``}</div>`;
}

async function handleCompanyChange(event) {
	if (!canUseIssuerSettings() || storageSaveInProgress || cloudIssuerSaving || activeCropContext?.confirming) return;
	const target = event.target;
	const property = target.dataset.imageUpload;
	const issuer = getSelectedIssuer();
	if (!issuer || !issuerImageFields.has(property) || !target.files || !target.files[0]) return;
	const file = target.files[0];
	if (property === `seal`) {
		try { readIssuerSealWidth(); }
		catch (error) {
			showIssuerSealWidthStatus(error.message);
			document.querySelector(`[data-seal-width]`)?.focus();
			target.value = ``;
			return;
		}
	}
	if (isCloudIssuerEnvironment()) {
		target.value = '';
		if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { window.alert('PNG、JPEG、WebPの画像を選んでください。'); return; }
		if (file.size > 16 * 1024 * 1024) { window.alert('原画像は現在の画像登録上限16 MiBまでです。'); return; }
		await selectCloudIssuerImage(issuer, property, file);
		return;
	}
	if (!file.type.startsWith(`image/`)) {
		target.value = ``;
		window.alert(`画像ファイルを選択してください。`);
		return;
	}
	const selection = ++issuerImageSelection;
	const isCurrent = () => selection === issuerImageSelection && issuer === getSelectedIssuer() &&
		target.isConnected !== false && document.getElementById(`settings-modal-backdrop`)?.hidden !== true;
	let sourceRef;
	if (storagePersistenceMode === `ready` && window.electronAPI?.images) {
		try {
			if (file.size > 32 * 1024 * 1024) throw new Error(`画像の容量が現在の取り込み上限32 MiBを超えています。`);
			const result = await window.electronAPI.images.stage(issuer.areaId, { mime: file.type, bytes: new Uint8Array(await file.arrayBuffer()) });
			if (result.status !== `ok`) throw new Error(result.message || `画像を登録できませんでした。`);
			sourceRef = result.sourceRef;
		} catch (error) {
			if (isCurrent()) {
				target.value = ``;
				window.alert(error.message);
			}
			return;
		}
	}
	if (!isCurrent()) return;
	const reader = new FileReader();
	reader.onload = () => {
		if (isCurrent()) openImageCropper(String(reader.result), property, file.name, issuer, sourceRef);
	};
	reader.onerror = () => window.alert(`画像を読み込めませんでした。`);
	reader.readAsDataURL(file);
}

async function selectCloudIssuerImage(issuer, property, file) {
	if (!canUseIssuerSettings() || cloudIssuerSaving || activeCropContext?.confirming) return;
	const session = window.cloudAuthClient.getQaSession();
	const selection = ++issuerImageSelection;
	const editor = document.querySelector('.issuer-editor');
	const previous = issuer[property];
	const isCurrent = () => session === window.cloudAuthClient.getQaSession() && canUseIssuerSettings() &&
		selection === issuerImageSelection && editor?.isConnected && issuer === getSelectedIssuer() && issuer[property] === previous &&
		!document.getElementById('settings-modal-backdrop').hidden && !cloudIssuerSaving;
	try {
		if (property === 'seal') readIssuerSealWidth();
		const original = file ? { id: await cloudIssuerImageClient.registerOriginal(session, file), dataUrl: await cloudIssuerImageClient.dataUrl(file) } :
			await cloudIssuerImageClient.original(session, previous.versionId, property);
		if (!isCurrent()) return;
		openImageCropper(original.dataUrl, property, file?.name || (property === 'logo' ? 'ロゴ' : '印影'), issuer, original.id, { session, isCurrent });
	} catch (error) {
		if (isCurrent()) window.alert(error.message);
	}
}

// Size the selected crop for the largest printed image at 600 dpi.
// This policy is independent of the invoice's current display size.
function renderIssuerCroppedPng(property, width, height, renderPng) {
	const maxWidth = property === `logo` ? 750 : 709;
	const maxHeight = property === `logo` ? 350 : 709;
	const scale = Math.min(1, maxWidth / width, maxHeight / height);
	return renderPng(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
}

function openImageCropper(dataUrl, property, fileName, issuer = getSelectedIssuer(), sourceRef, cloudContext = null) {
	if (!issuer || issuer !== getSelectedIssuer() || !issuerImageFields.has(property)) return;
	let confirmedSealWidth;
	openImageCropperForTarget(dataUrl, property, fileName, {
		isCurrent: cloudContext?.isCurrent ?? (() => issuer === getSelectedIssuer()),
		canConfirm: () => !storageSaveInProgress,
		renderCroppedPng(width, height, renderPng) {
			if (property !== `seal`) return renderIssuerCroppedPng(property, width, height, renderPng);
			confirmedSealWidth = readIssuerSealWidth();
			const error = sealHeightError(confirmedSealWidth, width, height);
			if (error) throw new Error(error);
			return renderIssuerCroppedPng(property, width, height, (w, h) => {
				const outputError = sealHeightError(confirmedSealWidth, w, h);
				if (outputError) throw new Error(outputError);
				return renderPng(w, h);
			});
		},
		onConfirm(crop) {
			function commit(image) {
				if (issuer !== getSelectedIssuer()) throw new Error(`編集中の発行者が変わりました。`);
				beginIssuerStorageEdit();
				issuer[property] = image;
				if (property === `seal`) setIssuerSealWidth(issuer, confirmedSealWidth);
				renderCompanySettings();
				if (property === `seal`) showCroppedSealNotice(crop);
			}
			if (cloudContext) {
				return cloudIssuerImageClient.register(cloudContext.session, property, sourceRef, crop.dataUrl).then(image => {
					if (!cloudContext.isCurrent()) throw new Error('編集中の発行者またはログイン状態が変わりました。');
					cacheCloudIssuerImage(`${property}:${image.versionId}`, Promise.resolve(image.dataUrl));
					commit({ versionId: image.versionId });
				});
			}
			if (storagePersistenceMode === `ready` && window.electronAPI?.images) {
				return window.electronAPI.images.register(issuer.areaId, property, sourceRef || binaryFromImageDataUrl(dataUrl), binaryFromImageDataUrl(crop.dataUrl), fileName)
					.then(result => {
						if (result.status !== `ok`) throw new Error(result.message || `画像を登録できませんでした。`);
						const { imageRef, hasOriginal, name } = result;
						commit({ imageRef, hasOriginal, name, dataUrl: crop.dataUrl });
					});
			}
			commit({ dataUrl: crop.dataUrl, sourceDataUrl: dataUrl, name: fileName });
		},
		onCancel() {
			const input = document.querySelector(`[data-image-upload]`);
			if (input) input.value = ``;
		}
	});
}

async function recropIssuerImage(issuer, property, image) {
	if (isCloudIssuerEnvironment()) {
		if (image.versionId) await selectCloudIssuerImage(issuer, property, null);
		return;
	}
	try {
		const source = image.imageRef ? await getStoredImageDataUrl(issuer.areaId, image.imageRef, `original`) : image.sourceDataUrl;
		if (issuer === getSelectedIssuer() && issuer[property] === image && document.getElementById(`settings-modal-backdrop`)?.hidden !== true) {
			openImageCropper(source, property, image.name, issuer, image.imageRef);
		}
	} catch (error) {
		window.alert(error.message);
	}
}

function openImageCropperForTarget(dataUrl, property, fileName, target) {
	const image = new Image();
	image.onload = () => {
		if (target.isCurrent()) createCropDialog(image, property, fileName, target);
	};
	image.onerror = () => {
		if (!target.isCurrent()) return;
		if (target.onError) target.onError(`画像を開けませんでした。`);
		else window.alert(`画像を開けませんでした。`);
	};
	image.src = dataUrl;
}

function createCropDialog(image, property, fileName, target) {
	if (activeCropContext?.confirming) return;
	closeCropDialog(false);
	const overlay = document.createElement(`div`);
	overlay.className = `crop-modal-backdrop no-print`;
	overlay.innerHTML = `
		<section class="crop-dialog" role="dialog" aria-modal="true" aria-labelledby="crop-dialog-title">
			<header class="crop-dialog-header"><div><h2 id="crop-dialog-title">${property === `logo` ? `ロゴ` : `印影`}を切り抜く</h2><p>${escapeHtml(fileName)} · 範囲をドラッグし、角を動かして調整できます。</p></div><button type="button" class="modal-close-btn" data-crop-cancel aria-label="切り抜きを閉じる">×</button></header>
			<div class="crop-dialog-content"><div class="crop-canvas-wrap"><canvas class="crop-canvas" width="900" height="540" aria-label="切り抜き範囲を調整する画像"></canvas></div>
				<div class="crop-preview-wrap"><h3>切り抜きプレビュー</h3><canvas class="crop-preview" width="360" height="240"></canvas><label>切り抜き範囲 <input type="range" min="10" max="100" value="70" data-crop-zoom></label><span>スライダーで範囲を拡大・縮小できます。</span><p data-crop-error role="alert" hidden></p></div></div>
			<footer class="crop-dialog-footer"><button type="button" class="btn btn-secondary" data-crop-cancel>キャンセル</button><div><button type="button" class="btn btn-ghost" data-crop-reset>切り抜き直す</button><button type="button" class="btn btn-primary" data-crop-confirm>切り抜きを確定</button></div></footer>
		</section>`;
	document.body.appendChild(overlay);
	const canvas = overlay.querySelector(`.crop-canvas`);
	const preview = overlay.querySelector(`.crop-preview`);
	const ctx = canvas.getContext(`2d`);
	const previewCtx = preview.getContext(`2d`);
	const fitScale = Math.min(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
	const imageRect = { x: (canvas.width - image.naturalWidth * fitScale) / 2, y: (canvas.height - image.naturalHeight * fitScale) / 2, width: image.naturalWidth * fitScale, height: image.naturalHeight * fitScale };
	let crop = { x: image.naturalWidth * 0.15, y: image.naturalHeight * 0.15, width: image.naturalWidth * 0.7, height: image.naturalHeight * 0.7 };
	let drag = null;
	activeCropContext = { overlay, onCancel: target.onCancel };

	function clampCrop() {
		crop.width = Math.max(Math.min(8, image.naturalWidth), Math.min(crop.width, image.naturalWidth));
		crop.height = Math.max(Math.min(8, image.naturalHeight), Math.min(crop.height, image.naturalHeight));
		crop.x = Math.max(0, Math.min(crop.x, image.naturalWidth - crop.width));
		crop.y = Math.max(0, Math.min(crop.y, image.naturalHeight - crop.height));
	}
	function paint() {
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.fillStyle = `#f3f4f6`;
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		ctx.drawImage(image, imageRect.x, imageRect.y, imageRect.width, imageRect.height);
		const rect = { x: imageRect.x + crop.x * fitScale, y: imageRect.y + crop.y * fitScale, width: crop.width * fitScale, height: crop.height * fitScale };
		ctx.fillStyle = `rgba(12, 18, 28, .56)`;
		ctx.fillRect(imageRect.x, imageRect.y, imageRect.width, rect.y - imageRect.y);
		ctx.fillRect(imageRect.x, rect.y + rect.height, imageRect.width, imageRect.y + imageRect.height - rect.y - rect.height);
		ctx.fillRect(imageRect.x, rect.y, rect.x - imageRect.x, rect.height);
		ctx.fillRect(rect.x + rect.width, rect.y, imageRect.x + imageRect.width - rect.x - rect.width, rect.height);
		ctx.strokeStyle = `#fff`;
		ctx.lineWidth = 2;
		ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
		for (const [hx, hy] of [[rect.x, rect.y], [rect.x + rect.width, rect.y], [rect.x, rect.y + rect.height], [rect.x + rect.width, rect.y + rect.height]]) {
			ctx.fillStyle = `#fff`;
			ctx.fillRect(hx - 7, hy - 7, 14, 14);
			ctx.strokeStyle = `#1a5fb4`;
			ctx.strokeRect(hx - 7, hy - 7, 14, 14);
		}
		previewCtx.clearRect(0, 0, preview.width, preview.height);
		previewCtx.fillStyle = `#fff`;
		previewCtx.fillRect(0, 0, preview.width, preview.height);
		const previewScale = Math.min(preview.width / crop.width, preview.height / crop.height);
		const previewWidth = crop.width * previewScale;
		const previewHeight = crop.height * previewScale;
		previewCtx.drawImage(image, crop.x, crop.y, crop.width, crop.height, (preview.width - previewWidth) / 2, (preview.height - previewHeight) / 2, previewWidth, previewHeight);
	}
	function pointerPoint(event) {
		const bounds = canvas.getBoundingClientRect();
		return { x: (event.clientX - bounds.left) * canvas.width / bounds.width, y: (event.clientY - bounds.top) * canvas.height / bounds.height };
	}
	function onPointerDown(event) {
		const p = pointerPoint(event);
		const r = { x: imageRect.x + crop.x * fitScale, y: imageRect.y + crop.y * fitScale, width: crop.width * fitScale, height: crop.height * fitScale };
		const edge = 18;
		let handle = null;
		if (Math.abs(p.x - r.x) < edge && Math.abs(p.y - r.y) < edge) handle = `nw`;
		else if (Math.abs(p.x - r.x - r.width) < edge && Math.abs(p.y - r.y) < edge) handle = `ne`;
		else if (Math.abs(p.x - r.x) < edge && Math.abs(p.y - r.y - r.height) < edge) handle = `sw`;
		else if (Math.abs(p.x - r.x - r.width) < edge && Math.abs(p.y - r.y - r.height) < edge) handle = `se`;
		else if (p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height) handle = `move`;
		else if (p.x >= imageRect.x && p.x <= imageRect.x + imageRect.width && p.y >= imageRect.y && p.y <= imageRect.y + imageRect.height) {
			crop.x = (p.x - imageRect.x) / fitScale - crop.width / 2;
			crop.y = (p.y - imageRect.y) / fitScale - crop.height / 2;
			clampCrop();
			drag = { handle: `move`, start: p, initial: { ...crop } };
			canvas.setPointerCapture(event.pointerId);
			paint();
			return;
		}
		if (!handle) return;
		drag = { handle, start: p, initial: { ...crop } };
		canvas.setPointerCapture(event.pointerId);
	}
	function onPointerMove(event) {
		if (!drag) return;
		const p = pointerPoint(event);
		const dx = (p.x - drag.start.x) / fitScale;
		const dy = (p.y - drag.start.y) / fitScale;
		const start = drag.initial;
		if (drag.handle === `move`) {
			crop.x = start.x + dx;
			crop.y = start.y + dy;
		} else {
			const right = start.x + start.width;
			const bottom = start.y + start.height;
			if (drag.handle.includes(`w`)) { crop.x = Math.min(start.x + dx, right - 8); crop.width = right - crop.x; }
			if (drag.handle.includes(`e`)) crop.width = Math.max(8, start.width + dx);
			if (drag.handle.includes(`n`)) { crop.y = Math.min(start.y + dy, bottom - 8); crop.height = bottom - crop.y; }
			if (drag.handle.includes(`s`)) crop.height = Math.max(8, start.height + dy);
		}
		clampCrop();
		paint();
	}
	canvas.addEventListener(`pointerdown`, onPointerDown);
	canvas.addEventListener(`pointermove`, onPointerMove);
	canvas.addEventListener(`pointerup`, () => { drag = null; });
	canvas.addEventListener(`pointercancel`, () => { drag = null; });
	overlay.querySelector(`[data-crop-zoom]`).addEventListener(`input`, event => {
		const ratio = Number(event.target.value) / 100;
		const centerX = crop.x + crop.width / 2;
		const centerY = crop.y + crop.height / 2;
		crop.width = image.naturalWidth * ratio;
		crop.height = image.naturalHeight * ratio;
		crop.x = centerX - crop.width / 2;
		crop.y = centerY - crop.height / 2;
		clampCrop();
		paint();
	});
	overlay.querySelector(`[data-crop-reset]`).addEventListener(`click`, () => {
		crop = { x: image.naturalWidth * 0.15, y: image.naturalHeight * 0.15, width: image.naturalWidth * 0.7, height: image.naturalHeight * 0.7 };
		overlay.querySelector(`[data-crop-zoom]`).value = `70`;
		paint();
	});
	overlay.querySelectorAll(`[data-crop-cancel]`).forEach(button => button.addEventListener(`click`, () => closeCropDialog(false)));
	overlay.addEventListener(`click`, event => { if (event.target === overlay) closeCropDialog(false); });
	overlay.querySelector(`[data-crop-confirm]`).addEventListener(`click`, () => {
		if (activeCropContext?.confirming) return;
		if (!target.isCurrent() || target.canConfirm?.() === false) {
			closeCropDialog(false);
			return;
		}
		const width = Math.max(1, Math.round(crop.width));
		const height = Math.max(1, Math.round(crop.height));
		try {
			function renderPng(outputWidth, outputHeight) {
				const out = document.createElement(`canvas`);
				out.width = outputWidth;
				out.height = outputHeight;
				const context = out.getContext(`2d`);
				if (outputWidth !== width || outputHeight !== height) context.imageSmoothingQuality = `high`;
				context.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, outputWidth, outputHeight);
				return out.toDataURL(`image/png`);
			}
			const dataUrl = target.renderCroppedPng
				? target.renderCroppedPng(width, height, renderPng)
				: renderPng(width, height);
			const result = target.onConfirm({ dataUrl });
			if (result?.then) {
				const context = activeCropContext;
				context.confirming = true;
				const controls = overlay.querySelectorAll(`button, input`);
				controls.forEach(control => control.disabled = true);
				result.then(() => {
					if (activeCropContext === context) closeCropDialog(true);
				}, error => {
					if (activeCropContext !== context) return;
					context.confirming = false;
					controls.forEach(control => control.disabled = false);
					const notice = overlay.querySelector(`[data-crop-error]`);
					notice.textContent = error.message;
					notice.hidden = false;
				});
			} else closeCropDialog(true);
		} catch (error) {
			const notice = overlay.querySelector(`[data-crop-error]`);
			notice.textContent = error.message;
			notice.hidden = false;
		}
	});
	paint();
	overlay.querySelector(`[data-crop-cancel]`).focus();
}

function showCroppedSealNotice(cropped) {
	const notice = document.querySelector(`[data-crop-seal-notice]`);
	if (!notice) return;
	inspectInvoicePreviewImage(cropped.dataUrl, true).promise.then(result => {
		if (notice.isConnected && result.loaded && !result.inspectionFailed && !result.transparent) {
			notice.textContent = `白背景の画像も乗算で印影として表示できます。背景に色や影がある場合はプレビューで確認してください。`;
		}
	});
}

function closeCropDialog(confirmed) {
	if (!activeCropContext) return;
	if (activeCropContext.confirming && !confirmed) return;
	const { overlay, onCancel } = activeCropContext;
	overlay.remove();
	activeCropContext = null;
	if (!confirmed) onCancel?.();
}

