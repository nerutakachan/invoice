const PAPER_DIMENSIONS = {
	A4: { width: 794, height: 1123, label: `A4 210:297` },
	B5: { width: 688, height: 971, label: `B5 182:257` }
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
	const tabsH = tabsEl ? tabsEl.offsetHeight + 8 : 0;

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

function setPaperSize(size) {
	appState.paperSize = size === `B5` ? `B5` : `A4`;
	const btnA4 = document.getElementById(`size-btn-a4`);
	const btnB5 = document.getElementById(`size-btn-b5`);
	const printLabel = document.getElementById(`print-btn-label`);
	const printPageStyle = document.getElementById(`print-page-style`);

	if (btnA4) {
		btnA4.classList.toggle(`is-active`, appState.paperSize === `A4`);
		btnA4.setAttribute(`aria-pressed`, appState.paperSize === `A4` ? `true` : `false`);
	}
	if (btnB5) {
		btnB5.classList.toggle(`is-active`, appState.paperSize === `B5`);
		btnB5.setAttribute(`aria-pressed`, appState.paperSize === `B5` ? `true` : `false`);
	}
	if (printLabel) {
		printLabel.textContent = `${appState.paperSize}印刷 / PDF保存`;
	}
	if (printPageStyle) {
		printPageStyle.textContent = `@page { size: ${appState.paperSize} portrait; margin: 0; }`;
	}

	paginateAndRenderInvoice();
	scheduleSave();
}

function setPreviewFitMode(mode) {
	appState.previewFitMode = mode === `width` ? `width` : `fit`;
	const btnPage = document.getElementById(`fit-btn-page`);
	const btnWidth = document.getElementById(`fit-btn-width`);
	if (btnPage) {
		btnPage.classList.toggle(`is-active`, appState.previewFitMode === `fit`);
		btnPage.setAttribute(`aria-pressed`, appState.previewFitMode === `fit` ? `true` : `false`);
	}
	if (btnWidth) {
		btnWidth.classList.toggle(`is-active`, appState.previewFitMode === `width`);
		btnWidth.setAttribute(`aria-pressed`, appState.previewFitMode === `width` ? `true` : `false`);
	}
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
