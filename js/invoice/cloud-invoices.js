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
	let csrf = null;
	let openedCloudInvoice = null;
	let nextBefore = null;
	let busy = false;

	document.addEventListener('qa-cloud-session', event => {
		if (csrf === event.detail) return;
		csrf = event.detail;
		openedCloudInvoice = null;
		for (const control of [create, save, trigger, status]) control.hidden = !csrf;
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
		const response = await fetch(url, {
			method: snapshot ? 'POST' : 'GET',
			body: snapshot ? JSON.stringify(snapshot) : undefined,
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
			const snapshot = cloneInvoiceState(state);
			if (snapshot.meta.issuerLogo || snapshot.meta.issuerSeal) {
				throw new Error('画像付きの請求書は保存できません。');
			}
			hydrateSavedState(snapshot);
			const id = openedCloudInvoice?.state === state ? openedCloudInvoice.id : null;
			const saved = await request(id ? { id } : {}, snapshot);
			if (appState === state) {
				openedCloudInvoice = { id: saved.id, state };
				setInvoiceBaseline(snapshot);
			}
			message.textContent = id ? '請求書を上書き保存しました。' : '請求書を新規保存しました。';
		}, message);
	}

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
