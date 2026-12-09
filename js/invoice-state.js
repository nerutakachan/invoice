function createNewInvoiceState() {
	const state = createFreshState();
	const issueDate = new Date();
	const blankMeta = Object.assign({}, DEFAULT_META);

	Object.keys(blankMeta).forEach(function (key) {
		blankMeta[key] = ``;
	});
	blankMeta.issueDate = `${issueDate.getFullYear()}年${issueDate.getMonth() + 1}月${issueDate.getDate()}日`;

	state.meta = blankMeta;
	state.items = [];
	state.bundles = [];
	state.nextItemId = 1;
	state.nextBundleId = 1;
	state.headerItemLabel = ``;
	state.headerWorkLabel = ``;
	return state;
}

function cloneStateValue(value) {
	if (Array.isArray(value)) {
		return value.map(cloneStateValue);
	}
	if (value && typeof value === `object`) {
		const copy = {};
		Object.keys(value).forEach(function (key) {
			copy[key] = cloneStateValue(value[key]);
		});
		return copy;
	}
	return value;
}

function cloneInvoiceState(state) {
	const copy = cloneStateValue(state);
	delete copy.previewFitMode;
	delete copy.activePage;
	delete copy.showBundleBadgePreview;
	return copy;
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

	if (saved.meta && typeof saved.meta === `object`) {
		fresh.meta = Object.assign({}, DEFAULT_META, saved.meta);
	}

	if (Array.isArray(saved.items)) {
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

	if (typeof saved.headerItemLabel === `string`) fresh.headerItemLabel = saved.headerItemLabel;
	if (typeof saved.headerWorkLabel === `string`) fresh.headerWorkLabel = saved.headerWorkLabel;

	if (Array.isArray(saved.bundles)) {
		fresh.bundles = saved.bundles.map(function (b) {
			return { id: Number(b.id), name: String(b.name || ``) };
		});
	}

	if (typeof saved.nextItemId === `number` && saved.nextItemId > 0) fresh.nextItemId = saved.nextItemId;
	if (typeof saved.nextBundleId === `number` && saved.nextBundleId > 0) fresh.nextBundleId = saved.nextBundleId;

	return fresh;
}
