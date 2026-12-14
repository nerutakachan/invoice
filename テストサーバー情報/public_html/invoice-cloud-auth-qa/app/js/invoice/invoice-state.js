/* ================================
		Default Source Data (AE86修理費用)
================================ */
const DEFAULT_META = {
	...EMPTY_INVOICE_META,
	clientName: `藤原 拓海`,
	honorific: `様`,
	subject: `AE86修理費用請求書`,
	issueDate: `2026年11月 日`,
	dueDate: `2027年1月末日`,
	issuerLogo: null,
	issuerSeal: null,
	issuerSealDisplayWidth: 32,
	issuerName: `藤原　隆`,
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

function cloneInvoiceState(state) {
	const copy = cloneStateValue(state);
	delete copy.previewFitMode;
	delete copy.activePage;
	delete copy.showBundleBadgePreview;
	return copy;
}
