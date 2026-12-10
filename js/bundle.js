let bundlesAccordionOpen = false;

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
		Bundle Consolidation
================================ */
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
