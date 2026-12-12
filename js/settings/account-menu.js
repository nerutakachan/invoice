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
	document.getElementById(`account-menu-items`).replaceChildren(...items.map(text => {
		const item = document.createElement(`li`);
		const button = document.createElement(`button`);
		button.type = `button`;
		button.className = `account-menu-item`;
		button.disabled = true;
		button.textContent = text;
		item.append(button);
		return item;
	}));

	function openAccountMenu() {
		if (document.body.inert || document.querySelector(`.modal-backdrop:not([hidden]), dialog[open]`)) return;
		dialog.showModal();
	}

	trigger.addEventListener(`click`, openAccountMenu);
	const unsubscribe = window.electronAPI?.onOpenAccountMenu?.(openAccountMenu);
	if (typeof unsubscribe === `function`) window.addEventListener(`unload`, unsubscribe, { once: true });
})();
