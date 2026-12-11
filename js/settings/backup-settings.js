(function () {
	const api = window.electronAPI?.backup;
	const panel = document.getElementById(`backup-settings`);
	const button = document.getElementById(`create-backup-btn`);
	const notice = document.getElementById(`backup-settings-status`);
	if (!api || !panel || !button || !notice) return;
	panel.hidden = false;
	button.addEventListener(`click`, async () => {
		if (button.disabled) return;
		button.disabled = true;
		notice.textContent = `バックアップの保存先を選択してください。選択後にバックアップを作成します。`;
		try {
			const result = await api.create();
			if (result.status === `ok`) notice.textContent = `バックアップを作成しました。保存先：${result.directory}`;
			else if (result.status === `canceled`) notice.textContent = `バックアップの作成をキャンセルしました。`;
			else if (result.status === `unconfigured`) notice.textContent = `管理用フォルダが未設定です。`;
			else notice.textContent = result.message || `バックアップを作成できませんでした。`;
		} catch {
			notice.textContent = `バックアップを作成できませんでした。`;
		} finally {
			button.disabled = false;
		}
	});
})();
