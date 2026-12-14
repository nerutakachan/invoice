function getBackupRestoreBlockReason() {
	if (storageSaveInProgress || invoiceSaveInProgress) return `保存が終わってから復元してください。`;
	if (getInvoiceIsDirty() || issuerStorageHasChanges() || pendingInvoiceTransition || activeCropContext ||
		document.querySelector(`#meta-modal-backdrop:not([hidden]), #customer-edit-form:not([hidden])`)) {
		return `未保存の編集があります。先に変更を保存または破棄してください。`;
	}
	return null;
}

(function () {
	const api = window.electronAPI?.backup;
	const panel = document.getElementById(`backup-settings`);
	const create = document.getElementById(`create-backup-btn`);
	const select = document.getElementById(`select-backup-btn`);
	const restore = document.getElementById(`restore-backup-btn`);
	const notice = document.getElementById(`backup-settings-status`);
	if (!api || !panel || !create || !select || !restore || !notice) return;
	panel.hidden = false;
	let restartRequired = false;
	async function runBackupAction(validating) {
		if ((validating ? select : create).disabled) return;
		create.disabled = select.disabled = restore.disabled = true;
		if (validating) restore.hidden = true;
		notice.textContent = validating
			? `検証するバックアップフォルダを選んでください。`
			: `管理用フォルダの外にあるバックアップの保存先を選んでください。`;
		const action = validating ? `検証` : `作成`;
		try {
			const areaId = storageDataSchemaVersion === ACCOUNT_STORAGE_SCHEMA_VERSION ? activeManagementAreaId : undefined;
			const result = await (validating ? api.validate() : api.create(areaId));
			if (result.status === `ok` && validating) {
				const createdAt = new Date(result.createdAt).toLocaleString(`ja-JP`);
				const type = result.areaId ? `形式2のアカウント別バックアップ（対象ID：${result.areaId}）` : `形式1の全体バックアップ`;
				const restoreHint = result.areaId ? ` 空のフォルダに復元できます。` : ``;
				notice.textContent = `${type}の検証が完了しました。作成日時：${createdAt} ／ 請求書：${result.invoiceCount}件 ／ 顧客：${result.customerCount}件 ／ 発行者：${result.issuerCount}件${restoreHint}`;
				restore.hidden = restartRequired;
			} else if (result.status === `ok`) {
				const type = result.areaId ? `形式2のアカウント別バックアップ（対象ID：${result.areaId}）` : `形式1の全体バックアップ`;
				notice.textContent = `${type}を作成しました。保存先：${result.directory}`;
			} else if (result.status === `canceled`) notice.textContent = `バックアップの${action}をキャンセルしました。`;
			else if (result.status === `unconfigured`) notice.textContent = `管理用フォルダが未設定です。`;
			else notice.textContent = result.message || `バックアップを${action}できませんでした。`;
		} catch {
			notice.textContent = `バックアップを${action}できませんでした。`;
		} finally {
			create.disabled = restore.disabled = restartRequired;
			select.disabled = false;
		}
	}
	create.addEventListener(`click`, () => runBackupAction(false));
	select.addEventListener(`click`, () => runBackupAction(true));
	restore.addEventListener(`click`, async () => {
		if (restore.disabled || restore.hidden) return;
		const blocked = getBackupRestoreBlockReason();
		if (blocked) {
			notice.textContent = blocked;
			return;
		}
		create.disabled = select.disabled = restore.disabled = true;
		const wasInert = document.body.inert;
		document.body.inert = true;
		notice.textContent = `復元するフォルダを選んでください。`;
		try {
			const result = await api.restore();
			if (result.status === `ok`) {
				restartRequired = true;
				setStoragePersistenceMode(`restart-required`);
				const previous = result.previousDirectory ? ` ／ 元の管理用フォルダ：${result.previousDirectory}` : ``;
				notice.textContent = `${result.overwrite ? `上書き復元が完了しました。` : `復元が完了しました。`} アプリを再起動してください。復元先：${result.directory}${previous}`;
				const startup = document.getElementById(`storage-startup-status`);
				startup.hidden = false;
				startup.textContent = `復元したデータを使うには、アプリを再起動してください。`;
			} else if (result.status === `canceled`) {
				notice.textContent = `復元をキャンセルしました。`;
			} else {
				if (result.code === `RESTORE_RECOVERY_REQUIRED`) setStoragePersistenceMode(`blocked`);
				notice.textContent = result.message || `バックアップを復元できませんでした。`;
			}
		} catch {
			notice.textContent = `バックアップを復元できませんでした。`;
		} finally {
			if (!restartRequired) {
				document.body.inert = wasInert;
				create.disabled = select.disabled = restore.disabled = false;
				restore.focus();
			}
		}
	});
})();
