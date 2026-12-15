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

	async function changeSession(operation, { closeOnSuccess = false } = {}) {
		if (busy) return;
		busy = true;
		errorMessage.hidden = true;
		updateActions();
		try {
			const session = await operation();
			({ name } = session);
			ready = true;
			renderAccountState({ name });
			if (cloud.invoiceEndpoint) {
				document.dispatchEvent(new CustomEvent('qa-cloud-session', { detail: name ? session.csrf : null }));
			}
			if (closeOnSuccess) dialog.close();
		} catch (error) {
			errorMessage.textContent = error.message;
			errorMessage.hidden = false;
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
			void changeSession(cloud.logout, { closeOnSuccess: true });
		});
		loginForm.addEventListener(`submit`, event => {
			event.preventDefault();
			const { email, password } = loginForm.elements;
			void changeSession(() => cloud.login(email.value, password.value), { closeOnSuccess: true });
			password.value = ``;
		});
		dialog.addEventListener(`close`, () => {
			loginForm.reset();
			loginForm.hidden = true;
		});
		void changeSession(cloud.getSession);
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
