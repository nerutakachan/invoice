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

let appState = createFreshState();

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

function createEmptyInvoiceState() {
	return {
		globalMargin: 10,
		pad25Rows: true,
		showBundleBadgePreview: false,
		paperSize: `A4`,
		previewFitMode: `fit`,
		activePage: 0,
		meta: Object.fromEntries(Object.keys(DEFAULT_META).map(key => [key, ``])),
		items: [],
		bundles: [],
		nextItemId: 1,
		nextBundleId: 1
	};
}

function createFreshState() {
	const state = createEmptyInvoiceState();
	state.meta = { ...DEFAULT_META };
	state.items = cloneItems(DEFAULT_ITEMS);
	state.nextItemId = 17;
	return state;
}

function createNewInvoiceState() {
	const state = createEmptyInvoiceState();
	const issueDate = new Date();
	state.meta.issueDate = `${issueDate.getFullYear()}年${issueDate.getMonth() + 1}月${issueDate.getDate()}日`;
	state.headerItemLabel = ``;
	state.headerWorkLabel = ``;
	return state;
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

function cloneInvoiceState(state) {
	const copy = cloneStateValue(state);
	delete copy.previewFitMode;
	delete copy.activePage;
	delete copy.showBundleBadgePreview;
	return copy;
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
