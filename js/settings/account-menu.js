(function () {
	const items = [
		`ログイン`,
		`アカウント登録`,
		`アカウント情報`,
		`アカウント利用契約`,
		`契約内容の確認・変更`,
		`クラウドと同期`,
		`同期状況の確認`,
		`クラウド版を開く`,
		`ログアウト`
	];
	const trigger = document.getElementById(`open-account-menu`);
	const dialog = document.getElementById(`account-menu-dialog`);
	if (!trigger || !dialog) return;

	function renderAccountState({ name = `` } = {}) {
		const buttonLabel = name || `ログイン`;
		const status = name ? `ログイン済み` : `未ログイン`;
		document.getElementById(`account-menu-button-label`).textContent = buttonLabel;
		trigger.title = buttonLabel;
		document.getElementById(`header-account-status`).textContent = status;
		document.getElementById(`account-menu-status`).textContent = status;
	}

	renderAccountState();
	const license = window.electronAPI?.license;
	async function showPurchaseStatus() {
		try {
			if (await license.isPurchased()) document.getElementById(`header-license-status`).hidden = false;
		} catch { /* A failed status query leaves the current display intact. */ }
	}
	if (license) {
		const unsubscribeLicense = license.onUpdated(showPurchaseStatus);
		window.addEventListener(`unload`, unsubscribeLicense, { once: true });
		void showPurchaseStatus();
	}
	const cloud = window.cloudAuthClient;
	const loginForm = document.getElementById(`cloud-login-form`);
	const errorMessage = document.getElementById(`cloud-auth-error`);
	const masterStatus = document.getElementById(`cloud-master-status`);
	const retryMasters = document.getElementById(`cloud-master-retry`);
	const recoverInvoice = document.getElementById(`cloud-invoice-recover`);
	const actions = new Map();
	let name = ``;
	let busy = false;
	let ready = false;
	const menuItems = document.getElementById(`account-menu-items`);
	menuItems.replaceChildren(...items.map(text => {
		const item = document.createElement(`li`);
		const button = document.createElement(`button`);
		button.type = `button`;
		button.className = `account-menu-item`;
		button.disabled = true;
		button.textContent = text;
		actions.set(text, button);
		item.append(button);
		return item;
	}));

	if (cloud) {
		dialog.querySelector(`.account-menu-help`).textContent = `アカウントにログインできます。`;
		loginForm.parentElement.insertBefore(loginForm, menuItems);
	}

	function updateActions() {
		actions.get(`ログイン`).disabled = busy || !ready || Boolean(name);
		actions.get(`アカウント登録`).disabled = busy || !ready || Boolean(name);
		actions.get(`ログアウト`).disabled = busy || !ready || !name;
		loginForm.querySelector(`button`).disabled = busy;
	}

	function updateCloudManagementStatus() {
		const state = window.cloudMasters?.getState();
		masterStatus.hidden = !state || state.phase === 'unavailable';
		masterStatus.textContent = state?.phase === 'loading' ? '管理データを読み込み中です。' :
			state?.phase === 'ready' ? '管理データを読み込みました。事業・個人管理と取引先管理を利用できます。' :
			state?.phase === 'error' ? `管理データの読み込みに失敗しました。${state.error}` : '';
		retryMasters.hidden = state?.phase !== 'error';
		recoverInvoice.hidden = !window.cloudInvoiceBoundary?.hasRecovery();
	}

	if (cloud?.invoiceEndpoint) {
		document.addEventListener('qa-cloud-masters-state', updateCloudManagementStatus);
		document.addEventListener('qa-cloud-invoice-recovery', updateCloudManagementStatus);
		document.addEventListener('qa-cloud-session', ({ detail }) => {
			if (detail.reason === 'expired') {
				name = '';
				ready = true;
				renderAccountState();
				document.getElementById('header-account-status').textContent = '未ログイン（再ログインしてください）';
				errorMessage.textContent = '認証状態を確認できません。再ログインしてください。';
				if (window.cloudInvoiceBoundary?.hasSuspendedDrafts()) {
					errorMessage.textContent += ' 未保存の請求書はこのページ内で保全しています。ページを閉じずに同じアカウントでログインしてください。';
				}
				if (issuerStorageHasChanges()) errorMessage.textContent += ' 発行者の未保存編集も保全しています。';
				if (cloudCustomerDraft) errorMessage.textContent += ' 顧客の編集中の内容も保全しています。ページを閉じず同じアカウントでログインしてください。';
				errorMessage.hidden = false;
				updateActions();
			}
			updateCloudManagementStatus();
		});
		retryMasters.addEventListener('click', () => void window.cloudMasters.reload());
		recoverInvoice.addEventListener('click', () => {
			dialog.close();
			window.cloudInvoiceBoundary.recover();
		});
	}

	async function changeSession(operation, { closeOnSuccess = false, reason = 'refresh' } = {}) {
		if (busy) return;
		const generation = cloud.getQaGeneration();
		busy = true;
		errorMessage.hidden = true;
		updateActions();
		try {
			const session = await operation();
			if (cloud.invoiceEndpoint && generation !== cloud.getQaGeneration()) return false;
			({ name } = session);
			ready = true;
			renderAccountState({ name });
			if (cloud.invoiceEndpoint) {
				cloud.setQaSession(session, reason);
			}
			if (closeOnSuccess) dialog.close();
			return true;
		} catch (error) {
			errorMessage.textContent = error.message;
			errorMessage.hidden = false;
			return false;
		} finally {
			busy = false;
			updateActions();
		}
	}

	if (cloud) {
		actions.get(`ログイン`).addEventListener(`click`, () => {
			loginForm.hidden = false;
			loginForm.elements.email.focus();
		});
		actions.get(`アカウント登録`).addEventListener(`click`, () => {
			window.open(cloud.registrationUrl, `_blank`, `noopener`);
		});
		actions.get(`ログアウト`).addEventListener(`click`, () => {
			if (!cloud.invoiceEndpoint) {
				void changeSession(cloud.logout, { closeOnSuccess: true, reason: 'logout' });
				return;
			}
			if (busy || window.cloudMasters?.isWriting() || window.cloudInvoiceBoundary.isBusy()) {
				errorMessage.textContent = '処理が完了してからログアウトしてください。';
				errorMessage.hidden = false;
				return;
			}
			if (!canLeaveIssuerSettings() || !canLeaveCustomerSettings()) return;
			dialog.close();
			window.cloudInvoiceBoundary.requestLogout(async () => {
				if (window.cloudMasters?.isWriting() || window.cloudInvoiceBoundary.isBusy()) {
					errorMessage.textContent = '処理が完了してからログアウトしてください。';
					errorMessage.hidden = false;
					if (!dialog.open) dialog.showModal();
					return;
				}
				const wasInert = document.body.inert;
				document.body.inert = true;
				let completed;
				try { completed = await changeSession(cloud.logout, { reason: 'logout' }); }
				finally { document.body.inert = wasInert; }
				if (!completed && !dialog.open) dialog.showModal();
			});
		});
		loginForm.addEventListener(`submit`, event => {
			event.preventDefault();
			const { email, password } = loginForm.elements;
			void changeSession(() => cloud.login(email.value, password.value), { closeOnSuccess: true, reason: 'login' });
			password.value = ``;
		});
		dialog.addEventListener(`close`, () => {
			loginForm.reset();
			loginForm.hidden = true;
		});
		void changeSession(cloud.getSession);
		if (cloud.invoiceEndpoint) {
			const refreshSession = () => { if (!busy && document.visibilityState === 'visible') void changeSession(cloud.getSession); };
			window.addEventListener('focus', refreshSession);
			document.addEventListener('visibilitychange', refreshSession);
		}
	}

	function openAccountMenu() {
		if (document.body.inert || document.querySelector(`.modal-backdrop:not([hidden]), dialog[open]`)) return;
		dialog.showModal();
		if (cloud && !ready) void changeSession(cloud.getSession);
	}

	trigger.addEventListener(`click`, openAccountMenu);
	const unsubscribe = window.electronAPI?.onOpenAccountMenu?.(openAccountMenu);
	if (typeof unsubscribe === `function`) window.addEventListener(`unload`, unsubscribe, { once: true });
})();
