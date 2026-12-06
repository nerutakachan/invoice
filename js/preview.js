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

function buildPageHeaderHtml(pageIndex, totalPages, totals) {
  const m = appState.meta;
  const pageNum = pageIndex + 1;
  const pageBadge = totalPages > 1 ? `<span class="doc-page-pill">${pageNum} / ${totalPages} ページ</span>` : ``;
  const subjectTrimmed = String(m.subject || ``).trim();
  const subjectHtml = subjectTrimmed ? `<p class="doc-subject-line">件名：${escapeHtml(subjectTrimmed)}</p>` : ``;

  if (pageIndex === 0) {
    return `
      <div class="doc-header-block">
        <div class="doc-title-row">
          <h2 class="doc-title">御請求書</h2>
          ${pageBadge}
        </div>
        <div class="doc-top-grid">
          <div>
            <div class="doc-client-name">
              <span>${escapeHtml(m.clientName || `　`)}</span>
              <span>${escapeHtml(m.honorific || `様`)}</span>
            </div>
            ${subjectHtml}
            <p class="doc-greeting">下記の通りご請求申し上げます。</p>
            <div class="doc-amount-box">
              <span class="doc-amount-label">ご請求金額（税込）</span>
              <span class="doc-amount-value">${formatYen(totals.grandTotal, true)}</span>
            </div>
          </div>
          <table class="doc-issuer-table">
            <tbody>
              <tr><th>請求日:</th><td>${escapeHtml(m.issueDate)}</td></tr>
              <tr><th>請求番号:</th><td>${escapeHtml(m.invoiceNo)}</td></tr>
              <tr><th>発行者:</th><td>${escapeHtml(m.issuerName)}</td></tr>
              <tr><th>登録番号:</th><td>${escapeHtml(m.regNo)}</td></tr>
              <tr><th>連絡先:</th><td>${escapeHtml(m.address)}</td></tr>
              <tr><th>電話番号:</th><td>${escapeHtml(m.phone)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  return `
    <div class="doc-cont-header">
      <h2 class="doc-cont-title">御請求書（明細続き）</h2>
      <div class="doc-cont-meta">
        <span>${escapeHtml(m.clientName)} ${escapeHtml(m.honorific)}</span>
        ${subjectTrimmed ? `<span>件名: ${escapeHtml(subjectTrimmed)}</span>` : ``}
        ${m.invoiceNo ? `<span>請求番号: ${escapeHtml(m.invoiceNo)}</span>` : ``}
        <span>請求日: ${escapeHtml(m.issueDate)}</span>
        <span>${pageNum} / ${totalPages} ページ</span>
      </div>
    </div>
  `;
}

function buildCombinedNotesText() {
  const m = appState.meta;
  const parts = [];
  const dueTrimmed = String(m.dueDate || ``).trim();
  if (dueTrimmed) {
    parts.push(`お支払い期日： ${dueTrimmed}`);
  }
  const notesTrimmed = String(m.notes || ``).trim();
  if (notesTrimmed) {
    parts.push(notesTrimmed);
  }
  return parts.join(`\n`);
}

function buildUniformFooterHtml(pageNum, totalPages, totals, minHeightPx) {
  const m = appState.meta;
  const heightStyle = minHeightPx > 0 ? ` style="min-height: ${minHeightPx}px;"` : ``;
  const combinedNotes = buildCombinedNotesText();

  return `
    <footer class="doc-footer"${heightStyle}>
      <div class="doc-bottom-grid">
        <div class="doc-bank-box">
          <p class="doc-bank-title">【お振込先】</p>
          <table class="doc-bank-table">
            <tbody>
              <tr><th>金融機関:</th><td>${escapeHtml(m.bankInfo)}</td></tr>
              <tr><th>口座名義:</th><td>${escapeHtml(m.bankHolder)}</td></tr>
            </tbody>
          </table>
        </div>
        <table class="doc-summary-table">
          <tbody>
            <tr><th>部品代計</th><td>${formatYen(totals.sellingSum, true)}</td></tr>
            <tr><th>作業代計</th><td>${formatYen(totals.laborSum, true)}</td></tr>
            <tr><th>消費税（10%）</th><td>${formatYen(totals.taxIncluded, true)}</td></tr>
            <tr class="is-total"><th>合計金額</th><td>${formatYen(totals.grandTotal, true)}</td></tr>
          </tbody>
        </table>
      </div>
      <div class="doc-notes-box">
        <p class="doc-notes-title">【備考・特記事項】</p>
        <p class="doc-notes-body">${escapeHtml(combinedNotes)}</p>
      </div>
      <div class="doc-page-bar">
        <span>${escapeHtml(m.issuerName)}${m.invoiceNo ? ` ／ 請求番号 ${escapeHtml(m.invoiceNo)}` : ``}</span>
        <span>${pageNum} / ${totalPages} ページ</span>
      </div>
    </footer>
  `;
}

function buildInvoiceRowHtml(rowNo, line) {
  const bundleBadge =
    line.isBundled && appState.showBundleBadgePreview
      ? `<span class="doc-bundle-tag">一式化(${line.memberCount}点)</span>`
      : ``;
  const partsText = line.parts > 0 ? formatYen(line.parts, false) : ``;
  const laborText = line.labor > 0 ? formatYen(line.labor, false) : ``;

  return `
    <tr>
      <td class="doc-cell-no">${rowNo}</td>
      <td class="doc-cell-name">${escapeHtml(line.name)}</td>
      <td class="doc-cell-qty">${escapeHtml(line.qty)}</td>
      <td class="doc-cell-num">${partsText}</td>
      <td class="doc-cell-num">${laborText}</td>
      <td class="doc-cell-note">${bundleBadge}${escapeHtml(line.note)}</td>
    </tr>
  `;
}

function buildEmptyRowHtml(rowNo) {
  return `
    <tr class="is-empty-row">
      <td class="doc-cell-no">${rowNo}</td>
      <td></td>
      <td></td>
      <td></td>
      <td></td>
      <td></td>
    </tr>
  `;
}

function paginateAndRenderInvoice() {
  const totals = computeTotals();
  const lines = buildInvoiceLines();
  const paperFrame = document.getElementById(`paper-frame`);
  const measureSheet = document.getElementById(`measure-sheet`);
  const mHeaderWrap = document.getElementById(`measure-header-wrap`);
  const mThead = document.getElementById(`measure-thead`);
  const mTbody = document.getElementById(`measure-tbody`);
  const mFooterWrap = document.getElementById(`measure-footer-wrap`);

  if (!paperFrame || !measureSheet || !mHeaderWrap || !mThead || !mTbody || !mFooterWrap) return;

  measureSheet.className = `paper-sheet ${appState.paperSize === `B5` ? `is-b5` : `is-a4`}`;
  const sheetStyle = window.getComputedStyle(measureSheet);
  const padTop = parseFloat(sheetStyle.paddingTop) || 0;
  const padBottom = parseFloat(sheetStyle.paddingBottom) || 0;
  const innerSheetH = measureSheet.clientHeight - padTop - padBottom;

  mFooterWrap.innerHTML = buildUniformFooterHtml(1, 2, totals, 0);
  const footerEl = mFooterWrap.firstElementChild;
  const uniformFooterH = footerEl ? Math.ceil(footerEl.getBoundingClientRect().height) : 184;

  const theadH = Math.ceil(mThead.getBoundingClientRect().height) || 26;

  mHeaderWrap.innerHTML = buildPageHeaderHtml(0, 2, totals);
  const p1HeaderEl = mHeaderWrap.firstElementChild;
  const p1HeaderH = p1HeaderEl
    ? Math.ceil(p1HeaderEl.getBoundingClientRect().height + (parseFloat(window.getComputedStyle(p1HeaderEl).marginBottom) || 0))
    : 170;

  mHeaderWrap.innerHTML = buildPageHeaderHtml(1, 2, totals);
  const pNHeaderEl = mHeaderWrap.firstElementChild;
  const pNHeaderH = pNHeaderEl
    ? Math.ceil(pNHeaderEl.getBoundingClientRect().height + (parseFloat(window.getComputedStyle(pNHeaderEl).marginBottom) || 0))
    : 40;

  const safetyBuffer = 6;
  const p1MaxTbodyH = Math.max(120, innerSheetH - uniformFooterH - p1HeaderH - theadH - safetyBuffer);
  const pNMaxTbodyH = Math.max(160, innerSheetH - uniformFooterH - pNHeaderH - theadH - safetyBuffer);

  let rowHtmlBatch = ``;
  for (let i = 0; i < lines.length; i++) {
    rowHtmlBatch += buildInvoiceRowHtml(i + 1, lines[i]);
  }
  rowHtmlBatch += buildEmptyRowHtml(lines.length + 1);

  mTbody.innerHTML = rowHtmlBatch;

  const measuredTrs = Array.from(mTbody.querySelectorAll(`tr`));
  const emptyRowH = measuredTrs.length > lines.length
    ? Math.ceil(measuredTrs[lines.length].getBoundingClientRect().height) || 21
    : 21;

  const pages = [];
  let currentPageRows = [];
  let currentHeight = 0;
  let currentMaxH = p1MaxTbodyH;

  for (let i = 0; i < lines.length; i++) {
    const rowH = measuredTrs[i] ? Math.ceil(measuredTrs[i].getBoundingClientRect().height) : emptyRowH;
    if (currentPageRows.length > 0 && currentHeight + rowH > currentMaxH) {
      pages.push({
        rows: currentPageRows,
        usedHeight: currentHeight,
        maxHeight: currentMaxH
      });
      currentPageRows = [];
      currentHeight = 0;
      currentMaxH = pNMaxTbodyH;
    }
    currentPageRows.push({ rowNo: i + 1, line: lines[i] });
    currentHeight += rowH;
  }

  if (currentPageRows.length > 0 || pages.length === 0) {
    pages.push({
      rows: currentPageRows,
      usedHeight: currentHeight,
      maxHeight: pages.length === 0 ? p1MaxTbodyH : pNMaxTbodyH
    });
  }

  const lastPage = pages[pages.length - 1];
  let nextRowNo = lines.length + 1;

  if (appState.pad25Rows) {
    let remainingH = lastPage.maxHeight - lastPage.usedHeight;
    while (nextRowNo <= 25 && remainingH >= emptyRowH) {
      lastPage.rows.push({ rowNo: nextRowNo, line: null });
      remainingH -= emptyRowH;
      nextRowNo++;
    }
  }

  mTbody.innerHTML = ``;

  totalRenderedPages = pages.length;
  if (appState.activePage >= totalRenderedPages) {
    appState.activePage = totalRenderedPages - 1;
  }
  if (appState.activePage < 0) appState.activePage = 0;

  const sizeClass = appState.paperSize === `B5` ? `is-b5` : `is-a4`;
  let sheetsHtml = ``;

  for (let p = 0; p < pages.length; p++) {
    const page = pages[p];
    const hiddenClass = p === appState.activePage ? `` : ` is-hidden-page`;
    let tbodyHtml = ``;
    for (let r = 0; r < page.rows.length; r++) {
      const entry = page.rows[r];
      tbodyHtml += entry.line
        ? buildInvoiceRowHtml(entry.rowNo, entry.line)
        : buildEmptyRowHtml(entry.rowNo);
    }
    sheetsHtml += `
      <article class="paper-sheet ${sizeClass}${hiddenClass}" data-page-index="${p}">
        ${buildPageHeaderHtml(p, totalRenderedPages, totals)}
        <div class="doc-table-wrap">
          <table class="doc-table">
            <colgroup>
              <col class="doc-col-no">
              <col class="doc-col-name">
              <col class="doc-col-qty">
              <col class="doc-col-parts">
              <col class="doc-col-labor">
              <col class="doc-col-note">
            </colgroup>
            <thead>
              <tr>
                <th>No.</th>
                <th>品名・作業項目</th>
                <th>数量</th>
                <th>部品代</th>
                <th>作業・調整代</th>
                <th>備考</th>
              </tr>
            </thead>
            <tbody>${tbodyHtml}</tbody>
          </table>
        </div>
        ${buildUniformFooterHtml(p + 1, totalRenderedPages, totals, uniformFooterH)}
      </article>
    `;
  }

  paperFrame.innerHTML = sheetsHtml;
  renderPageTabs();
  updatePaperScale();
  updateSummaryReadouts(totals, lines.length, totalRenderedPages);
}

function renderPageTabs() {
  const wrap = document.getElementById(`page-tabs-wrap`);
  const totalEl = document.getElementById(`page-tabs-total`);
  if (!wrap) return;
  let html = ``;
  for (let i = 0; i < totalRenderedPages; i++) {
    const isActive = i === appState.activePage;
    html += `<button type="button" class="page-tab-btn${isActive ? ` is-active` : ``}" role="tab" aria-selected="${isActive ? `true` : `false`}" onclick="goToPage(${i})">${i + 1}</button>`;
  }
  wrap.innerHTML = html;
  if (totalEl) {
    totalEl.textContent = `/ ${totalRenderedPages}`;
  }
}

function goToPage(pageIndex) {
  const next = Math.max(0, Math.min(totalRenderedPages - 1, pageIndex));
  if (next === appState.activePage) return;
  appState.activePage = next;
  const sheets = document.querySelectorAll(`#paper-frame .paper-sheet`);
  for (let i = 0; i < sheets.length; i++) {
    sheets[i].classList.toggle(`is-hidden-page`, i !== next);
  }
  renderPageTabs();
  scheduleSave();
}

function updatePaperScale() {
  const stage = document.getElementById(`paper-stage`);
  const frame = document.getElementById(`paper-frame`);
  const badge = document.getElementById(`paper-ratio-badge`);
  if (!stage || !frame) return;

  const dims = PAPER_DIMENSIONS[appState.paperSize] || PAPER_DIMENSIONS.A4;
  const stageStyle = window.getComputedStyle(stage);
  const padX = (parseFloat(stageStyle.paddingLeft) || 0) + (parseFloat(stageStyle.paddingRight) || 0);
  const padY = (parseFloat(stageStyle.paddingTop) || 0) + (parseFloat(stageStyle.paddingBottom) || 0);
  const tabsEl = document.getElementById(`page-tabs-corner`);
  const tabsH = tabsEl ? tabsEl.offsetHeight + 8 : 0;

  const availW = Math.max(240, stage.clientWidth - padX - 8);
  const availH = Math.max(240, stage.clientHeight - padY - tabsH - 8);

  let scale = availW / dims.width;
  if (appState.previewFitMode === `fit`) {
    scale = Math.min(availW / dims.width, availH / dims.height);
  }
  scale = Math.max(0.25, Math.min(1.35, scale));

  const scaledW = Math.round(dims.width * scale);
  const scaledH = Math.round(dims.height * scale);

  frame.style.width = `${scaledW}px`;
  frame.style.height = `${scaledH}px`;

  const sheets = frame.querySelectorAll(`.paper-sheet`);
  for (let i = 0; i < sheets.length; i++) {
    sheets[i].style.transform = `scale(${scale})`;
  }

  if (badge) {
    badge.textContent = `${dims.label} · ${Math.round(scale * 100)}%`;
  }
}

function setPaperSize(size) {
  appState.paperSize = size === `B5` ? `B5` : `A4`;
  const btnA4 = document.getElementById(`size-btn-a4`);
  const btnB5 = document.getElementById(`size-btn-b5`);
  const printLabel = document.getElementById(`print-btn-label`);
  const printPageStyle = document.getElementById(`print-page-style`);

  if (btnA4) {
    btnA4.classList.toggle(`is-active`, appState.paperSize === `A4`);
    btnA4.setAttribute(`aria-pressed`, appState.paperSize === `A4` ? `true` : `false`);
  }
  if (btnB5) {
    btnB5.classList.toggle(`is-active`, appState.paperSize === `B5`);
    btnB5.setAttribute(`aria-pressed`, appState.paperSize === `B5` ? `true` : `false`);
  }
  if (printLabel) {
    printLabel.textContent = `${appState.paperSize}印刷 / PDF保存`;
  }
  if (printPageStyle) {
    printPageStyle.textContent = `@page { size: ${appState.paperSize} portrait; margin: 0; }`;
  }
  paginateAndRenderInvoice();
  scheduleSave();
}

function setPreviewFitMode(mode) {
  appState.previewFitMode = mode === `width` ? `width` : `fit`;
  const btnPage = document.getElementById(`fit-btn-page`);
  const btnWidth = document.getElementById(`fit-btn-width`);

  if (btnPage) {
    btnPage.classList.toggle(`is-active`, appState.previewFitMode === `fit`);
    btnPage.setAttribute(`aria-pressed`, appState.previewFitMode === `fit` ? `true` : `false`);
  }
  if (btnWidth) {
    btnWidth.classList.toggle(`is-active`, appState.previewFitMode === `width`);
    btnWidth.setAttribute(`aria-pressed`, appState.previewFitMode === `width` ? `true` : `false`);
  }
  updatePaperScale();
  scheduleSave();
}

function togglePadRows(checked) {
  appState.pad25Rows = Boolean(checked);
  paginateAndRenderInvoice();
  scheduleSave();
}

function togglePreviewBundleBadge(checked) {
  appState.showBundleBadgePreview = Boolean(checked);
  paginateAndRenderInvoice();
  scheduleSave();
}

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
