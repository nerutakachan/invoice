/* ================================
		CSV Export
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
