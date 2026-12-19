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
	const sealWidthPreference = createSealWidthPreference('invoice-cloud-auth-qa:lastSealWidthMm');
	const imageFields = [
		{ kind: 'logo', key: 'issuerLogo', label: 'ロゴ' },
		{ kind: 'seal', key: 'issuerSeal', label: '印影' }
	];
	const pngPrefix = 'data:image/png;base64,';
	const maxImageBytes = 64 * 1024;
	let csrf = null;
	const imageClient = createCloudImageClient(window.cloudAuthClient.imageEndpoint, () => csrf);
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
		const session = csrf;
		const previous = appState;
		const previousSnapshot = JSON.stringify(cloneInvoiceState(previous));
		const { appState: saved } = await request({ id });
		const state = hydrateSavedState(saved);
		for (const { key, kind } of imageFields) {
			const image = state.meta[key];
			if (image && Object.hasOwn(image, 'versionId')) {
				state.meta[key] = await imageClient.restore(session, image.versionId, kind);
			}
		}
		if (session !== csrf || appState !== previous || JSON.stringify(cloneInvoiceState(previous)) !== previousSnapshot) {
			throw new Error('編集中の請求書またはログイン状態が変わりました。');
		}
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
				if (image?.versionId) snapshot.meta[key] = { versionId: image.versionId };
				else if (image) snapshot.meta[key] = { dataUrl: checkedPng(image.dataUrl) };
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

	function initialSealWidth(meta) {
		return initialSealWidthMm(meta.issuerSealDisplayWidthMm, meta.issuerSealDisplayWidth, Boolean(meta.issuerSeal?.dataUrl), sealWidthPreference);
	}

	function confirmSealWidth(meta, width) {
		meta.issuerSealDisplayWidthMm = width;
		meta.issuerSealDisplayWidth = sealWidthPxFromMm(width);
		sealWidthPreference.set(width);
	}

	function readSealWidth() {
		return readSealWidthMm(sealWidth);
	}

	function syncImageControls(preserveWidth = false) {
		if (!preserveWidth) sealWidth.value = initialSealWidth(appState.meta);
		sealWidthConfirm.disabled = !appState.meta.issuerSeal;
		sealWidthNote.hidden = !appState.meta.issuerSeal || validSealWidthMm(appState.meta.issuerSealDisplayWidthMm);
		sealWidthNote.textContent = sealWidthNote.hidden ? '' : '旧形式の表示幅を保持しています。mm単位で変更するには表示幅を確定してください。';
		for (const { kind, key } of imageFields) {
			document.getElementById(`cloud-invoice-${kind}-remove`).hidden = !appState.meta[key];
			document.getElementById(`cloud-invoice-${kind}-recrop`).hidden = !appState.meta[key]?.versionId;
		}
		imageStatus.textContent = '';
	}

	for (const { kind, key, label } of imageFields) {
		const input = document.getElementById(`cloud-invoice-${kind}`);
		const remove = document.getElementById(`cloud-invoice-${kind}-remove`);
		const recrop = document.getElementById(`cloud-invoice-${kind}-recrop`);
		let selection = 0;
		async function selectImage(file, existing) {
			if (!csrf || busy) return;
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
			const showError = message => { if (isCurrent()) imageStatus.textContent = message; };
			try {
				// Validate the original on the server before decoding it for the crop UI.
				const original = existing ? await imageClient.original(session, existing.versionId, kind) :
					{ id: await imageClient.registerOriginal(session, file), dataUrl: await imageClient.dataUrl(file) };
				if (!isCurrent()) return;
				let confirmedWidth;
				openImageCropperForTarget(original.dataUrl, kind, file?.name || label, {
					isCurrent,
					canConfirm: () => !busy,
					onError: showError,
					renderCroppedPng(width, height, renderPng) {
						if (kind !== 'seal') return renderIssuerCroppedPng(kind, width, height, renderPng);
						confirmedWidth = readSealWidth();
						const error = sealHeightError(confirmedWidth, width, height);
						if (error) throw new Error(error);
						return renderIssuerCroppedPng(kind, width, height, (w, h) => {
							const outputError = sealHeightError(confirmedWidth, w, h);
							if (outputError) throw new Error(outputError);
							return renderPng(w, h);
						});
					},
					async onConfirm(crop) {
						const registered = await imageClient.register(session, kind, original.id, crop.dataUrl);
						if (!isCurrent()) throw new Error('編集中の請求書またはログイン状態が変わりました。');
						state.meta[key] = registered;
						if (kind === 'seal') confirmSealWidth(state.meta, confirmedWidth);
						syncImageControls(kind !== 'seal');
						imageStatus.textContent = label + 'を請求書に反映しました。';
						paginateAndRenderInvoice();
						scheduleSave();
					}
				});
			} catch (error) {
				showError(error.message);
			}
		}
		input.addEventListener('change', () => {
			const file = input.files[0];
			input.value = '';
			if (!file || !csrf) return;
			if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
				imageStatus.textContent = 'PNG、JPEG、WebPの画像を選んでください。';
				return;
			}
			if (file.size > 16 * 1024 * 1024) {
				imageStatus.textContent = '原画像は現在の画像登録上限16 MiBまでです。';
				return;
			}
			void selectImage(file, null);
		});
		recrop.addEventListener('click', () => {
			const image = appState.meta[key];
			if (image?.versionId) void selectImage(null, image);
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
		const error = image.loaded ? sealHeightError(width, image.width, image.height) : '印影画像の寸法を確認できませんでした。';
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
