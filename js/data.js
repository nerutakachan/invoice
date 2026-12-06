/* Default Source Data (AE86修理費用22再) */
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

/* Application State */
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
