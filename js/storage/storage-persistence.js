// The renderer uses the same complete snapshot for every durable operation.
let storagePersistenceMode = `memory`;
let storageSaveInProgress = false;

function setStoragePersistenceMode(mode) {
	storagePersistenceMode = mode;
	const persistent = mode !== `memory`;
	const notice = mode === `ready` ? `管理用フォルダに保存します。` : mode === `restart-required`
		? `復元後の保存にはアプリの再起動が必要です。`
		: `保存先を読み込めなかったため、永続保存できません。`;
	if (persistent) {
		for (const [id, message] of [[`storage-save-label`, `保存`], [`invoice-storage-note`, notice], [`invoice-storage-detail`, `未保存の編集内容は終了時に失われます。`], [`customer-storage-note`, notice], [`customer-storage-label`, notice], [`invoice-transition-storage-note`, notice]]) {
			const el = document.getElementById(id);
			if (el) el.textContent = message;
		}
	}
	refreshInvoiceStatus();
}

function storageFailureMessage(result) {
	return result?.message || `管理用フォルダへの保存に失敗しました。保存先を確認して再試行してください。`;
}

// Roll back the affected collection on failure; leave the editor/form untouched.
// A licensed desktop session without a storage folder can still use memory.
async function persistStorageSnapshot() {
	if (!canUseSavedData()) return { status: `error`, message: `保存には製品キーの認証が必要です。` };
	if (storagePersistenceMode === `memory`) return { status: `ok` };
	if (storagePersistenceMode === `restart-required`) return { status: `error`, message: `復元後の保存にはアプリの再起動が必要です。` };
	if (storagePersistenceMode !== `ready`) return { status: `error`, message: `起動時の読み込みに失敗したため、保存できません。` };
	if (storageSaveInProgress) return { status: `error`, message: `別の保存処理が進行中です。` };
	storageSaveInProgress = true;
	const wasInert = document.body.inert;
	const focus = document.activeElement;
	document.body.inert = true;
	try {
		const prepared = buildStorageDataForSave();
		if (!prepared.valid) return { status: `error`, message: prepared.errors[0]?.message || `保存データが不正です。` };
		const data = window.electronAPI.images ? storageImageReferencesForSave(prepared.data) : prepared.data;
		const result = await window.electronAPI.storage.save(data);
		if (result.status === `ok`) {
			const status = document.getElementById(`storage-startup-status`);
			if (status) { status.hidden = false; status.textContent = `管理用フォルダに保存しました。`; }
		}
		return result;
	} catch {
		return { status: `error`, message: `保存処理を完了できませんでした。` };
	} finally {
		storageSaveInProgress = false;
		document.body.inert = wasInert;
		if (!wasInert && focus?.isConnected) focus.focus();
	}
}

function restoreStorageCollection(records, previous) {
	records.length = 0;
	for (const record of previous) records.push(record);
}

window.addEventListener(`beforeunload`, event => {
	if (storageSaveInProgress || issuerStorageHasChanges()) {
		event.preventDefault();
		event.returnValue = false;
	}
});
