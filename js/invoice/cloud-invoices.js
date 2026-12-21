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
	const imageFields = [
		{ kind: 'logo', key: 'issuerLogo', label: 'ロゴ' },
		{ kind: 'seal', key: 'issuerSeal', label: '印影' }
	];
	const pngPrefix = 'data:image/png;base64,';
	const maxImageBytes = 64 * 1024;
	const cloud = window.cloudAuthClient;
	let sessionContext = null;
	const imageClient = createCloudImageClient(cloud.imageEndpoint);
	let openedCloudInvoice = null;
	let nextBefore = null;
	let busy = false;
	const suspendedDrafts = new Map();
	const draftKey = session => session.accountId ? `account:${session.accountId}` : `session:${session.csrf}`;
	function hasRecovery() {
		return Boolean(sessionContext && suspendedDrafts.get(draftKey(sessionContext))?.length);
	}
	function notifyRecovery() {
		document.dispatchEvent(new CustomEvent('qa-cloud-invoice-recovery'));
	}
	function restoreDraft() {
		if (!hasRecovery()) return;
		const key = draftKey(sessionContext);
		const drafts = suspendedDrafts.get(key);
		const draft = drafts.pop();
		if (!drafts.length) suspendedDrafts.delete(key);
		invoicePreviewImageCache.clear();
		applyInvoiceState(draft.state, null);
		setInvoiceBaseline(draft.baseline);
		openedCloudInvoice = draft.id ? { id: draft.id, state: appState } : null;
		syncMetaModalInputsFromState();
		if (draft.metaEdit) openMetaModal(draft.metaEdit);
		status.textContent = '保留した請求書を復元しました。';
		notifyRecovery();
	}

	document.addEventListener('qa-cloud-session', event => {
		const { current, previous, reason } = event.detail;
		if (sessionContext === current) return;
		if (previous) {
			// Close private viewers and retain unsaved edits only in the previous owner's memory slot.
			closeCropDialog(true);
			const metaEdit = suspendInvoiceMetaEdit();
			if (reason !== 'logout' && (getInvoiceIsDirty() || busy || metaEdit)) {
				const key = draftKey(previous);
				const drafts = suspendedDrafts.get(key) || [];
				drafts.push({ metaEdit, state: cloneStateValue(appState), baseline: cloneInvoiceState(currentInvoiceBaseline || appState),
					id: openedCloudInvoice?.state === appState ? openedCloudInvoice.id : null });
				suspendedDrafts.set(key, drafts);
			}
			cancelInvoiceTransition();
			selectedIssuerId = null;
			selectedCustomerId = null;
			editingCustomerId = null;
			invoicePreviewImageCache.clear();
			document.getElementById('paper-frame').replaceChildren();
			applyInvoiceState(createNewInvoiceState(), null);
			syncMetaModalInputsFromState();
		}
		sessionContext = current;
		openedCloudInvoice = null;
		setBusy(false);
		for (const control of [create, save, trigger, status]) control.hidden = !current;
		localStatus.hidden = Boolean(current);
		status.textContent = current ? '検証用クラウド' : '';
		transitionStatus.textContent = '';
		listStatus.textContent = '';
		clearList();
		if (dialog.open) dialog.close();
		if (hasRecovery() && !getInvoiceIsDirty()) restoreDraft();
		notifyRecovery();
	});

	async function request(params = {}, snapshot) {
		const session = sessionContext;
		const body = snapshot ? JSON.stringify(snapshot) : undefined;
		if (body && new Blob([body]).size > 256 * 1024) {
			throw new Error('請求書データ全体は256 KiBまでです。');
		}
		return cloud.qaRequest(session, endpoint, params, body, snapshot ? 'application/json' : undefined);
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
		if (busy || !sessionContext) return false;
		const session = sessionContext;
		setBusy(true);
		message.textContent = '';
		try {
			await operation();
			return session === sessionContext;
		} catch (error) {
			if (session === sessionContext) message.textContent = error.message;
			return false;
		} finally {
			if (session === sessionContext) setBusy(false);
		}
	}

	async function loadInvoice(id) {
		const session = sessionContext;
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
		if (session !== sessionContext || appState !== previous || JSON.stringify(cloneInvoiceState(previous)) !== previousSnapshot) {
			throw new Error('編集中の請求書またはログイン状態が変わりました。');
		}
		applyInvoiceState(state, null);
		openedCloudInvoice = { id, state };
		status.textContent = '請求書を開きました。';
	}

	function saveInvoice(message = status) {
		if (isInvoiceMetaEditing() || isInvoiceImageOperationPending()) return Promise.resolve(false);
		return run(async () => {
			const session = sessionContext;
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
			cloud.assertQaSession(session);
			if (appState === state) {
				openedCloudInvoice = { id: saved.id, state };
				setInvoiceBaseline(baseline);
			}
			message.textContent = id ? '上書き保存しました。' : '新規保存しました。';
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

	function requestCloudTransition(transition) {
		const session = sessionContext;
		transitionStatus.textContent = '';
		transitionStatus.hidden = false;
		return requestInvoiceTransition(() => {
			if (sessionContext === session) return transition();
		}, async () => {
			if (sessionContext !== session || !await saveInvoice(transitionStatus)) return false;
			if (getInvoiceIsDirty()) {
				transitionStatus.textContent = '保存中に編集内容が変わりました。もう一度保存してください。';
				return false;
			}
			return sessionContext === session;
		});
	}

	window.cloudInvoiceBoundary = Object.freeze({
		isBusy: () => busy || Boolean(activeCropContext?.confirming),
		requestLogout: transition => requestCloudTransition(transition),
		hasRecovery,
		hasSuspendedDrafts: () => suspendedDrafts.size > 0,
		recover: () => { if (hasRecovery() && !busy) requestCloudTransition(restoreDraft); }
	});
	window.addEventListener('beforeunload', event => {
		if (suspendedDrafts.size || (sessionContext && (getInvoiceIsDirty() || busy || hasInvoiceMetaChanges()))) {
			event.preventDefault();
			event.returnValue = false;
		}
	});

	async function loadList(before) {
		const session = sessionContext;
		const { invoices, nextBefore: cursor } = await request(before ? { before } : {});
		cloud.assertQaSession(session);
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
