const PAPER_DIMENSIONS = {
	A4: { width: 794, height: 1123, label: `A4 210:297`, printSize: `A4 portrait` },
	B5: { width: 688, height: 971, label: `B5 182:257`, printSize: `182mm 257mm` }
};

/* ================================
		Paper Size & Responsive Scaling
================================ */
function updatePaperScale() {
	const stage = document.getElementById(`paper-stage`);
	const frame = document.getElementById(`paper-frame`);
	const badge = document.getElementById(`paper-ratio-badge`);
	if (!stage || !frame) return;

	const dims = PAPER_DIMENSIONS[appState.paperSize] || PAPER_DIMENSIONS.A4;
	const stageStyle = window.getComputedStyle(stage);
	const padX = (parseFloat(stageStyle.paddingLeft) || 0) + (parseFloat(stageStyle.paddingRight) || 0);
	const padY = (parseFloat(stageStyle.paddingTop) || 0) + (parseFloat(stageStyle.paddingBottom) || 0);
	const tabsEl = document.getElementById(`page-tabs-corner`);
	const tabsH = tabsEl && !tabsEl.hidden
		? tabsEl.offsetHeight + (parseFloat(window.getComputedStyle(tabsEl).marginBottom) || 0)
		: 0;

	const availW = Math.max(240, stage.clientWidth - padX - 8);
	const availH = Math.max(240, stage.clientHeight - padY - tabsH - 8);

	let scale = availW / dims.width;
	if (appState.previewFitMode === `fit`) {
		scale = Math.min(availW / dims.width, availH / dims.height);
	}
	scale = Math.max(0.25, Math.min(1.35, scale));

	const scaledW = Math.round(dims.width * scale);
	const scaledH = Math.round(dims.height * scale);
	frame.style.width = `${scaledW}px`;
	frame.style.height = `${scaledH}px`;

	const sheets = frame.querySelectorAll(`.paper-sheet`);
	for (let i = 0; i < sheets.length; i++) {
		sheets[i].style.transform = `scale(${scale})`;
	}

	if (badge) {
		badge.textContent = `${dims.label} · ${Math.round(scale * 100)}%`;
	}
}

function syncPreviewControlsFromState() {
	const buttons = {
		'size-btn-a4': appState.paperSize === `A4`,
		'size-btn-b5': appState.paperSize === `B5`,
		'fit-btn-page': appState.previewFitMode === `fit`,
		'fit-btn-width': appState.previewFitMode === `width`
	};
	for (const [id, active] of Object.entries(buttons)) {
		const button = document.getElementById(id);
		if (!button) continue;
		button.classList.toggle(`is-active`, active);
		button.setAttribute(`aria-pressed`, String(active));
	}
	const padRows = document.getElementById(`pad-25-rows`);
	const bundleBadge = document.getElementById(`show-bundle-badge-preview`);
	if (padRows) padRows.checked = appState.pad25Rows;
	if (bundleBadge) bundleBadge.checked = appState.showBundleBadgePreview;

	const printLabel = document.getElementById(`print-btn-label`);
	const printPageStyle = document.getElementById(`print-page-style`);
	if (printLabel) {
		printLabel.textContent = `${appState.paperSize}印刷 / PDF保存`;
	}
	if (printPageStyle) {
		const { printSize } = PAPER_DIMENSIONS[appState.paperSize];
		printPageStyle.textContent = `@page { size: ${printSize}; margin: 0; }`;
	}
}

function setPaperSize(size) {
	appState.paperSize = size === `B5` ? `B5` : `A4`;
	syncPreviewControlsFromState();
	paginateAndRenderInvoice();
	scheduleSave();
}

function setPreviewFitMode(mode) {
	appState.previewFitMode = mode === `width` ? `width` : `fit`;
	syncPreviewControlsFromState();
	updatePaperScale();
	scheduleSave();
}

function togglePadRows(checked) {
	appState.pad25Rows = Boolean(checked);
	paginateAndRenderInvoice();
	scheduleSave();
}

function togglePreviewBundleBadge(checked) {
	appState.showBundleBadgePreview = Boolean(checked);
	paginateAndRenderInvoice();
	scheduleSave();
}
