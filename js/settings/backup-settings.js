(function () {
	const api = window.electronAPI?.backup;
	const panel = document.getElementById(`backup-settings`);
	const create = document.getElementById(`create-backup-btn`);
	const select = document.getElementById(`select-backup-btn`);
	const notice = document.getElementById(`backup-settings-status`);
	if (!api || !panel || !create || !select || !notice) return;
	panel.hidden = false;
	async function runBackupAction(validating) {
		if (create.disabled || select.disabled) return;
		create.disabled = select.disabled = true;
		notice.textContent = validating
			? `検証するバックアップフォルダを選んでください。`
			: `バックアップの保存先を選択してください。選択後にバックアップを作成します。`;
		const action = validating ? `検証` : `作成`;
		try {
			const result = await (validating ? api.validate() : api.create());
			if (result.status === `ok` && validating) {
				const createdAt = new Date(result.createdAt).toLocaleString(`ja-JP`);
				notice.textContent = `バックアップの検証が完了しました。作成日時：${createdAt} ／ 請求書：${result.invoiceCount}件 ／ 顧客：${result.customerCount}件 ／ 発行者：${result.issuerCount}件`;
			} else if (result.status === `ok`) notice.textContent = `バックアップを作成しました。保存先：${result.directory}`;
			else if (result.status === `canceled`) notice.textContent = `バックアップの${action}をキャンセルしました。`;
			else if (result.status === `unconfigured`) notice.textContent = `管理用フォルダが未設定です。`;
			else notice.textContent = result.message || `バックアップを${action}できませんでした。`;
		} catch {
			notice.textContent = `バックアップを${action}できませんでした。`;
		} finally {
			create.disabled = select.disabled = false;
		}
	}
	create.addEventListener(`click`, () => runBackupAction(false));
	select.addEventListener(`click`, () => runBackupAction(true));
})();
