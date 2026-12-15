(function () {
	const endpoint = window.cloudAuthClient?.invoiceEndpoint;
	if (!endpoint) return;

	const trigger = document.getElementById('open-cloud-invoices');
	const dialog = document.getElementById('cloud-invoices-dialog');
	const save = document.getElementById('cloud-invoice-save');
	const status = document.getElementById('cloud-invoice-status');
	const list = document.getElementById('cloud-invoice-list');
	const more = document.getElementById('cloud-invoices-more');
	let csrf = null;
	let nextBefore = null;
	let busy = false;

	document.addEventListener('qa-cloud-session', event => {
		if (csrf === event.detail) return;
		csrf = event.detail;
		trigger.hidden = !csrf;
		clearList();
		if (dialog.open) dialog.close();
	});

	async function request(params = {}, snapshot) {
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
		for (const button of [save, more, ...list.querySelectorAll('button')]) button.disabled = value;
	}

	async function run(operation) {
		if (busy || !csrf) return;
		setBusy(true);
		status.textContent = '';
		try {
			await operation();
		} catch (error) {
			status.textContent = error.message;
		} finally {
			setBusy(false);
		}
	}

	async function loadInvoice(id) {
		const { appState: saved } = await request({ id });
		const state = hydrateSavedState(saved);
		if (getInvoiceIsDirty() && !window.confirm('編集中の変更を破棄して、保存済みの請求書を開きますか？')) return;
		applyInvoiceState(state, null);
		dialog.close();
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
			open.addEventListener('click', () => void run(() => loadInvoice(invoice.id)));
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
		void run(() => loadList());
	});
	dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
	dialog.querySelector('form').addEventListener('submit', event => { if (busy) event.preventDefault(); });
	more.addEventListener('click', () => void run(() => loadList(nextBefore)));
	save.addEventListener('click', () => void run(async () => {
		const snapshot = cloneInvoiceState(appState);
		if (snapshot.meta.issuerLogo || snapshot.meta.issuerSeal) {
			status.textContent = '画像付きの請求書は保存できません。';
			return;
		}
		hydrateSavedState(snapshot);
		await request({}, snapshot);
		setInvoiceBaseline(snapshot);
		refreshInvoiceStatus();
		try {
			await loadList();
			status.textContent = '請求書を新規保存しました。';
		} catch {
			status.textContent = '請求書は保存済みです。一覧を表示できませんでした。画面を開き直してください。';
		}
	}));
})();
