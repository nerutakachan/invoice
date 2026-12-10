/* ================================
		Default Source Data (AE86修理費用)
================================ */
const DEFAULT_META = {
	clientName: `藤原 拓海`,
	honorific: `様`,
	customerId: ``,
	clientPostalCode: ``,
	clientAddress: ``,
	clientPhone: ``,
	clientContactPerson: ``,
	subject: `AE86修理費用請求書`,
	issueDate: `2026年11月 日`,
	dueDate: `2027年1月末日`,
	invoiceNo: ``,
	issuerSourceId: ``,
	issuerLogo: null,
	issuerSeal: null,
	issuerSealDisplayWidth: 32,
	issuerName: `藤原　隆`,
	representative: ``,
	postalCode: ``,
	regNo: ``,
	address: `愛知県北設楽郡設楽町田口字小木山10-10`,
	phone: `090-5603-5528`,
	bankInfo: `蒲郡信用金庫 新城支店 普通 0032792`,
	bankHolder: `フジワラ　タカシ`,
	issuerBankAccountId: ``,
	notes: `振込手数料は料金込みでも問題ありません。`
};

const DEFAULT_ITEMS = [
	{ id: 1, name: `スタータリレー追加`, qty: `1式`, cost: 2788, marginOverride: ``, labor: 5000, note: ``, bundleId: null },
	{ id: 2, name: `スパークプラグ（4本）`, qty: `1式`, cost: 7029, marginOverride: ``, labor: 2000, note: ``, bundleId: null },
	{ id: 3, name: `燃料ポンプ`, qty: `1個`, cost: 8000, marginOverride: ``, labor: 10000, note: ``, bundleId: null },
	{ id: 4, name: `ディストリビューター遮熱板製作`, qty: `1個`, cost: 1329, marginOverride: ``, labor: 3000, note: ``, bundleId: null },
	{ id: 5, name: `イグナイター`, qty: `1個`, cost: 6440, marginOverride: ``, labor: 0, note: `イグニッションコイルと同時作業`, bundleId: null },
	{ id: 6, name: `イグニッションコイル`, qty: `1個`, cost: 12061, marginOverride: ``, labor: 3000, note: ``, bundleId: null },
	{ id: 7, name: `ディストリビューター`, qty: `1個`, cost: 25110, marginOverride: ``, labor: 4000, note: `点火タイミング調整込み`, bundleId: null },
	{ id: 8, name: `ECU（エンジンコンピュータ）`, qty: `1個`, cost: 9710, marginOverride: ``, labor: 0, note: ``, bundleId: null },
	{ id: 9, name: `ISCV分解・調整`, qty: `1式`, cost: 0, marginOverride: ``, labor: 6000, note: ``, bundleId: null },
	{ id: 10, name: `エキゾースト側カム調整`, qty: `1式`, cost: 0, marginOverride: ``, labor: 10000, note: ``, bundleId: null },
	{ id: 11, name: `タイロッド`, qty: `1式`, cost: 20740, marginOverride: ``, labor: 6000, note: ``, bundleId: null },
	{ id: 12, name: `ホース類（バキュームホース関連）`, qty: `1式`, cost: 917, marginOverride: ``, labor: 0, note: ``, bundleId: null },
	{ id: 13, name: `サーモスタット`, qty: `1個`, cost: 2000, marginOverride: ``, labor: 5000, note: ``, bundleId: null },
	{ id: 14, name: `ラジエーターキャップ`, qty: `1個`, cost: 10000, marginOverride: ``, labor: 0, note: ``, bundleId: null },
	{ id: 15, name: `クーラント`, qty: `1本`, cost: 1519, marginOverride: ``, labor: 0, note: `サーモスタット交換に含む`, bundleId: null },
	{ id: 16, name: `ウォーターバイパスホース`, qty: `1個`, cost: 868, marginOverride: ``, labor: 0, note: `サーモスタット交換に含む`, bundleId: null }
];

const PAPER_DIMENSIONS = {
	A4: { width: 794, height: 1123, label: `A4 210:297` },
	B5: { width: 688, height: 971, label: `B5 182:257` }
};

/* ================================
		Application State
================================ */
let appState = createFreshState();
let resetArmTimer = null;
let totalRenderedPages = 1;
let lastFocusedBeforeModal = null;

function cloneItems(list) {
	return list.map(function (item) {
		return {
			id: item.id,
			name: item.name,
			qty: item.qty,
			cost: item.cost,
			marginOverride: item.marginOverride,
			labor: item.labor,
			note: item.note,
			bundleId: item.bundleId
		};
	});
}

function createFreshState() {
	return {
		globalMargin: 10,
		pad25Rows: true,
		showBundleBadgePreview: false,
		paperSize: `A4`,
		previewFitMode: `fit`,
		activePage: 0,
		meta: Object.assign({}, DEFAULT_META),
		items: cloneItems(DEFAULT_ITEMS),
		bundles: [],
		nextItemId: 17,
		nextBundleId: 1
	};
}

function escapeHtml(str) {
	return String(str == null ? `` : str)
		.replace(/&/g, `&amp;`)
		.replace(/</g, `&lt;`)
		.replace(/>/g, `&gt;`)
		.replace(/"/g, `&quot;`)
		.replace(/'/g, `&#39;`);
}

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

/* ================================
		Metadata Modal Dialog
================================ */
function openMetaModal() {
	const backdrop = document.getElementById(`meta-modal-backdrop`);
	if (!backdrop) return;
	lastFocusedBeforeModal = document.activeElement;
	syncMetaModalInputsFromState();
	backdrop.hidden = false;
	refreshIcons();
	const firstInput = document.getElementById(`meta-client-name`);
	if (firstInput) firstInput.focus();
}

function closeMetaModal() {
	const backdrop = document.getElementById(`meta-modal-backdrop`);
	if (!backdrop || backdrop.hidden) return;
	syncMetaStateFromModalInputs();
	backdrop.hidden = true;
	paginateAndRenderInvoice();
	saveStateNow();
	if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === `function`) {
		lastFocusedBeforeModal.focus();
	}
}

function saveAndCloseMetaModal() {
	syncMetaStateFromModalInputs();
	const backdrop = document.getElementById(`meta-modal-backdrop`);
	if (backdrop) backdrop.hidden = true;
	paginateAndRenderInvoice();
	saveStateNow();
	if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === `function`) {
		lastFocusedBeforeModal.focus();
	}
}

function handleMetaBackdropClick(event) {
	const backdrop = document.getElementById(`meta-modal-backdrop`);
	if (event.target === backdrop) {
		closeMetaModal();
	}
}

function handleGlobalKeydown(event) {
	if (event.key === `Escape`) {
		const backdrop = document.getElementById(`meta-modal-backdrop`);
		if (backdrop && !backdrop.hidden) {
			event.preventDefault();
			closeMetaModal();
		}
	}
}

function syncMetaModalInputsFromState() {
	const metaMap = {
		'meta-client-name': appState.meta.clientName,
		'meta-client-honorific': appState.meta.honorific,
		'meta-client-postal-code': appState.meta.clientPostalCode,
		'meta-client-address': appState.meta.clientAddress,
		'meta-client-phone': appState.meta.clientPhone,
		'meta-client-contact-person': appState.meta.clientContactPerson,
		'meta-subject': appState.meta.subject,
		'meta-issue-date': appState.meta.issueDate,
		'meta-due-date': appState.meta.dueDate,
		'meta-invoice-no': appState.meta.invoiceNo,
		'meta-issuer-name': appState.meta.issuerName,
		'meta-issuer-representative': appState.meta.representative,
		'meta-issuer-postal-code': appState.meta.postalCode,
		'meta-reg-no': appState.meta.regNo,
		'meta-address': appState.meta.address,
		'meta-phone': appState.meta.phone,
		'meta-bank-info': appState.meta.bankInfo,
		'meta-bank-holder': appState.meta.bankHolder,
		'meta-notes': appState.meta.notes
	};
	const keys = Object.keys(metaMap);
	for (let i = 0; i < keys.length; i++) {
		const el = document.getElementById(keys[i]);
		if (el) el.value = metaMap[keys[i]] || ``;
	}
	if (typeof syncIssuerInvoiceSelectors === `function`) syncIssuerInvoiceSelectors();
}

function syncMetaStateFromModalInputs() {
	const fieldMap = {
		'meta-client-name': `clientName`,
		'meta-client-honorific': `honorific`,
		'meta-client-postal-code': `clientPostalCode`,
		'meta-client-address': `clientAddress`,
		'meta-client-phone': `clientPhone`,
		'meta-client-contact-person': `clientContactPerson`,
		'meta-subject': `subject`,
		'meta-issue-date': `issueDate`,
		'meta-due-date': `dueDate`,
		'meta-invoice-no': `invoiceNo`,
		'meta-issuer-name': `issuerName`,
		'meta-issuer-representative': `representative`,
		'meta-issuer-postal-code': `postalCode`,
		'meta-reg-no': `regNo`,
		'meta-address': `address`,
		'meta-phone': `phone`,
		'meta-bank-info': `bankInfo`,
		'meta-bank-holder': `bankHolder`,
		'meta-notes': `notes`
	};
	const ids = Object.keys(fieldMap);
	for (let i = 0; i < ids.length; i++) {
		const el = document.getElementById(ids[i]);
		if (el) {
			appState.meta[fieldMap[ids[i]]] = el.value;
		}
	}
}

function updateMeta(field, val) {
	appState.meta[field] = val;
	paginateAndRenderInvoice();
	scheduleSave();
}

/* ================================
		KPI & Summary Readouts
================================ */
function updateSummaryReadouts(totals, invoiceLineCount, pageCount) {
	const elKpiCost = document.getElementById(`kpi-cost-total`);
	const elKpiParts = document.getElementById(`kpi-parts-total`);
	const elKpiProfit = document.getElementById(`kpi-profit-total`);
	const elKpiLabor = document.getElementById(`kpi-labor-total`);
	const elKpiGrand = document.getElementById(`kpi-grand-total`);

	if (elKpiCost) elKpiCost.textContent = formatYen(totals.costSum, true);
	if (elKpiParts) elKpiParts.textContent = formatYen(totals.sellingSum, true);
	if (elKpiProfit) {
		elKpiProfit.textContent = formatYen(totals.profitSum, true);
		elKpiProfit.classList.toggle(`is-positive`, totals.profitSum >= 0);
		elKpiProfit.classList.toggle(`is-negative`, totals.profitSum < 0);
	}
	if (elKpiLabor) elKpiLabor.textContent = formatYen(totals.laborSum, true);
	if (elKpiGrand) elKpiGrand.textContent = formatYen(totals.grandTotal, true);

	const elFootCost = document.getElementById(`foot-cost-total`);
	const elFootSell = document.getElementById(`foot-selling-total`);
	const elFootLabor = document.getElementById(`foot-labor-total`);
	if (elFootCost) elFootCost.textContent = formatYen(totals.costSum, true);
	if (elFootSell) elFootSell.textContent = formatYen(totals.sellingSum, true);
	if (elFootLabor) elFootLabor.textContent = formatYen(totals.laborSum, true);

	const elPrevRow = document.getElementById(`preview-row-summary`);
	const elPrevPage = document.getElementById(`preview-page-summary`);
	const elPrevTotal = document.getElementById(`preview-total-summary`);
	if (elPrevRow) {
		const bundledCount = appState.bundles.length;
		elPrevRow.textContent = bundledCount > 0
			? `請求書表示 ${invoiceLineCount}行（一式化 ${bundledCount}組）`
			: `明細 ${invoiceLineCount}行`;
	}
	if (elPrevPage) elPrevPage.textContent = `全${pageCount}ページ`;
	if (elPrevTotal) elPrevTotal.textContent = `合計 ${formatYen(totals.grandTotal, true)}（税込）`;
}

/* ================================
		Actions: CSV, Print, Inline Reset
================================ */
function csvCell(val) {
	const s = String(val == null ? `` : val).replace(/\r?\n/g, ` `);
	return `"${s.replace(/"/g, `""`)}"`;
}

function exportCsv() {
	const rows = [
		[`No.`, `品名・作業項目`, `数量`, `仕入れ価格`, `適用利益率(%)`, `販売価格`, `作業・調整代`, `一式まとめ`, `備考`]
	];
	const bundleMap = new Map();
	for (let i = 0; i < appState.bundles.length; i++) {
		bundleMap.set(appState.bundles[i].id, appState.bundles[i].name);
	}

	for (let i = 0; i < appState.items.length; i++) {
		const it = appState.items[i];
		if (isItemBlank(it)) continue;
		rows.push([
			i + 1,
			it.name,
			it.qty,
			toSafeNumber(it.cost),
			getEffectiveMargin(it),
			computeSellingPrice(it),
			toSafeNumber(it.labor),
			it.bundleId ? (bundleMap.get(it.bundleId) || ``) : ``,
			it.note
		]);
	}
	const totals = computeTotals();
	rows.push([`合計`, ``, ``, totals.costSum, ``, totals.sellingSum, totals.laborSum, `税込合計`, totals.grandTotal]);

	const csvContent = `\uFEFF` + rows.map(function (r) {
		return r.map(csvCell).join(`,`);
	}).join(`\n`);

	const filename = `AE86_修理費用請求書_${new Date().toISOString().slice(0, 10)}.csv`;

	if (window.notebookAppApi && typeof window.notebookAppApi.triggerFileDownload === `function`) {
		window.notebookAppApi.triggerFileDownload({
			content: csvContent,
			contentType: `text/csv`,
			encoding: `UTF-8`,
			filename: filename
		});
	} else {
		const blob = new Blob([csvContent], { type: `text/csv;charset=utf-8;` });
		const url = URL.createObjectURL(blob);
		const link = document.createElement(`a`);
		link.href = url;
		link.download = filename;
		link.click();
		URL.revokeObjectURL(url);
	}
}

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
