// js/header-select.js
// 見出しプルダウン（<select>）の変更検知と連動処理（独立ファイル）

document.addEventListener('DOMContentLoaded', function () {
  const selectItem = document.getElementById('select-header-item');
  const selectWork = document.getElementById('select-header-work');

  // 「品名・作業項目」プルダウンの選択変更時
  if (selectItem) {
    selectItem.addEventListener('change', function (e) {
      const selectedValue = e.target.value;
      
      // 既存の appState が存在する場合は値を保持
      if (typeof appState !== 'undefined') {
        appState.headerItemLabel = selectedValue;
      }

      // 既存のプレビュー描画関数が存在する場合は呼び出して連動
      if (typeof paginateAndRenderInvoice === 'function') {
        paginateAndRenderInvoice();
      }
      if (typeof scheduleSave === 'function') {
        scheduleSave();
      }
    });
  }

  // 「作業代」プルダウンの選択変更時
  if (selectWork) {
    selectWork.addEventListener('change', function (e) {
      const selectedValue = e.target.value;

      // 既存の appState が存在する場合は値を保持
      if (typeof appState !== 'undefined') {
        appState.headerWorkLabel = selectedValue;
      }

      // 既存のプレビュー描画関数が存在する場合は呼び出して連動
      if (typeof paginateAndRenderInvoice === 'function') {
        paginateAndRenderInvoice();
      }
      if (typeof scheduleSave === 'function') {
        scheduleSave();
      }
    });
  }
});
