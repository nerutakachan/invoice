(function () {
	const api = window.electronAPI?.storageLocation;
	const panel = document.getElementById(`storage-location-settings`);
	const tab = document.getElementById(`environment-tab-storage`);
	const directory = document.getElementById(`storage-location-directory`);
	const previous = document.getElementById(`storage-location-previous`);
	const status = document.getElementById(`storage-location-status`);
	const choose = document.getElementById(`storage-location-choose`);
	if (!api || !panel || !tab || !directory || !status || !choose) return;

	panel.hidden = false;

	async function updateLocation(selecting) {
		if (choose.disabled) return;
		choose.disabled = true;
		status.textContent = selecting ? `` : `管理用フォルダを確認中…`;
		try {
			const result = await (selecting ? api.choose() : api.get());
			if (previous && (!selecting || result.status === `ok`)) {
				previous.hidden = !result.previousDirectory;
				previous.textContent = result.previousDirectory ? `復元前の管理用フォルダ：${result.previousDirectory}` : ``;
			}
			if (result.status === `ok`) {
				directory.textContent = result.directory;
				status.textContent = selecting ? `管理用フォルダを記憶しました。次回起動時から適用されます。` : ``;
			} else if (result.status === `unconfigured`) {
				directory.textContent = `未設定`;
				status.textContent = ``;
			} else if (result.status !== `canceled`) {
				if (result.directory) directory.textContent = result.directory;
				status.textContent = result.message || `管理用フォルダを確認できませんでした。`;
			}
		} catch {
			status.textContent = `管理用フォルダを確認できませんでした。`;
		} finally {
			choose.disabled = false;
		}
	}

	tab.addEventListener(`click`, () => updateLocation(false));
	choose.addEventListener(`click`, () => updateLocation(true));
})();
