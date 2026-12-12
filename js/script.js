function syncFormControlsFromState() {
	const gm = document.getElementById(`global-margin-input`);
	if (gm) gm.value = String(appState.globalMargin);
	syncMetaModalInputsFromState();
	syncPreviewControlsFromState();
}

function renderAll() {
	renderEditorTable();
	renderBundlesManager();
	paginateAndRenderInvoice();
	refreshIcons();
}

/* ================================
		Orchestration & Initialization
================================ */
async function initApp() {
	setSaveStatus("メモリ内・サンプル請求書", false, false);
	syncFormControlsFromState();
	renderAll();

	const stage = document.getElementById(`paper-stage`);
	if (stage && typeof ResizeObserver === `function`) {
		const ro = new ResizeObserver(function () {
			updatePaperScale();
		});
		ro.observe(stage);
	}
	window.addEventListener(`resize`, updatePaperScale);
	window.addEventListener(`keydown`, handleGlobalKeydown);

	if (document.fonts && document.fonts.ready) {
		document.fonts.ready.then(function () {
			paginateAndRenderInvoice();
		});
	}

	if (window.electronAPI?.storage?.loadAtStartup) await restoreOnElectronStartup();
	renderManagementAreaSelector();

	if (window.notebookAppApi && typeof window.notebookAppApi.notifyAppReady === `function`) {
		window.notebookAppApi.notifyAppReady();
	}
}

document.addEventListener(`DOMContentLoaded`, initApp);
