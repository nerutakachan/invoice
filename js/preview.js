    function renderSummaryAndPreview() {
      const totals = computeTotals();

      // KPI Tiles
      setText(`kpi-grand-total`, formatYen(totals.grandTotal));
      setText(`kpi-tax-label`, appState.taxMode === `exclusive` ? `外税消費税（10%）` : `内消費税（10%）`);
      setText(`kpi-tax-amount`, formatYen(totals.tax));
      setText(`kpi-parts-total`, formatYen(totals.totalParts));
      setText(`kpi-cost-total`, formatYen(totals.totalCost));
      setText(`kpi-profit-total`, formatYen(totals.totalProfit));
      setText(`kpi-margin-rate`, `${appState.marginRate}%`);
      setText(`kpi-labor-total`, formatYen(totals.totalLabor));
      setText(`kpi-item-count`, `${appState.items.length}件`);

      // Table footer
      setText(`tfoot-cost`, formatYen(totals.totalCost));
      setText(`tfoot-parts`, formatYen(totals.totalParts));
      setText(`tfoot-profit`, formatYen(totals.totalProfit));
      setText(`tfoot-labor`, formatYen(totals.totalLabor));

      // Invoice metadata
      setText(`inv-view-client`, appState.meta.clientName || `[貴社名・お客様名]`);
      setText(`inv-view-date`, appState.meta.invoiceDate || ``);
      setText(`inv-view-invno`, appState.meta.invoiceNo || ``);
      setText(`inv-view-issuer`, appState.meta.issuerName || ``);
      setText(`inv-view-regno`, appState.meta.regNo || ``);
      setText(`inv-view-address`, appState.meta.address || ``);
      setText(`inv-view-phone`, appState.meta.phone || ``);
      setText(`inv-view-bank`, appState.meta.bankInfo || ``);
      setText(`inv-view-account`, appState.meta.accountName || ``);
      setText(`inv-view-notes`, appState.meta.notes || ``);

      // Invoice totals
      setText(`inv-view-grand-top`, formatYen(totals.grandTotal));
      setText(`inv-view-parts-total`, formatYen(totals.totalParts));
      setText(`inv-view-labor-total`, formatYen(totals.totalLabor));
      setText(`inv-view-tax-total`, formatYen(totals.tax));
      setText(`inv-view-grand-bottom`, formatYen(totals.grandTotal));

      const subtotalRow = document.getElementById(`inv-row-subtotal`);
      if (subtotalRow) {
        if (appState.taxMode === `exclusive`) {
          subtotalRow.style.display = `table-row`;
          setText(`inv-view-subtotal`, formatYen(totals.subtotal));
          setText(`inv-view-tax-label`, `消費税（10%外税）`);
        } else {
          subtotalRow.style.display = `none`;
          setText(`inv-view-tax-label`, `消費税（10%）`);
        }
      }

      // Invoice items table
      const invTbody = document.getElementById(`inv-items-tbody`);
      if (!invTbody) return;

      const minRows = appState.padRows25 ? 25 : Math.max(appState.items.length, 1);
      const totalRows = Math.max(appState.items.length, minRows);
      let rowsHtml = ``;

      for (let i = 0; i < totalRows; i++) {
        if (i < appState.items.length) {
          const item = appState.items[i];
          const calc = computeRow(item, appState.marginRate);
          const partsStr = calc.selling > 0 ? formatYen(calc.selling) : ``;
          const laborStr = calc.labor > 0 ? formatYen(calc.labor) : ``;
          rowsHtml += `<tr>
            <td class="inv-col-no">${i + 1}</td>
            <td class="inv-col-name">${escapeHtml(item.name)}</td>
            <td class="inv-col-qty">${escapeHtml(item.qty)}</td>
            <td class="inv-col-parts">${partsStr}</td>
            <td class="inv-col-labor">${laborStr}</td>
            <td class="inv-col-note">${escapeHtml(item.note)}</td>
          </tr>`;
        } else {
          rowsHtml += `<tr>
            <td class="inv-col-no">${i + 1}</td>
            <td class="inv-col-name"></td>
            <td class="inv-col-qty"></td>
            <td class="inv-col-parts"></td>
            <td class="inv-col-labor"></td>
            <td class="inv-col-note"></td>
          </tr>`;
        }
      }
      invTbody.innerHTML = rowsHtml;
    }

    function renderEditorTable() {

    function printInvoice() {
      hideFeedback();
      window.print();
    }

    function exportCsv() {
      const totals = computeTotals();
      const lines = [];
      lines.push([`No.`, `品名・作業項目`, `数量`, `仕入れ価格`, `販売予定価格（部品代）`, `利益額（参考）`, `作業・調整代`, `備考`].join(`,`));

      for (let i = 0; i < appState.items.length; i++) {
        const item = appState.items[i];
        const calc = computeRow(item, appState.marginRate);
        const row = [
          i + 1,
          csvCell(item.name),
          csvCell(item.qty),
          calc.cost,
          calc.selling,
          calc.profit,
          calc.labor,
          csvCell(item.note)
        ];
        lines.push(row.join(`,`));
      }

      lines.push(``);
      lines.push(`部品代計,${totals.totalParts}`);
      lines.push(`作業代計,${totals.totalLabor}`);
      lines.push(`消費税(10%),${totals.tax}`);
      lines.push(`ご請求金額(税込),${totals.grandTotal}`);

      const bom = `\uFEFF`;
      const csvContent = bom + lines.join(`\n`);

      if (window.notebookAppApi && typeof window.notebookAppApi.triggerFileDownload === `function`) {
        window.notebookAppApi.triggerFileDownload({
          content: csvContent,
          contentType: `text/csv`,
          encoding: `UTF-8`,
          filename: `AE86修理費用_請求書.csv`
        });
        showFeedback(`CSVファイル（AE86修理費用_請求書.csv）をダウンロードしました。`);
      } else {
        showFeedback(`CSVダウンロードAPIが利用できない環境です。`, `warning`);
      }
    }

    function csvCell(val) {
      const str = String(val == null ? `` : val).replace(/"/g, `""`);
      return `"${str}"`;
    }
