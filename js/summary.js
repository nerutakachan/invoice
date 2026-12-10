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
