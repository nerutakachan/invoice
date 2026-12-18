// This script runs before the editor controls are parsed.
if (window.electronAPI?.storage?.loadAtStartup) document.body.inert = true;

let savedDataEnabled = false;
let checkingSavedDataAccess = false;

function canUseSavedData() {
	return savedDataEnabled;
}

async function enableSavedData(keepDraft) {
	if (savedDataEnabled || checkingSavedDataAccess) return;
	checkingSavedDataAccess = true;
	document.body.inert = true;
	try {
		if (!await window.electronAPI.license.isPurchased()) return;
		await restoreOnElectronStartup(keepDraft);
		savedDataEnabled = true;
		for (const element of document.querySelectorAll(`[data-saved-data-visible]`)) element.hidden = false;
		for (const element of document.querySelectorAll(`[data-saved-data-enabled]`)) element.disabled = false;
		document.getElementById(`invoice-transition-simple-note`).hidden = true;
		renderCustomerManager();
		syncIssuerInvoiceSelectors();
		refreshInvoiceStatus();
	} finally {
		checkingSavedDataAccess = false;
		document.body.inert = false;
	}
}

async function initializeSavedDataAccess() {
	const license = window.electronAPI?.license;
	if (!license) {
		document.body.inert = false;
		return;
	}
	const unsubscribe = license.onUpdated(() => {
		void enableSavedData(true).catch(console.error);
	});
	window.addEventListener(`unload`, unsubscribe, { once: true });
	await enableSavedData(false).catch(console.error);
}

async function restoreOnElectronStartup(keepDraft) {
	const storage = window.electronAPI.storage;
	const status = document.getElementById(`storage-startup-status`);
	const show = message => {
		status.textContent = message;
		status.hidden = !message;
	};
	show(`保存済みデータを確認中…`);
	try {
		const loaded = await storage.loadAtStartup();
		if (loaded.status === `test_mode`) {
			storageDataSchemaVersion = STORAGE_SCHEMA_VERSION;
			show(``);
			return;
		}
		if (loaded.status === `unconfigured`) {
			show(`管理用フォルダは未設定です。データはメモリ内のみです。`);
			return;
		}
		setStoragePersistenceMode(`blocked`);
		if (loaded.status === `error`) {
			if (loaded.code === `RESTART_REQUIRED`) setStoragePersistenceMode(`restart-required`);
			show(`${loaded.message} SQLiteへの保存はできません。`);
			return;
		}

		let restore = null;
		if (loaded.status === `ok`) {
			try {
				const data = window.electronAPI.images ? await loadStorageImageReferences(loaded.data) : loaded.data;
				restore = restoreStorageDataAtStartup(data, { keepDraft });
			} catch (error) {
				restore = { valid: false, errors: [{ message: error.message }] };
			}
		}
		const restored = restore ? restore.valid : loaded.status === `missing` || loaded.status === `empty`;
		const confirmation = await storage.confirmStartup(loaded.startupToken, restored);
		if (confirmation.code === `RESTART_REQUIRED` || confirmation.code === `RESTORE_RECOVERY_REQUIRED`) {
			setStoragePersistenceMode(confirmation.code === `RESTART_REQUIRED` ? `restart-required` : `blocked`);
			show(confirmation.message);
		} else if (!restored) {
			const reason = restore?.errors[0]?.message || `保存データの状態を確認できません。`;
			show(`保存済みデータを復元できませんでした。${reason} SQLiteへの保存はできません。`);
		} else if (confirmation.status !== `ok`) {
			show(`起動時の復元完了を確認できませんでした。SQLiteへの保存はできません。`);
		} else if (loaded.status === `ok`) {
			setStoragePersistenceMode(`ready`);
			show(`保存済みデータを復元しました。`);
		} else if (loaded.status === `missing`) {
			storageDataSchemaVersion = STORAGE_SCHEMA_VERSION;
			setStoragePersistenceMode(`ready`);
			show(`管理用フォルダにはデータベースがまだありません。`);
		} else {
			storageDataSchemaVersion = loaded.schemaVersion ?? STORAGE_SCHEMA_VERSION;
			setStoragePersistenceMode(`ready`);
			show(`データベースに保存済みデータはありません。`);
		}
	} catch {
		setStoragePersistenceMode(`blocked`);
		show(`起動時の読み込みを完了できませんでした。SQLiteへの保存はできません。`);
	}
}
