const EMPTY_INVOICE_META = Object.freeze({
	clientName: ``,
	honorific: ``,
	customerId: ``,
	clientPostalCode: ``,
	clientAddress: ``,
	clientPhone: ``,
	clientContactPerson: ``,
	subject: ``,
	issueDate: ``,
	dueDate: ``,
	invoiceNo: ``,
	issuerSourceId: ``,
	issuerLogo: ``,
	issuerSeal: ``,
	issuerSealDisplayWidth: ``,
	issuerName: ``,
	representative: ``,
	postalCode: ``,
	regNo: ``,
	address: ``,
	phone: ``,
	bankInfo: ``,
	bankHolder: ``,
	issuerBankAccountId: ``,
	notes: ``
});

function toSafeNumber(val) {
	const n = Number(val);
	return Number.isFinite(n) ? n : 0;
}

function createEmptyInvoiceState() {
	return {
		globalMargin: 10,
		pad25Rows: true,
		showBundleBadgePreview: false,
		paperSize: `A4`,
		previewFitMode: `fit`,
		activePage: 0,
		meta: { ...EMPTY_INVOICE_META },
		items: [],
		bundles: [],
		nextItemId: 1,
		nextBundleId: 1
	};
}

function cloneStateValue(value) {
	if (Array.isArray(value)) {
		return value.map(cloneStateValue);
	}
	if (value && typeof value === `object`) {
		return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, cloneStateValue(entry)]));
	}
	return value;
}

function createInvoiceRestoreState() {
	const state = createEmptyInvoiceState();
	state.meta.issuerLogo = null;
	state.meta.issuerSeal = null;
	state.meta.issuerSealDisplayWidth = 32;
	state.headerItemLabel = ``;
	state.headerWorkLabel = ``;
	return state;
}

function isSavedInvoiceObject(value) {
	return value !== null && typeof value === `object` && !Array.isArray(value);

}

function isInvoiceEntryId(value) {
	return Number.isSafeInteger(value) && value > 0;
}

function collectSavedInvoiceIds(entries, label) {
	const ids = new Set();
	let maxId = 0;
	for (const [index, entry] of entries.entries()) {
		if (!isSavedInvoiceObject(entry) || !isInvoiceEntryId(entry.id)) {
			throw new Error(`${label}${index + 1}件目のIDが不正です。`);
		}
		if (ids.has(entry.id)) throw new Error(`${label}のID ${entry.id} が重複しています。`);
		ids.add(entry.id);
		maxId = Math.max(maxId, entry.id);
	}
	if (!isInvoiceEntryId(maxId + 1)) throw new Error(`${label}の次のIDを採番できません。`);
	return { ids, maxId };
}

function hydrateSavedState(saved) {
	if (!isSavedInvoiceObject(saved)) throw new Error(`請求書データの形式が不正です。`);
	if (!Array.isArray(saved.items)) throw new Error(`請求書の明細データがないか、形式が不正です。`);
	if (saved.bundles !== undefined && !Array.isArray(saved.bundles)) {
		throw new Error(`セット項目データの形式が不正です。`);
	}
	if (saved.meta !== undefined && !isSavedInvoiceObject(saved.meta)) {
		throw new Error(`請求書情報の形式が不正です。`);
	}

	const bundles = saved.bundles ?? [];
	const itemIds = collectSavedInvoiceIds(saved.items, `明細`);
	const bundleIds = collectSavedInvoiceIds(bundles, `セット項目`);
	const state = createInvoiceRestoreState();
	if (Number.isFinite(saved.globalMargin)) state.globalMargin = saved.globalMargin;
	if (typeof saved.pad25Rows === `boolean`) state.pad25Rows = saved.pad25Rows;
	if (typeof saved.showBundleBadgePreview === `boolean`) state.showBundleBadgePreview = saved.showBundleBadgePreview;
	if (saved.paperSize === `B5` || saved.paperSize === `A4`) state.paperSize = saved.paperSize;
	if (typeof saved.headerItemLabel === `string`) state.headerItemLabel = saved.headerItemLabel;
	if (typeof saved.headerWorkLabel === `string`) state.headerWorkLabel = saved.headerWorkLabel;
	if (saved.meta) state.meta = { ...state.meta, ...cloneStateValue(saved.meta) };

	state.items = saved.items.map(function (it) {
		const bundleId = it.bundleId ?? null;
		if (bundleId !== null && !bundleIds.ids.has(bundleId)) {
			throw new Error(`明細ID ${it.id} のセット項目への参照が不正です。`);
		}
		return {
			id: it.id,
			name: String(it.name ?? ``),
			qty: String(it.qty ?? ``),
			cost: toSafeNumber(it.cost),
			marginOverride: it.marginOverride == null ? `` : String(it.marginOverride),
			labor: toSafeNumber(it.labor),
			note: String(it.note ?? ``),
			bundleId
		};
	});
	state.bundles = bundles.map(b => ({ id: b.id, name: String(b.name ?? ``) }));
	state.nextItemId = isInvoiceEntryId(saved.nextItemId) && saved.nextItemId > itemIds.maxId ? saved.nextItemId : itemIds.maxId + 1;
	state.nextBundleId = isInvoiceEntryId(saved.nextBundleId) && saved.nextBundleId > bundleIds.maxId ? saved.nextBundleId : bundleIds.maxId + 1;
	return state;
}

if (typeof module !== `undefined` && module.exports) {
	module.exports = { EMPTY_INVOICE_META, toSafeNumber, isInvoiceEntryId, hydrateSavedState };
}
