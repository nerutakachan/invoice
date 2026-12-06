function renderPreview(data, currentPage = 1) {
  const pageContainer = document.getElementById('a4-page');
  const totals = calculateTotals(data.items);

  pageContainer.innerHTML = `
    <header class="invoice-header">
      <h1>${data.title}</h1>
      <p>宛名: ${data.client}</p>
      <p>発行日: ${data.date} | 期日: ${data.dueDate}</p>
    </header>
    <main class="invoice-body">
      <table class="preview-table">
        <thead>
          <tr>
            <th>品名・作業項目</th>
            <th>数量</th>
            <th>部品代</th>
            <th>作業・調整代</th>
            <th>備考</th>
          </tr>
        </thead>
        <tbody>
          ${data.items.map(item => `
            <tr>
              <td class="text-pre">${item.name}</td>
              <td>${item.qty}</td>
              <td>¥${(item.parts).toLocaleString()}</td>
              <td>¥${(item.labor).toLocaleString()}</td>
              <td class="text-pre">${item.remark || ''}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </main>
    <footer class="footer-fixed">
      <p><strong>合計請求金額: ¥${totals.grandTotal.toLocaleString()}</strong>（内消費税: ¥${totals.tax.toLocaleString()}）</p>
      <p>振込先: 蒲郡信用金庫 新城支店 普通 0032792 フジワラ タカシ</p>
    </footer>
  `;
}