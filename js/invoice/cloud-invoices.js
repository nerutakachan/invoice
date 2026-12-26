(function () {
	const endpoint = window.cloudAuthClient?.invoiceEndpoint;
	if (!endpoint) return;

	const trigger = document.getElementById('open-invoice-manager');
	const dialog = document.getElementById('invoice-manager-backdrop');
	const save = document.getElementById('save-invoice-btn');
	const status = document.getElementById('cloud-invoice-status');
	const listStatus = document.getElementById('invoice-list-status');
	const transitionStatus = document.getElementById('cloud-invoice-transition-status');
	const list = document.getElementById('invoice-list');
	const more = document.getElementById('invoice-list-more');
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
	let saving = false;
	let records = [];
	let total = 0;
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
		refreshInvoiceStatus();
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
			cancelInvoiceTransition(true);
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
		saving = false;
		setBusy(false);
		for (const control of [save, trigger, status]) control.hidden = !current;
		document.getElementById('storage-save-label').textContent = '保存';
		document.getElementById('invoice-storage-note').textContent = 'クラウドに保存します。';
		document.getElementById('invoice-storage-detail').textContent = 'ログイン中の本人の請求書を表示します。';
		status.textContent = '';
		refreshInvoiceStatus();
		transitionStatus.textContent = '';
		listStatus.textContent = '';
		clearList();
		if (!dialog.hidden) closeInvoiceManager(true);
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
		records = [];
		total = 0;
		nextBefore = null;
		more.hidden = true;
		list.replaceChildren();
		document.getElementById('invoice-list-count').textContent = '—';
	}

	function setBusy(value) {
		busy = value;
		setInvoiceListBusy(value);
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
		refreshInvoiceStatus();
		status.textContent = '請求書を開きました。';
	}

	async function saveInvoice(message = status) {
		if (isInvoiceMetaEditing() || isInvoiceImageOperationPending()) return Promise.resolve(false);
		if (busy || !sessionContext) return false;
		const session = sessionContext;
		status.textContent = '';
		saving = true;
		refreshInvoiceStatus(true);
		const result = await run(async () => {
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
			if (!getInvoiceIsDirty()) {
				message.textContent = id ? '上書き保存しました。' : '新規保存しました。';
				status.textContent = message.textContent;
			}
		}, message);
		if (session === sessionContext) {
			saving = false;
			if (result) {
				refreshInvoiceStatus();
				if (!dialog.hidden) await openList(true);
			} else {
				setSaveStatus('保存に失敗しました', false, false);
				status.textContent = message.textContent;
			}
		}
		return result;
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

	function startInvoice(makeState) {
		if (busy || !sessionContext) return;
		return requestCloudTransition(() => {
			applyInvoiceState(makeState(), null);
			openedCloudInvoice = null;
			status.textContent = '';
			refreshInvoiceStatus();
			if (!dialog.hidden) closeInvoiceManager();
		});
	}

	window.cloudInvoiceBoundary = Object.freeze({
		isAvailable: () => Boolean(sessionContext),
		isSaving: () => saving,
		currentId: () => openedCloudInvoice?.state === appState ? openedCloudInvoice.id : null,
		getRecord: id => records.find(record => record.id === id),
		remove(id) {
			if (busy || !sessionContext || !records.some(record => record.id === id)) return;
			const remove = async () => {
				const session = sessionContext;
				const state = appState;
				const snapshot = JSON.stringify(cloneInvoiceState(state));
				const current = openedCloudInvoice?.state === state && openedCloudInvoice.id === id;
				const removed = await run(async () => {
					await request({ id, action: 'delete' }, {});
					cloud.assertQaSession(session);
					if (current && appState === state) {
						openedCloudInvoice = null;
						if (JSON.stringify(cloneInvoiceState(state)) === snapshot) applyInvoiceState(createNewInvoiceState(), null);
						else setSaveStatus('クラウド・未保存の変更あり', false, false);
						refreshInvoiceStatus();
						status.textContent = '';
					}
					records = records.filter(record => record.id !== id);
					total = Math.max(0, total - 1);
					renderInvoiceList(records, true, total);
					setInvoiceListBusy(busy);
					nextBefore = null;
					more.hidden = true;
				}, listStatus);
				if (removed && session === sessionContext) await openList(true);
			};
			if (openedCloudInvoice?.state === appState && openedCloudInvoice.id === id) return requestCloudTransition(remove);
			return remove();
		},
		clearResult: () => { if (!saving) status.textContent = ''; },
		loadList: openList,
		loadMore: () => { if (nextBefore) return run(() => loadList(nextBefore), listStatus); },
		save: saveInvoice,
		create: () => startInvoice(createNewInvoiceState),
		reset: () => startInvoice(createFreshState),
		open(id) {
			if (busy || !sessionContext) return;
			requestCloudTransition(async () => {
				closeInvoiceManager();
				return run(() => loadInvoice(id));
			});
		},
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
		const { invoices, nextBefore: cursor, total: count } = await request(before ? { before } : {});
		cloud.assertQaSession(session);
		if (!before) clearList();
		const known = new Set(records.map(record => record.id));
		records.push(...invoices.filter(record => !known.has(record.id)));
		total = count;
		renderInvoiceList(records, true, total);
		setInvoiceListBusy(busy);
		nextBefore = cursor;
		more.hidden = !cursor;
	}

	function openList(preserve = false) {
		if (busy || !sessionContext) return;
		if (!preserve) clearList();
		else { nextBefore = null; more.hidden = true; }
		listStatus.hidden = false;
		return run(() => loadList(), listStatus);
	}
})();
