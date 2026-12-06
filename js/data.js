
    const DEFAULT_META = {
      clientName: `[貴社名・お客様名]`,
      invoiceDate: `2026年11月 日`,
      invoiceNo: ``,
      issuerName: `藤原　隆`,
      regNo: ``,
      address: `愛知県北設楽郡設楽町田口字小木山10-10`,
      phone: `090-5603-5528`,
      bankInfo: `蒲郡信用金庫 新城支店 普通 0032792`,
      accountName: `フジワラ　タカシ`,
      notes: `お支払い期日： 2027年1月末日\n振込手数料は料金込みでも問題ありません。`
    };

    const DEFAULT_ITEMS = [
      { id: 1, name: `スタータリレー追加`, qty: `1式`, cost: 2788, labor: 5000, note: `` },
      { id: 2, name: `スパークプラグ（4本）`, qty: `1式`, cost: 7029, labor: 2000, note: `` },
      { id: 3, name: `燃料ポンプ`, qty: `1個`, cost: 8000, labor: 10000, note: `` },
      { id: 4, name: `ディストリビューター遮熱板製作`, qty: `1個`, cost: 1329, labor: 3000, note: `` },
      { id: 5, name: `イグナイター`, qty: `1個`, cost: 6440, labor: 0, note: `イグニッションコイルと同時作業` },
      { id: 6, name: `イグニッションコイル`, qty: `1個`, cost: 12061, labor: 3000, note: `` },
      { id: 7, name: `ディストリビューター`, qty: `1個`, cost: 25110, labor: 4000, note: `点火タイミング調整込み` },
      { id: 8, name: `ECU（エンジンコンピュータ）`, qty: `1個`, cost: 9710, labor: 0, note: `` },
      { id: 9, name: `ISCV分解・調整`, qty: `1式`, cost: 0, labor: 6000, note: `` },
      { id: 10, name: `エキゾースト側カム調整`, qty: `1式`, cost: 0, labor: 10000, note: `` },
      { id: 11, name: `タイロッド`, qty: `1式`, cost: 20740, labor: 6000, note: `` },
      { id: 12, name: `ホース類（バキュームホース関連）`, qty: `1式`, cost: 917, labor: 0, note: `` },
      { id: 13, name: `サーモスタット`, qty: `1個`, cost: 0, labor: 5000, note: `` },
      { id: 14, name: `ラジエーターキャップ`, qty: `1個`, cost: 0, labor: 0, note: `` },
      { id: 15, name: `クーラント`, qty: `1本`, cost: 1519, labor: 0, note: `サーモスタット交換に含む` },
      { id: 16, name: `ウォーターバイパスホース`, qty: `1個`, cost: 868, labor: 0, note: `サーモスタット交換に含む` }
    ];

    let appState = {
      marginRate: 10,
      taxMode: `inclusive`,
      padRows25: true,
      workspaceMode: `split`,
      meta: cloneObj(DEFAULT_META),
      items: cloneItems(DEFAULT_ITEMS)
    };

    let nextId = 17;
    let saveTimer = null;
