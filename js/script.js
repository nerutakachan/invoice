/* ================================
		Default Source Data (AE86修理費用)
================================ */
const DEFAULT_META = {
	clientName: `藤原 拓海`,
	honorific: `様`,
	subject: `AE86修理費用請求書`,
	issueDate: `2026年11月 日`,
	dueDate: `2027年1月末日`,
	invoiceNo: ``,
	issuerName: `藤原　隆`,
	regNo: ``,
	address: `愛知県北設楽郡設楽町田口字小木山10-10`,
	phone: `090-5603-5528`,
	bankInfo: `蒲郡信用金庫 新城支店 普通 0032792`,
	bankHolder: `フジワラ　タカシ`,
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
const selectedIds = new Set();
let saveTimer = null;
let resetArmTimer = null;
let bundlesAccordionOpen = false;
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

/* ================================
		Calculations & Formatting
================================ */
function toSafeNumber(val) {
	const n = Number(val);
	return Number.isFinite(n) ? n : 0;
}

function getEffectiveMargin(item) {
	if (item.marginOverride !== `` && item.marginOverride !== null && item.marginOverride !== undefined) {
		const parsed = Number(item.marginOverride);
		if (Number.isFinite(parsed)) return parsed;
	}
	return toSafeNumber(appState.globalMargin);
}

function computeSellingPrice(item) {
	const cost = toSafeNumber(item.cost);
	if (cost <= 0) return 0;
	const margin = getEffectiveMargin(item);
	return Math.round(cost * (1 + margin / 100));
}

function computeTotals() {
	let costSum = 0;
	let sellingSum = 0;
	let laborSum = 0;
	for (let i = 0; i < appState.items.length; i++) {
		const item = appState.items[i];
		costSum += toSafeNumber(item.cost);
		sellingSum += computeSellingPrice(item);
		laborSum += toSafeNumber(item.labor);
	}
	const profitSum = sellingSum - costSum;
	const grandTotal = sellingSum + laborSum;
	const taxIncluded = Math.floor((grandTotal * 10) / 110);
	return {
		costSum: costSum,
		sellingSum: sellingSum,
		profitSum: profitSum,
		laborSum: laborSum,
		grandTotal: grandTotal,
		taxIncluded: taxIncluded
	};
}

function formatYen(num, showZero) {
	const n = Math.round(toSafeNumber(num));
	if (!showZero && n === 0) return ``;
	if (n < 0) {
		return `-¥${Math.abs(n).toLocaleString(`ja-JP`)}`;
	}
	return `¥${n.toLocaleString(`ja-JP`)}`;
}

function escapeHtml(str) {
	return String(str == null ? `` : str)
		.replace(/&/g, `&amp;`)
		.replace(/</g, `&lt;`)
		.replace(/>/g, `&gt;`)
		.replace(/"/g, `&quot;`)
		.replace(/'/g, `&#39;`);
}

function isItemBlank(item) {
	return (
		!String(item.name || ``).trim() &&
		!String(item.qty || ``).trim() &&
		toSafeNumber(item.cost) === 0 &&
		toSafeNumber(item.labor) === 0 &&
		!String(item.note || ``).trim() &&
		!item.bundleId
	);
}

/* ================================
		Build Consolidated Invoice Lines
================================ */
function buildInvoiceLines() {
	const bundleMap = new Map();
	for (let i = 0; i < appState.bundles.length; i++) {
		bundleMap.set(appState.bundles[i].id, appState.bundles[i]);
	}

	const lines = [];
	const emittedBundleIds = new Set();

	for (let i = 0; i < appState.items.length; i++) {
		const item = appState.items[i];
		if (isItemBlank(item)) continue;

		if (item.bundleId && bundleMap.has(item.bundleId)) {
			if (emittedBundleIds.has(item.bundleId)) continue;
			emittedBundleIds.add(item.bundleId);

			const bundle = bundleMap.get(item.bundleId);
			let bundleParts = 0;
			let bundleLabor = 0;
			const memberNotes = [];
			let memberCount = 0;

			for (let j = 0; j < appState.items.length; j++) {
				const member = appState.items[j];
				if (member.bundleId === bundle.id) {
					memberCount++;
					bundleParts += computeSellingPrice(member);
					bundleLabor += toSafeNumber(member.labor);
					const trimmedNote = String(member.note || ``).trim();
					if (trimmedNote) memberNotes.push(trimmedNote);
				}
			}

			lines.push({
				name: bundle.name,
				qty: `1式`,
				parts: bundleParts,
				labor: bundleLabor,
				note: memberNotes.join(`\n`),
				isBundled: true,
				memberCount: memberCount
			});
		} else {
			lines.push({
				name: item.name || ``,
				qty: item.qty || ``,
				parts: computeSellingPrice(item),
				labor: toSafeNumber(item.labor),
				note: item.note || ``,
				isBundled: false,
				memberCount: 1
			});
		}
	}
	return lines;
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
		Editor Table Rendering & Inputs
================================ */
function renderEditorTable() {
	const table = document.getElementById(`excel-table`);
	const tfoot = document.getElementById(`excel-table-foot`);
	if (!table || !tfoot) return;

	const oldBodies = table.querySelectorAll(`tbody.item-group`);
	for (let i = 0; i < oldBodies.length; i++) {
		oldBodies[i].remove();
	}

	const bundleMap = new Map();
	for (let i = 0; i < appState.bundles.length; i++) {
		bundleMap.set(appState.bundles[i].id, appState.bundles[i]);
	}

	const frag = document.createDocumentFragment();
	const globalM = toSafeNumber(appState.globalMargin);

	for (let idx = 0; idx < appState.items.length; idx++) {
		const item = appState.items[idx];
		const tbody = document.createElement(`tbody`);
		tbody.className = `item-group${selectedIds.has(item.id) ? ` is-selected` : ``}`;
		tbody.dataset.itemId = String(item.id);

		const selling = computeSellingPrice(item);
		const bundle = item.bundleId ? bundleMap.get(item.bundleId) : null;
		const isChecked = selectedIds.has(item.id);

		const subRowHtml = bundle
			? `
				<tr class="item-sub-row">
					<td colspan="3" class="subrow-bundle-cell">
						<span class="row-bundle-badge" title="一式まとめ: ${escapeHtml(bundle.name)}">
							<span class="row-bundle-name">${escapeHtml(bundle.name)}</span>
							<button type="button" class="bundle-unassign-btn" onclick="unassignItemFromBundle(${item.id})" title="この行の一式まとめを解除">解除</button>
						</span>
					</td>
					<td colspan="7" class="subrow-note-cell">
						<div class="subrow-note-wrap">
							<label class="subrow-note-label" for="note-input-${item.id}">備考欄:</label>
							<textarea
								id="note-input-${item.id}"
								rows="1"
								class="subrow-note-input cell-textarea"
								placeholder="顧客表示用の補足・作業内容など"
								onkeydown="handleTextFieldKeydown(event, this, ${item.id}, 'note')"
								oninput="autoResizeTextarea(this); updateItemField(${item.id}, 'note', this.value)"
							>${escapeHtml(item.note)}</textarea>
						</div>
					</td>
				</tr>
			`
			: `
				<tr class="item-sub-row">
					<td colspan="10" class="subrow-note-cell is-unbundled">
						<div class="subrow-note-wrap">
							<label class="subrow-note-label" for="note-input-${item.id}">備考欄:</label>
							<textarea
								id="note-input-${item.id}"
								rows="1"
								class="subrow-note-input cell-textarea"
								placeholder="顧客表示用の補足・作業内容など"
								onkeydown="handleTextFieldKeydown(event, this, ${item.id}, 'note')"
								oninput="autoResizeTextarea(this); updateItemField(${item.id}, 'note', this.value)"
							>${escapeHtml(item.note)}</textarea>
						</div>
					</td>
				</tr>
			`;

		tbody.innerHTML = `
			<tr class="item-main-row">
				<td class="cell-drag">
					<button
						type="button"
						class="drag-handle-btn"
						aria-label="行を並び替え（ドラッグまたは上下矢印キー）"
						title="ドラッグまたは↑↓キーで並び替え"
						onpointerdown="startRowDrag(event, ${item.id})"
						onkeydown="handleDragKeydown(event, ${item.id})"
					>
						<i data-lucide="grip-vertical" aria-hidden="true"></i>
					</button>
				</td>
				<td class="cell-check">
					<input
						type="checkbox"
						aria-label="No.${idx + 1}を選択"
						${isChecked ? `checked` : ``}
						onchange="toggleRowSelection(${item.id}, this.checked)"
					>
				</td>
				<td class="cell-no">${idx + 1}</td>
				<td>
					<textarea
						rows="1"
						class="cell-textarea"
						aria-label="品名・作業項目"
						placeholder="品名または作業内容を入力"
						onkeydown="handleTextFieldKeydown(event, this, ${item.id}, 'name')"
						oninput="autoResizeTextarea(this); updateItemField(${item.id}, 'name', this.value)"
					>${escapeHtml(item.name)}</textarea>
				</td>
				<td>
					<input
						type="text"
						class="cell-input is-center"
						aria-label="数量"
						value="${escapeHtml(item.qty)}"
						placeholder="1式"
						oninput="updateItemField(${item.id}, 'qty', this.value)"
					>
				</td>
				<td>
					<input
						type="number"
						class="cell-input is-num"
						aria-label="仕入れ価格"
						value="${item.cost === 0 || item.cost === `` ? `` : escapeHtml(item.cost)}"
						placeholder="0"
						min="0"
						step="1"
						oninput="updateItemField(${item.id}, 'cost', this.value)"
					>
				</td>
				<td>
					<input
						type="number"
						class="cell-input is-num"
						aria-label="個別利益率"
						value="${escapeHtml(item.marginOverride)}"
						placeholder="${escapeHtml(globalM)}"
						min="-99"
						max="500"
						step="0.5"
						oninput="updateItemField(${item.id}, 'marginOverride', this.value)"
					>
				</td>
				<td class="cell-selling-readonly" data-selling-cell="${item.id}">${selling > 0 ? formatYen(selling, false) : `—`}</td>
				<td>
					<input
						type="number"
						class="cell-input is-num"
						aria-label="作業・調整代"
						value="${item.labor === 0 || item.labor === `` ? `` : escapeHtml(item.labor)}"
						placeholder="0"
						min="0"
						step="1"
						oninput="updateItemField(${item.id}, 'labor', this.value)"
					>
				</td>
				<td class="is-center">
					<button type="button" class="cell-delete-btn" aria-label="行を削除" title="この行を削除" onclick="deleteRow(${item.id})">
						<i data-lucide="trash-2" aria-hidden="true"></i>
					</button>
				</td>
			</tr>
			${subRowHtml}
		`;
		frag.appendChild(tbody);
	}

	table.insertBefore(frag, tfoot);
	autoResizeAllTextareas();
	refreshIcons();
	updateSelectionUI();
}

function autoResizeTextarea(el) {
	if (!el) return;
	el.style.height = `auto`;
	el.style.height = `${Math.max(28, el.scrollHeight)}px`;
}

function autoResizeAllTextareas() {
	const areas = document.querySelectorAll(`textarea.cell-textarea`);
	for (let i = 0; i < areas.length; i++) {
		autoResizeTextarea(areas[i]);
	}
}

function handleTextFieldKeydown(event, el, itemId, field) {
	if (event.isComposing || event.keyCode === 229) return;
	if (event.key === `Enter` && !event.shiftKey) {
		event.preventDefault();
		const idx = appState.items.findIndex(function (it) { return it.id === itemId; });
		if (idx === -1) return;
		if (field === `name`) {
			const noteEl = document.getElementById(`note-input-${itemId}`);
			if (noteEl) noteEl.focus();
		} else if (idx < appState.items.length - 1) {
			const nextId = appState.items[idx + 1].id;
			const nextTb = document.querySelector(`tbody.item-group[data-item-id="${nextId}"] tr.item-main-row textarea.cell-textarea`);
			if (nextTb) nextTb.focus();
		} else {
			addRow(true);
		}
	}
}

function updateItemField(id, field, rawVal) {
	const item = appState.items.find(function (it) { return it.id === id; });
	if (!item) return;

	const idx = appState.items.indexOf(item);
	const wasLastRow = idx === appState.items.length - 1;
	const wasBlank = isItemBlank(item);

	if (field === `cost` || field === `labor`) {
		item[field] = rawVal === `` ? 0 : Math.max(0, toSafeNumber(rawVal));
	} else if (field === `marginOverride`) {
		item.marginOverride = rawVal === `` ? `` : rawVal;
	} else {
		item[field] = rawVal;
	}

	const sellingCell = document.querySelector(`[data-selling-cell="${id}"]`);
	if (sellingCell) {
		const selling = computeSellingPrice(item);
		sellingCell.textContent = selling > 0 ? formatYen(selling, false) : `—`;
	}

	if (wasLastRow && wasBlank && !isItemBlank(item)) {
		const newId = appState.nextItemId++;
		appState.items.push({
			id: newId,
			name: ``,
			qty: ``,
			cost: 0,
			marginOverride: ``,
			labor: 0,
			note: ``,
			bundleId: null
		});
		appendSingleRowToTable(appState.items[appState.items.length - 1], appState.items.length - 1);
	}

	renderBundlesManager();
	paginateAndRenderInvoice();
	scheduleSave();
}

function appendSingleRowToTable(item, idx) {
	const table = document.getElementById(`excel-table`);
	const tfoot = document.getElementById(`excel-table-foot`);
	if (!table || !tfoot) return;

	const globalM = toSafeNumber(appState.globalMargin);
	const tbody = document.createElement(`tbody`);
	tbody.className = `item-group`;
	tbody.dataset.itemId = String(item.id);
	tbody.innerHTML = `
		<tr class="item-main-row">
			<td class="cell-drag">
				<button type="button" class="drag-handle-btn" aria-label="行を並び替え（ドラッグまたは上下矢印キー）" title="ドラッグまたは↑↓キーで並び替え" onpointerdown="startRowDrag(event, ${item.id})" onkeydown="handleDragKeydown(event, ${item.id})">
					<i data-lucide="grip-vertical" aria-hidden="true"></i>
				</button>
			</td>
			<td class="cell-check">
				<input type="checkbox" aria-label="No.${idx + 1}を選択" onchange="toggleRowSelection(${item.id}, this.checked)">
			</td>
			<td class="cell-no">${idx + 1}</td>
			<td>
				<textarea rows="1" class="cell-textarea" aria-label="品名・作業項目" placeholder="品名または作業内容を入力" onkeydown="handleTextFieldKeydown(event, this, ${item.id}, 'name')" oninput="autoResizeTextarea(this); updateItemField(${item.id}, 'name', this.value)"></textarea>
			</td>
			<td>
				<input type="text" class="cell-input is-center" aria-label="数量" value="" placeholder="1式" oninput="updateItemField(${item.id}, 'qty', this.value)">
			</td>
			<td>
				<input type="number" class="cell-input is-num" aria-label="仕入れ価格" value="" placeholder="0" min="0" step="1" oninput="updateItemField(${item.id}, 'cost', this.value)">
			</td>
			<td>
				<input type="number" class="cell-input is-num" aria-label="個別利益率" value="" placeholder="${escapeHtml(globalM)}" min="-99" max="500" step="0.5" oninput="updateItemField(${item.id}, 'marginOverride', this.value)">
			</td>
			<td class="cell-selling-readonly" data-selling-cell="${item.id}">—</td>
			<td>
				<input type="number" class="cell-input is-num" aria-label="作業・調整代" value="" placeholder="0" min="0" step="1" oninput="updateItemField(${item.id}, 'labor', this.value)">
			</td>
			<td class="is-center">
				<button type="button" class="cell-delete-btn" aria-label="行を削除" title="この行を削除" onclick="deleteRow(${item.id})">
					<i data-lucide="trash-2" aria-hidden="true"></i>
				</button>
			</td>
		</tr>
		<tr class="item-sub-row">
			<td colspan="10" class="subrow-note-cell is-unbundled">
				<div class="subrow-note-wrap">
					<label class="subrow-note-label" for="note-input-${item.id}">備考欄:</label>
					<textarea id="note-input-${item.id}" rows="1" class="subrow-note-input cell-textarea" placeholder="顧客表示用の補足・作業内容など" onkeydown="handleTextFieldKeydown(event, this, ${item.id}, 'note')" oninput="autoResizeTextarea(this); updateItemField(${item.id}, 'note', this.value)"></textarea>
				</div>
			</td>
		</tr>
	`;
	table.insertBefore(tbody, tfoot);
	refreshIcons();
}

function addRow(focusNew) {
	const newId = appState.nextItemId++;
	appState.items.push({
		id: newId,
		name: ``,
		qty: `1式`,
		cost: 0,
		marginOverride: ``,
		labor: 0,
		note: ``,
		bundleId: null
	});
	renderAll();
	scheduleSave();
	const wrap = document.getElementById(`excel-table-wrap`);
	if (wrap) wrap.scrollTop = wrap.scrollHeight;
	if (focusNew) {
		const target = document.querySelector(`tbody.item-group[data-item-id="${newId}"] tr.item-main-row textarea.cell-textarea`);
		if (target) target.focus();
	}
}

function deleteRow(id) {
	selectedIds.delete(id);
	appState.items = appState.items.filter(function (it) { return it.id !== id; });
	if (appState.items.length === 0) {
		appState.items.push({
			id: appState.nextItemId++,
			name: ``,
			qty: ``,
			cost: 0,
			marginOverride: ``,
			labor: 0,
			note: ``,
			bundleId: null
		});
	}
	pruneEmptyBundles();
	renderAll();
	scheduleSave();
}

function updateGlobalMargin(val) {
	const parsed = Number(val);
	appState.globalMargin = Number.isFinite(parsed) ? parsed : 0;

	for (let i = 0; i < appState.items.length; i++) {
		const item = appState.items[i];
		const sellingCell = document.querySelector(`[data-selling-cell="${item.id}"]`);
		if (sellingCell) {
			const selling = computeSellingPrice(item);
			sellingCell.textContent = selling > 0 ? formatYen(selling, false) : `—`;
		}
		const tb = document.querySelector(`tbody.item-group[data-item-id="${item.id}"]`);
		if (tb) {
			const marginInput = tb.querySelector(`input[aria-label="個別利益率"]`);
			if (marginInput) marginInput.placeholder = String(appState.globalMargin);
		}
	}

	renderBundlesManager();
	paginateAndRenderInvoice();
	scheduleSave();
}

/* ================================
		Row Reordering (Drag & Keyboard)
================================ */
let dragState = null;

function startRowDrag(event, itemId) {
	if (event.button !== 0 && event.pointerType === `mouse`) return;
	event.preventDefault();
	const tb = document.querySelector(`tbody.item-group[data-item-id="${itemId}"]`);
	if (!tb) return;
	dragState = {
		itemId: itemId,
		targetId: null,
		position: `after`,
		sourceTb: tb
	};
	tb.classList.add(`is-dragging`);
	window.addEventListener(`pointermove`, onRowDragMove);
	window.addEventListener(`pointerup`, onRowDragEnd);
	window.addEventListener(`pointercancel`, onRowDragEnd);
}

function onRowDragMove(event) {
	if (!dragState) return;
	const bodies = Array.from(document.querySelectorAll(`#excel-table tbody.item-group`));
	clearDropIndicators(bodies);

	let closestTb = null;
	let closestDist = Infinity;
	let pos = `after`;

	for (let i = 0; i < bodies.length; i++) {
		const tb = bodies[i];
		const id = Number(tb.dataset.itemId);
		if (id === dragState.itemId) continue;
		const rect = tb.getBoundingClientRect();
		const midY = rect.top + rect.height / 2;
		const dist = Math.abs(event.clientY - midY);
		if (dist < closestDist) {
			closestDist = dist;
			closestTb = tb;
			pos = event.clientY < midY ? `before` : `after`;
		}
	}

	if (closestTb) {
		dragState.targetId = Number(closestTb.dataset.itemId);
		dragState.position = pos;
		closestTb.classList.add(pos === `before` ? `is-drop-before` : `is-drop-after`);
	}
}

function onRowDragEnd() {
	window.removeEventListener(`pointermove`, onRowDragMove);
	window.removeEventListener(`pointerup`, onRowDragEnd);
	window.removeEventListener(`pointercancel`, onRowDragEnd);
	if (!dragState) return;

	const bodies = Array.from(document.querySelectorAll(`#excel-table tbody.item-group`));
	clearDropIndicators(bodies);
	if (dragState.sourceTb) dragState.sourceTb.classList.remove(`is-dragging`);

	if (dragState.targetId != null && dragState.targetId !== dragState.itemId) {
		reorderItem(dragState.itemId, dragState.targetId, dragState.position);
	}
	dragState = null;
}

function clearDropIndicators(bodies) {
	for (let i = 0; i < bodies.length; i++) {
		bodies[i].classList.remove(`is-drop-before`, `is-drop-after`);
	}
}

function reorderItem(sourceId, targetId, position) {
	const fromIdx = appState.items.findIndex(function (it) { return it.id === sourceId; });
	if (fromIdx === -1) return;
	const moved = appState.items.splice(fromIdx, 1)[0];
	let toIdx = appState.items.findIndex(function (it) { return it.id === targetId; });
	if (toIdx === -1) {
		appState.items.splice(fromIdx, 0, moved);
		return;
	}
	if (position === `after`) toIdx += 1;
	appState.items.splice(toIdx, 0, moved);
	renderAll();
	scheduleSave();
}

function handleDragKeydown(event, itemId) {
	if (event.key !== `ArrowUp` && event.key !== `ArrowDown`) return;
	event.preventDefault();
	const idx = appState.items.findIndex(function (it) { return it.id === itemId; });
	if (idx === -1) return;
	const nextIdx = event.key === `ArrowUp` ? idx - 1 : idx + 1;
	if (nextIdx < 0 || nextIdx >= appState.items.length) return;
	const temp = appState.items[idx];
	appState.items[idx] = appState.items[nextIdx];
	appState.items[nextIdx] = temp;
	renderAll();
	scheduleSave();
	const btn = document.querySelector(`tbody.item-group[data-item-id="${itemId}"] .drag-handle-btn`);
	if (btn) btn.focus();
}

/* ================================
		Selection & Bundle Consolidation
================================ */
function toggleRowSelection(id, checked) {
	if (checked) selectedIds.add(id);
	else selectedIds.delete(id);
	const tb = document.querySelector(`tbody.item-group[data-item-id="${id}"]`);
	if (tb) tb.classList.toggle(`is-selected`, checked);
	updateSelectionUI();
}

function toggleSelectAll(checked) {
	selectedIds.clear();
	if (checked) {
		for (let i = 0; i < appState.items.length; i++) {
			selectedIds.add(appState.items[i].id);
		}
	}
	const bodies = document.querySelectorAll(`#excel-table tbody.item-group`);
	for (let i = 0; i < bodies.length; i++) {
		const id = Number(bodies[i].dataset.itemId);
		const on = selectedIds.has(id);
		bodies[i].classList.toggle(`is-selected`, on);
		const cb = bodies[i].querySelector(`.cell-check input[type="checkbox"]`);
		if (cb) cb.checked = on;
	}
	updateSelectionUI();
}

function updateSelectionUI() {
	const count = selectedIds.size;
	const counter = document.getElementById(`selection-counter`);
	const openBtn = document.getElementById(`open-bundle-btn`);
	const clearBtn = document.getElementById(`clear-selection-btn`);
	const selectAllCb = document.getElementById(`select-all-checkbox`);

	if (counter) counter.textContent = `${count}件選択中`;
	if (openBtn) openBtn.disabled = count === 0;
	if (clearBtn) clearBtn.hidden = count === 0;
	if (selectAllCb) {
		selectAllCb.checked = appState.items.length > 0 && count === appState.items.length;
		selectAllCb.indeterminate = count > 0 && count < appState.items.length;
	}
}

function openBundleCreator() {
	const panel = document.getElementById(`bundle-creator-panel`);
	const nameInput = document.getElementById(`new-bundle-name-input`);
	const err = document.getElementById(`bundle-creator-error`);
	if (err) err.textContent = ``;
	refreshExistingBundleDropdown();
	if (panel) panel.hidden = false;
	if (nameInput) {
		nameInput.value = ``;
		nameInput.focus();
	}
}

function closeBundleCreator() {
	const panel = document.getElementById(`bundle-creator-panel`);
	const err = document.getElementById(`bundle-creator-error`);
	if (panel) panel.hidden = true;
	if (err) err.textContent = ``;
}

function refreshExistingBundleDropdown() {
	const wrap = document.getElementById(`existing-bundle-select-wrap`);
	const select = document.getElementById(`existing-bundle-select`);
	if (!wrap || !select) return;

	if (appState.bundles.length === 0) {
		wrap.hidden = true;
		select.innerHTML = `<option value="">-- 選択してください --</option>`;
		return;
	}
	wrap.hidden = false;
	let html = `<option value="">-- 選択してください --</option>`;
	for (let i = 0; i < appState.bundles.length; i++) {
		const b = appState.bundles[i];
		html += `<option value="${b.id}">${escapeHtml(b.name)}</option>`;
	}
	select.innerHTML = html;
}

function applyBundleSelection() {
	const nameInput = document.getElementById(`new-bundle-name-input`);
	const existingSelect = document.getElementById(`existing-bundle-select`);
	const err = document.getElementById(`bundle-creator-error`);

	if (selectedIds.size === 0) {
		if (err) err.textContent = `一式化する行を選択してください。`;
		return;
	}

	const newName = nameInput ? nameInput.value.trim() : ``;
	const existingId = existingSelect && existingSelect.value ? Number(existingSelect.value) : null;
	let targetBundleId = null;

	if (newName) {
		const newId = appState.nextBundleId++;
		appState.bundles.push({ id: newId, name: newName });
		targetBundleId = newId;
	} else if (existingId) {
		targetBundleId = existingId;
	} else {
		if (err) err.textContent = `新しいまとめ名を入力するか、既存グループを選択してください。`;
		return;
	}

	for (let i = 0; i < appState.items.length; i++) {
		if (selectedIds.has(appState.items[i].id)) {
			appState.items[i].bundleId = targetBundleId;
		}
	}

	selectedIds.clear();
	closeBundleCreator();
	bundlesAccordionOpen = true;
	renderAll();
	scheduleSave();
}

function unassignItemFromBundle(itemId) {
	const item = appState.items.find(function (it) { return it.id === itemId; });
	if (!item) return;
	item.bundleId = null;
	pruneEmptyBundles();
	renderAll();
	scheduleSave();
}

function renameBundle(bundleId, newName) {
	const bundle = appState.bundles.find(function (b) { return b.id === bundleId; });
	if (!bundle) return;
	bundle.name = newName;
	paginateAndRenderInvoice();
	updateBundlesSummaryPreview();
	scheduleSave();
}

function dissolveBundle(bundleId) {
	for (let i = 0; i < appState.items.length; i++) {
		if (appState.items[i].bundleId === bundleId) {
			appState.items[i].bundleId = null;
		}
	}
	appState.bundles = appState.bundles.filter(function (b) { return b.id !== bundleId; });
	renderAll();
	scheduleSave();
}

function pruneEmptyBundles() {
	const activeIds = new Set();
	for (let i = 0; i < appState.items.length; i++) {
		if (appState.items[i].bundleId) activeIds.add(appState.items[i].bundleId);
	}
	appState.bundles = appState.bundles.filter(function (b) { return activeIds.has(b.id); });
}

function toggleBundlesAccordion() {
	bundlesAccordionOpen = !bundlesAccordionOpen;
	syncBundlesAccordionUI();
}

function syncBundlesAccordionUI() {
	const btn = document.getElementById(`bundles-accordion-btn`);
	const body = document.getElementById(`bundles-accordion-body`);
	const hint = document.getElementById(`bundles-accordion-hint`);
	if (btn) btn.setAttribute(`aria-expanded`, bundlesAccordionOpen ? `true` : `false`);
	if (body) body.hidden = !bundlesAccordionOpen;
	if (hint) hint.textContent = bundlesAccordionOpen ? `閉じる` : `開いて編集`;
}

function updateBundlesSummaryPreview() {
	const previewEl = document.getElementById(`bundles-summary-preview`);
	if (!previewEl) return;
	if (appState.bundles.length === 0) {
		previewEl.textContent = ``;
		return;
	}
	previewEl.textContent = appState.bundles.map(function (b) { return b.name; }).join(` ／ `);
}

function renderBundlesManager() {
	const mgr = document.getElementById(`bundles-manager`);
	const countTag = document.getElementById(`bundles-count-tag`);
	const list = document.getElementById(`bundle-chips-list`);
	if (!mgr || !list) return;

	if (appState.bundles.length === 0) {
		mgr.hidden = true;
		list.innerHTML = ``;
		return;
	}

	mgr.hidden = false;
	if (countTag) countTag.textContent = `${appState.bundles.length}組`;
	updateBundlesSummaryPreview();
	syncBundlesAccordionUI();

	let html = ``;
	for (let i = 0; i < appState.bundles.length; i++) {
		const b = appState.bundles[i];
		let count = 0;
		let parts = 0;
		let labor = 0;
		for (let j = 0; j < appState.items.length; j++) {
			const it = appState.items[j];
			if (it.bundleId === b.id) {
				count++;
				parts += computeSellingPrice(it);
				labor += toSafeNumber(it.labor);
			}
		}
		html += `
			<div class="bundle-chip-card">
				<div class="bundle-chip-left">
					<input
						type="text"
						class="bundle-rename-input"
						aria-label="一式まとめ名"
						value="${escapeHtml(b.name)}"
						oninput="renameBundle(${b.id}, this.value)"
					>
					<span class="bundle-stats">${count}件 · 部品 ${formatYen(parts, true)} · 作業 ${formatYen(labor, true)}</span>
				</div>
				<button type="button" class="btn btn-ghost btn-sm" onclick="dissolveBundle(${b.id})">
					<span>一式解除</span>
				</button>
			</div>
		`;
	}
	list.innerHTML = html;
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
		'meta-subject': appState.meta.subject,
		'meta-issue-date': appState.meta.issueDate,
		'meta-due-date': appState.meta.dueDate,
		'meta-invoice-no': appState.meta.invoiceNo,
		'meta-issuer-name': appState.meta.issuerName,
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
}

function syncMetaStateFromModalInputs() {
	const fieldMap = {
		'meta-client-name': `clientName`,
		'meta-client-honorific': `honorific`,
		'meta-subject': `subject`,
		'meta-issue-date': `issueDate`,
		'meta-due-date': `dueDate`,
		'meta-invoice-no': `invoiceNo`,
		'meta-issuer-name': `issuerName`,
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

function printInvoice() {
	window.print();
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

	selectedIds.clear();
	appState = createFreshState();
	syncFormControlsFromState();
	renderAll();
	saveStateNow();
}

/* ================================
		State Persistence (notebookAppApi)
================================ */
function setSaveStatus(text, isSaved, isSaving) {
	const pill = document.getElementById(`save-status-pill`);
	if (!pill) return;
	pill.textContent = text;
	pill.classList.toggle(`is-saved`, Boolean(isSaved));
	pill.classList.toggle(`is-saving`, Boolean(isSaving));
}

function scheduleSave() {
	setSaveStatus(`編集中…`, false, true);
	clearTimeout(saveTimer);
	saveTimer = setTimeout(saveStateNow, 350);
}

async function saveStateNow() {
	if (window.notebookAppApi && typeof window.notebookAppApi.setAppState === `function`) {
		try {
			await window.notebookAppApi.setAppState(appState);
			setSaveStatus(`保存済み`, true, false);
		} catch (err) {
			setSaveStatus(`一時保存（ローカル）`, false, false);
		}
	} else {
		setSaveStatus(`準備完了`, true, false);
	}
}

function hydrateSavedState(saved) {
	const fresh = createFreshState();
	if (!saved || typeof saved !== `object`) return fresh;

	if (typeof saved.globalMargin === `number` && Number.isFinite(saved.globalMargin)) {
		fresh.globalMargin = saved.globalMargin;
	}
	if (typeof saved.pad25Rows === `boolean`) fresh.pad25Rows = saved.pad25Rows;
	if (typeof saved.showBundleBadgePreview === `boolean`) fresh.showBundleBadgePreview = saved.showBundleBadgePreview;
	if (saved.paperSize === `B5` || saved.paperSize === `A4`) fresh.paperSize = saved.paperSize;
	if (saved.previewFitMode === `width` || saved.previewFitMode === `fit`) fresh.previewFitMode = saved.previewFitMode;
	if (typeof saved.activePage === `number` && saved.activePage >= 0) fresh.activePage = saved.activePage;

	if (saved.meta && typeof saved.meta === `object`) {
		fresh.meta = Object.assign({}, DEFAULT_META, saved.meta);
	}

	if (Array.isArray(saved.items) && saved.items.length > 0) {
		fresh.items = saved.items.map(function (it, i) {
			return {
				id: typeof it.id === `number` ? it.id : i + 1,
				name: String(it.name || ``),
				qty: String(it.qty || ``),
				cost: toSafeNumber(it.cost),
				marginOverride: it.marginOverride === `` || it.marginOverride == null ? `` : String(it.marginOverride),
				labor: toSafeNumber(it.labor),
				note: String(it.note || ``),
				bundleId: it.bundleId || null
			};
		});
	}

	if (Array.isArray(saved.bundles)) {
		fresh.bundles = saved.bundles.map(function (b) {
			return { id: Number(b.id), name: String(b.name || ``) };
		});
	}

	if (typeof saved.nextItemId === `number` && saved.nextItemId > 0) fresh.nextItemId = saved.nextItemId;
	if (typeof saved.nextBundleId === `number` && saved.nextBundleId > 0) fresh.nextBundleId = saved.nextBundleId;

	return fresh;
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
	if (window.notebookAppApi && typeof window.notebookAppApi.getAppState === `function`) {
		try {
			const saved = await window.notebookAppApi.getAppState();
			if (saved) {
				appState = hydrateSavedState(saved);
				setSaveStatus(`前回のデータを復元`, true, false);
			} else {
				setSaveStatus(`初期データ読込済`, true, false);
			}
		} catch (err) {
			setSaveStatus(`準備完了`, true, false);
		}
	} else {
		setSaveStatus(`準備完了`, true, false);
	}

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