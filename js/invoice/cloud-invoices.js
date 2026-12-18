(function () {
	const endpoint = window.cloudAuthClient?.invoiceEndpoint;
	if (!endpoint) return;

	const trigger = document.getElementById('open-cloud-invoices');
	const dialog = document.getElementById('cloud-invoices-dialog');
	const create = document.getElementById('cloud-invoice-new');
	const save = document.getElementById('cloud-invoice-save');
	const status = document.getElementById('cloud-invoice-status');
	const listStatus = document.getElementById('cloud-invoice-list-status');
	const transitionStatus = document.getElementById('cloud-invoice-transition-status');
	const transitionSave = document.getElementById('invoice-transition-save-btn');
	const localStatus = document.getElementById('save-status-pill');
	const list = document.getElementById('cloud-invoice-list');
	const more = document.getElementById('cloud-invoices-more');
	const images = document.getElementById('cloud-invoice-images');
	const imageStatus = document.getElementById('cloud-invoice-image-status');
	const sealWidth = document.getElementById('cloud-invoice-seal-width');
	const sealWidthConfirm = document.getElementById('cloud-invoice-seal-width-confirm');
	const sealWidthNote = document.getElementById('cloud-invoice-seal-width-note');
	const sealWidthStorageKey = 'invoice-cloud-auth-qa:lastSealWidthMm';
	let lastSealWidthMm;
	const imageFields = [
		{ kind: 'logo', key: 'issuerLogo', label: 'ロゴ' },
		{ kind: 'seal', key: 'issuerSeal', label: '印影' }
	];
	const pngPrefix = 'data:image/png;base64,';
	const maxImageBytes = 64 * 1024;
	const maxImageSide = 1024;
	let csrf = null;
	let openedCloudInvoice = null;
	let nextBefore = null;
	let busy = false;

	document.addEventListener('qa-cloud-session', event => {
		if (csrf === event.detail) return;
		csrf = event.detail;
		openedCloudInvoice = null;
		for (const control of [create, save, trigger, status, images]) control.hidden = !csrf;
		localStatus.hidden = Boolean(csrf);
		status.textContent = csrf ? '検証用クラウド' : '';
		clearList();
		if (dialog.open) dialog.close();
	});

	async function request(params = {}, snapshot) {
		const session = csrf;
		const url = new URL(endpoint, location.href);
		for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
		const headers = { 'X-Invoice-CSRF': csrf };
		if (snapshot) headers['Content-Type'] = 'application/json';
		const body = snapshot ? JSON.stringify(snapshot) : undefined;
		if (body && new Blob([body]).size > 256 * 1024) {
			throw new Error('請求書データ全体は256 KiBまでです。');
		}
		const response = await fetch(url, {
			method: snapshot ? 'POST' : 'GET',
			body,
			headers, credentials: 'same-origin', cache: 'no-store'
		});
		if (!response.headers.get('Content-Type')?.startsWith('application/json')) {
			throw new Error('検証用の請求書保存先に接続できません。');
		}
		const result = await response.json();
		if (session !== csrf) throw new Error('ログイン状態が変わりました。');
		if (!response.ok) throw new Error(result.error || '請求書の操作に失敗しました。');
		return result;
	}

	function clearList() {
		nextBefore = null;
		more.hidden = true;
		list.replaceChildren();
	}

	function setBusy(value) {
		busy = value;
		for (const button of [create, save, trigger, transitionSave, more, ...list.querySelectorAll('button')]) button.disabled = value;
	}

	async function run(operation, message = status) {
		if (busy || !csrf) return false;
		const session = csrf;
		setBusy(true);
		message.textContent = '';
		try {
			await operation();
			return session === csrf;
		} catch (error) {
			if (session === csrf) message.textContent = error.message;
			return false;
		} finally {
			setBusy(false);
		}
	}

	async function loadInvoice(id) {
		const { appState: saved } = await request({ id });
		const state = hydrateSavedState(saved);
		applyInvoiceState(state, null);
		openedCloudInvoice = { id, state };
		status.textContent = '請求書を開きました。';
	}

	function saveInvoice(message = status) {
		return run(async () => {
			const state = appState;
			const baseline = cloneInvoiceState(state);
			const snapshot = { ...baseline, meta: { ...baseline.meta } };
			for (const { key } of imageFields) {
				const image = snapshot.meta[key];
				if (image) snapshot.meta[key] = { dataUrl: checkedPng(image.dataUrl) };
			}
			if (snapshot.meta.issuerSeal) {
				snapshot.meta.issuerSealDisplayWidth = Number(snapshot.meta.issuerSealDisplayWidth) || 32;
			}
			hydrateSavedState(snapshot);
			const id = openedCloudInvoice?.state === state ? openedCloudInvoice.id : null;
			const saved = await request(id ? { id } : {}, snapshot);
			if (appState === state) {
				openedCloudInvoice = { id: saved.id, state };
				setInvoiceBaseline(baseline);
			}
			message.textContent = id ? '請求書を上書き保存しました。' : '請求書を新規保存しました。';
		}, message);
	}

	function pngByteLength(dataUrl) {
		if (typeof dataUrl !== 'string' || !dataUrl.startsWith(pngPrefix) || dataUrl.length === pngPrefix.length) {
			throw new Error('ロゴと印影は表示用のPNG画像で保存してください。');
		}
		const encoded = dataUrl.slice(pngPrefix.length);
		const padding = encoded.endsWith('==') ? 2 : Number(encoded.endsWith('='));
		return encoded.length * 3 / 4 - padding;
	}

	function checkedPng(dataUrl) {
		if (pngByteLength(dataUrl) > maxImageBytes) {
			throw new Error('ロゴ・印影は1画像につき64 KiBまでです。画像を選び直してください。');
		}
		return dataUrl;
	}

	function renderCroppedPng(width, height, renderPng, targetWidth = width) {
		const longestSide = Math.max(width, height);
		function renderAt(size) {
			const scale = size / longestSide;
			return renderPng(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
		}

		const largestSize = Math.min(longestSide, maxImageSide, Math.floor(longestSide * targetWidth / width));
		const largestPng = renderAt(largestSize);
		if (pngByteLength(largestPng) <= maxImageBytes) return largestPng;

		// Try larger versions again after finding a fit. Each attempt uses the same crop.
		let smallest = 1;
		let largest = largestSize - 1;
		let bestPng;
		while (smallest <= largest) {
			const size = Math.floor((smallest + largest) / 2);
			const candidate = renderAt(size);
			if (pngByteLength(candidate) <= maxImageBytes) {
				bestPng = candidate;
				smallest = size + 1;
			} else {
				largest = size - 1;
			}
		}
		if (!bestPng) throw new Error('画像を64 KiB以内に縮小できませんでした。');
		return bestPng;
	}

	function validSealWidthMm(value) {
		return Number.isInteger(value) && value >= 5 && value <= 30;
	}

	function rememberedSealWidth() {
		if (lastSealWidthMm !== undefined) return lastSealWidthMm;
		lastSealWidthMm = 21;
		try {
			const value = Number(localStorage.getItem(sealWidthStorageKey));
			if (validSealWidthMm(value)) lastSealWidthMm = value;
		} catch { /* Keep the in-memory preference when storage is unavailable. */ }
		return lastSealWidthMm;
	}

	function initialSealWidth(meta) {
		if (validSealWidthMm(meta.issuerSealDisplayWidthMm)) return meta.issuerSealDisplayWidthMm;
		if (meta.issuerSeal?.dataUrl) {
			const px = Math.max(16, Math.min(96, Number(meta.issuerSealDisplayWidth) || 32));
			return Math.max(5, Math.min(30, Math.round(px * 25.4 / 96)));
		}
		return rememberedSealWidth();
	}

	function confirmSealWidth(meta, width) {
		meta.issuerSealDisplayWidthMm = width;
		meta.issuerSealDisplayWidth = Math.max(16, Math.min(96, Math.round(width * 96 / 25.4)));
		lastSealWidthMm = width;
		try {
			localStorage.setItem(sealWidthStorageKey, String(width));
		} catch { /* The invoice and the in-memory preference are still usable. */ }
	}

	function readSealWidth() {
		const width = sealWidth.valueAsNumber;
		if (!validSealWidthMm(width)) throw new Error('印影の表示幅は5〜30mmの整数で指定してください。');
		return width;
	}

	function syncImageControls(preserveWidth = false) {
		if (!preserveWidth) sealWidth.value = initialSealWidth(appState.meta);
		sealWidthConfirm.disabled = !appState.meta.issuerSeal;
		sealWidthNote.hidden = !appState.meta.issuerSeal || validSealWidthMm(appState.meta.issuerSealDisplayWidthMm);
		sealWidthNote.textContent = sealWidthNote.hidden ? '' : '旧形式の表示幅を保持しています。mm単位で変更するには表示幅を確定してください。';
		for (const { kind, key } of imageFields) {
			document.getElementById(`cloud-invoice-${kind}-remove`).hidden = !appState.meta[key];
		}
		imageStatus.textContent = '';
	}

	for (const { kind, key, label } of imageFields) {
		const input = document.getElementById(`cloud-invoice-${kind}`);
		const remove = document.getElementById(`cloud-invoice-${kind}-remove`);
		let selection = 0;
		input.addEventListener('change', () => {
			const file = input.files[0];
			input.value = '';
			if (!csrf || !file) return;
			if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
				imageStatus.textContent = 'PNG、JPEG、WebPの画像を選んでください。';
				return;
			}
			if (kind === 'seal' && !validSealWidthMm(sealWidth.valueAsNumber)) {
				imageStatus.textContent = '印影の表示幅は5〜30mmの整数で指定してください。';
				sealWidth.focus();
				return;
			}
			const state = appState;
			const session = csrf;
			const token = ++selection;
			const isCurrent = () => csrf === session && appState === state && selection === token &&
				!document.getElementById('meta-modal-backdrop').hidden;
			const reader = new FileReader();
			const showError = message => { if (isCurrent()) imageStatus.textContent = message; };
			reader.onerror = () => showError('画像を読み込めませんでした。');
			reader.onload = () => {
				if (!isCurrent()) return;
				openImageCropperForTarget(String(reader.result), kind, file.name, {
					isCurrent,
					onError: showError,
					renderCroppedPng(width, height, renderPng) {
						if (kind !== 'seal') return renderCroppedPng(width, height, renderPng);
						const widthMm = readSealWidth();
						const error = qaSealHeightError(widthMm, width, height);
						if (error) throw new Error(error);
						const targetWidth = Math.ceil(widthMm / 25.4 * 350);
						// Round pixel dimensions within the validated physical height limit.
						return renderCroppedPng(width, height, (w, h) =>
							renderPng(w, Math.min(h, Math.floor(30 * w / widthMm))), targetWidth);
					},
					onConfirm(crop) {
						const width = kind === 'seal' ? readSealWidth() : null;
						state.meta[key] = { dataUrl: checkedPng(crop.dataUrl) };
						if (kind === 'seal') confirmSealWidth(state.meta, width);
						syncImageControls(kind !== 'seal');
						imageStatus.textContent = label + 'を請求書に反映しました。';
						paginateAndRenderInvoice();
						scheduleSave();
					}
				});
			};
			reader.readAsDataURL(file);
		});
		remove.addEventListener('click', () => {
			if (!csrf) return;
			selection++;
			appState.meta[key] = null;
			syncImageControls(kind !== 'seal');
			paginateAndRenderInvoice();
			scheduleSave();
			input.focus();
		});
	}
	sealWidthConfirm.addEventListener('click', async () => {
		if (!csrf || !appState.meta.issuerSeal) return;
		if (!validSealWidthMm(sealWidth.valueAsNumber)) {
			imageStatus.textContent = '印影の表示幅は5〜30mmの整数で指定してください。';
			sealWidth.focus();
			return;
		}
		const width = readSealWidth();
		const state = appState;
		const seal = state.meta.issuerSeal;
		const session = csrf;
		const image = await inspectInvoicePreviewImage(seal.dataUrl, true).promise;
		if (csrf !== session || appState !== state || state.meta.issuerSeal !== seal ||
			sealWidth.valueAsNumber !== width || document.getElementById('meta-modal-backdrop').hidden) return;
		const error = image.loaded ? qaSealHeightError(width, image.width, image.height) : '印影画像の寸法を確認できませんでした。';
		if (error) {
			imageStatus.textContent = error;
			return;
		}
		confirmSealWidth(state.meta, width);
		syncImageControls();
		imageStatus.textContent = '印影の表示幅を確定しました。';
		paginateAndRenderInvoice();
		scheduleSave();
	});
	document.getElementById('open-meta-modal-btn').addEventListener('click', () => syncImageControls());
	window.addEventListener('beforeprint', () => {
		document.body.classList.toggle('qa-invalid-seal-print', Boolean(getQaSealPrintError(appState.meta)));
	});
	window.addEventListener('afterprint', () => document.body.classList.remove('qa-invalid-seal-print'));

	function requestCloudTransition(transition) {
		const session = csrf;
		transitionStatus.textContent = '';
		transitionStatus.hidden = false;
		requestInvoiceTransition(() => {
			if (csrf === session) return transition();
		}, () => {
			if (csrf !== session) return false;
			return saveInvoice(transitionStatus);
		});
	}

	async function loadList(before) {
		const { invoices, nextBefore: cursor } = await request(before ? { before } : {});
		if (!before) clearList();
		for (const invoice of invoices) {
			const row = document.createElement('div');
			row.className = 'invoice-list-item';
			const title = document.createElement('span');
			title.textContent = [invoice.invoiceNo, invoice.clientName, invoice.subject].filter(Boolean).join(' ・ ') || '無題の請求書';
			const open = document.createElement('button');
			open.type = 'button';
			open.className = 'btn btn-secondary';
			open.textContent = '開く';
			open.setAttribute('aria-label', title.textContent + 'を開く');
			open.disabled = busy;
			open.addEventListener('click', () => {
				dialog.close();
				requestCloudTransition(() => run(() => loadInvoice(invoice.id)));
			});
			row.append(title, open);
			list.append(row);
		}
		if (!before && !invoices.length) list.textContent = '保存済みの請求書はありません。';
		nextBefore = cursor;
		more.hidden = !cursor;
	}

	trigger.addEventListener('click', () => {
		if (document.body.inert || document.querySelector('.modal-backdrop:not([hidden]), dialog[open]')) return;
		clearList();
		dialog.showModal();
		void run(() => loadList(), listStatus);
	});
	dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
	dialog.querySelector('form').addEventListener('submit', event => { if (busy) event.preventDefault(); });
	more.addEventListener('click', () => void run(() => loadList(nextBefore), listStatus));
	save.addEventListener('click', () => void saveInvoice());
	create.addEventListener('click', () => {
		requestCloudTransition(() => {
			applyInvoiceState(createNewInvoiceState(), null);
			openedCloudInvoice = null;
			status.textContent = '新規の請求書です。';
		});
	});
})();
