/* ================================
		Application State
================================ */
let resetArmTimer = null;
let totalRenderedPages = 1;

function escapeHtml(str) {
	return String(str == null ? `` : str)
		.replace(/&/g, `&amp;`)
		.replace(/</g, `&lt;`)
		.replace(/>/g, `&gt;`)
		.replace(/"/g, `&quot;`)
		.replace(/'/g, `&#39;`);
}

/* ================================
		Inline Reset
================================ */
function handleResetClick(btn) {
	if (!btn) return;
	const labelSpan = btn.querySelector(`span`);
	if (btn.dataset.armed !== `true`) {
		btn.dataset.armed = `true`;
		btn.classList.add(`btn-danger-armed`);
		if (labelSpan) labelSpan.textContent = `もう一度押して確定`;
		clearTimeout(resetArmTimer);
		resetArmTimer = setTimeout(function () {
			btn.dataset.armed = `false`;
			btn.classList.remove(`btn-danger-armed`);
			if (labelSpan) labelSpan.textContent = `初期データに戻す`;
		}, 3500);
		return;
	}

	clearTimeout(resetArmTimer);
	btn.dataset.armed = `false`;
	btn.classList.remove(`btn-danger-armed`);
	if (labelSpan) labelSpan.textContent = `初期データに戻す`;

	if (typeof requestInvoiceTransition === `function` && typeof applyInvoiceState === `function`) {
		requestInvoiceTransition(function () {
			applyInvoiceState(createFreshState(), null);
		});
	} else {
		selectedIds.clear();
		appState = createFreshState();
		syncFormControlsFromState();
		renderAll();
	}
}

/* ================================
		In-Memory Invoice Status
================================ */
function setSaveStatus(text, isSaved, isSaving) {
	const pill = document.getElementById(`save-status-pill`);
	if (!pill) return;
	pill.textContent = text;
	pill.classList.toggle(`is-saved`, Boolean(isSaved));
	pill.classList.toggle(`is-saving`, Boolean(isSaving));
}

function scheduleSave() {
	if (typeof noteInvoiceStateChanged === "function") noteInvoiceStateChanged();
	else setSaveStatus("メモリ内・未保存の変更あり", false, false);
}

async function saveStateNow() {
	if (typeof noteInvoiceStateChanged === "function") noteInvoiceStateChanged();
	return false;
}

function syncFormControlsFromState() {
	const gm = document.getElementById(`global-margin-input`);
	const padCb = document.getElementById(`pad-25-rows`);
	const badgeCb = document.getElementById(`show-bundle-badge-preview`);
	if (gm) gm.value = String(appState.globalMargin);
	if (padCb) padCb.checked = appState.pad25Rows;
	if (badgeCb) badgeCb.checked = appState.showBundleBadgePreview;

	syncMetaModalInputsFromState();

	const btnA4 = document.getElementById(`size-btn-a4`);
	const btnB5 = document.getElementById(`size-btn-b5`);
	if (btnA4) {
		btnA4.classList.toggle(`is-active`, appState.paperSize === `A4`);
		btnA4.setAttribute(`aria-pressed`, appState.paperSize === `A4` ? `true` : `false`);
	}
	if (btnB5) {
		btnB5.classList.toggle(`is-active`, appState.paperSize === `B5`);
		btnB5.setAttribute(`aria-pressed`, appState.paperSize === `B5` ? `true` : `false`);
	}

	const btnFit = document.getElementById(`fit-btn-page`);
	const btnWidth = document.getElementById(`fit-btn-width`);
	if (btnFit) {
		btnFit.classList.toggle(`is-active`, appState.previewFitMode === `fit`);
		btnFit.setAttribute(`aria-pressed`, appState.previewFitMode === `fit` ? `true` : `false`);
	}
	if (btnWidth) {
		btnWidth.classList.toggle(`is-active`, appState.previewFitMode === `width`);
		btnWidth.setAttribute(`aria-pressed`, appState.previewFitMode === `width` ? `true` : `false`);
	}

	const printLabel = document.getElementById(`print-btn-label`);
	const printPageStyle = document.getElementById(`print-page-style`);
	if (printLabel) printLabel.textContent = `${appState.paperSize}印刷 / PDF保存`;
	if (printPageStyle) printPageStyle.textContent = `@page { size: ${appState.paperSize} portrait; margin: 0; }`;
}

function refreshIcons() {
	if (window.lucide && typeof window.lucide.createIcons === `function`) {
		window.lucide.createIcons();
	}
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

	if (window.notebookAppApi && typeof window.notebookAppApi.notifyAppReady === `function`) {
		window.notebookAppApi.notifyAppReady();
	}
}

document.addEventListener(`DOMContentLoaded`, initApp);
