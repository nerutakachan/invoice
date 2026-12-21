/* ================================
   js/print.js - 印刷・PDF出力制御モジュール
   ================================ */

/**
 * 請求書の印刷 / PDF出力を実行する関数
 * - Webブラウザ環境: ブラウザ標準の印刷画面（リアルタイムプレビュー付き）を起動
 * - Electron環境: OS標準の印刷ダイアログを起動（Chromiumエラー画面の発生を回避）
 */
function dispatchInvoicePrint() {
  if (isInvoiceMetaEditing() || invoicePreviewUsesDraft || isInvoiceImageOperationPending()) {
    window.alert('編集内容を確定するかキャンセルしてから印刷してください。');
    return;
  }
  const sealError = typeof getInvoiceSealPrintError === 'function' && typeof appState !== 'undefined'
    ? getInvoiceSealPrintError(appState.meta) : '';
  if (sealError) {
    window.alert(sealError);
    return;
  }
  // Electron環境（メインプロセス / プリロード経由）かどうかを判定
  const isElectron = typeof process !== 'undefined' && process.versions && !!process.versions.electron 
                     || /electron/i.test(navigator.userAgent);

  if (isElectron) {
    // Electron環境時: メインプロセスまたはpreload経由でOS標準の印刷ダイアログを実行
    if (window.electronAPI && typeof window.electronAPI.print === 'function') {
      window.electronAPI.print();
    } else if (window.ipcRenderer && typeof window.ipcRenderer.send === 'function') {
      window.ipcRenderer.send('print-invoice');
    } else {
      window.print();
    }
  } else {
    // 通常のWebブラウザ環境時: ブラウザ標準の印刷を実行
    window.print();
  }
}

let invoicePrintDisplay = null;
window.addEventListener('beforeprint', () => {
  if (isInvoiceMetaEditing() || invoicePreviewUsesDraft || isInvoiceImageOperationPending()) {
    const frame = document.getElementById('paper-frame');
    if (frame && invoicePrintDisplay === null) {
      invoicePrintDisplay = frame.style.display;
      frame.style.display = 'none';
    }
  }
  document.body.classList.toggle('qa-invalid-seal-print', Boolean(getInvoiceSealPrintError(appState.meta)));
});
window.addEventListener('afterprint', () => {
  const frame = document.getElementById('paper-frame');
  if (frame && invoicePrintDisplay !== null) frame.style.display = invoicePrintDisplay;
  invoicePrintDisplay = null;
  document.body.classList.remove('qa-invalid-seal-print');
});

function printInvoice() {
  if (isInvoiceMetaEditing() || isInvoiceImageOperationPending()) return dispatchInvoicePrint();
  const meta = typeof appState !== `undefined` ? appState.meta : null;
  const hasInvoiceImages = Boolean(meta && ((meta.issuerLogo && meta.issuerLogo.dataUrl) || (meta.issuerSeal && meta.issuerSeal.dataUrl)));
  if (!hasInvoiceImages || typeof prepareInvoicePreviewImages !== `function`) return dispatchInvoicePrint();

  return prepareInvoicePreviewImages(meta)
    .then(function () {
      return typeof waitForInvoicePagination === `function` ? waitForInvoicePagination() : undefined;
    })
    .then(function () {
      return typeof waitForRenderedInvoiceImages === `function` ? waitForRenderedInvoiceImages(5000) : undefined;
    })
    .then(function () {
      return new Promise(function (resolve) {
        if (typeof window.requestAnimationFrame === `function`) {
          window.requestAnimationFrame(function () { window.requestAnimationFrame(resolve); });
        } else {
          window.setTimeout(resolve, 50);
        }
      });
    })
    .then(dispatchInvoicePrint, dispatchInvoicePrint);
}
