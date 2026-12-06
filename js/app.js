    function setText(id, text) {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    }

    function setVal(id, val) {
      const el = document.getElementById(id);
      if (el && el.value !== val) el.value = val;
    }

    function escapeHtml(str) {
      return String(str == null ? `` : str)
        .replace(/&/g, `&amp;`)
        .replace(/</g, `&lt;`)
        .replace(/>/g, `&gt;`)
        .replace(/"/g, `&quot;`);
    }

    function renderIcons() {
      if (window.lucide && typeof window.lucide.createIcons === `function`) {
        window.lucide.createIcons();
      }
    }

    function showFeedback(message, tone) {
      const strip = document.getElementById(`feedback-strip`);
      const textEl = document.getElementById(`feedback-text`);
      if (!strip || !textEl) return;
      strip.classList.remove(`is-warning`, `is-error`);
      if (tone === `warning`) strip.classList.add(`is-warning`);
      if (tone === `error`) strip.classList.add(`is-error`);
      textEl.textContent = message;
      strip.classList.add(`is-visible`);
    }

    function hideFeedback() {
      const strip = document.getElementById(`feedback-strip`);
      if (strip) strip.classList.remove(`is-visible`);
    }


      const tbody = document.getElementById(`editor-tbody`);
      if (!tbody) return;

      if (appState.items.length === 0) {
        tbody.innerHTML = `<tr>
          <td colspan="9" style="text-align: center; padding: var(--space-lg); color: var(--on-surface-variant);">
            明細項目がありません。「行を追加」ボタンから部品や作業項目を追加してください。
          </td>
        </tr>`;
        renderSummaryAndPreview();
        return;
      }

      let html = ``;
      for (let i = 0; i < appState.items.length; i++) {
        const item = appState.items[i];
        const calc = computeRow(item, appState.marginRate);
        const costVal = item.cost > 0 ? String(item.cost) : ``;
        const laborVal = item.labor > 0 ? String(item.labor) : ``;

        html += `<tr data-row-index="${i}">
          <td class="row-num-cell">${i + 1}</td>
          <td>
            <input type="text" class="cell-input" aria-label="No.${i + 1} 品名・作業項目" value="${escapeHtml(item.name)}" placeholder="品名または作業名" oninput="updateItemField(${i}, 'name', this.value)">
          </td>
          <td>
            <input type="text" class="cell-input" aria-label="No.${i + 1} 数量" value="${escapeHtml(item.qty)}" placeholder="1式" style="text-align: center;" oninput="updateItemField(${i}, 'qty', this.value)">
          </td>
          <td>
            <input type="number" class="cell-input num-input" aria-label="No.${i + 1} 仕入れ価格" min="0" step="1" value="${costVal}" placeholder="0" oninput="updateItemNumber(${i}, 'cost', this.value)">
          </td>
          <td class="calc-cell ${calc.selling === 0 ? 'is-muted' : ''}" id="row-selling-${i}">
            ${calc.selling > 0 ? formatYen(calc.selling) : `—`}
          </td>
          <td class="calc-cell profit-cell ${calc.profit === 0 ? 'is-muted' : ''}" id="row-profit-${i}">
            ${calc.profit > 0 ? formatYen(calc.profit) : `—`}
          </td>
          <td>
            <input type="number" class="cell-input num-input" aria-label="No.${i + 1} 作業・調整代" min="0" step="1" value="${laborVal}" placeholder="0" oninput="updateItemNumber(${i}, 'labor', this.value)">
          </td>
          <td>
            <input type="text" class="cell-input" aria-label="No.${i + 1} 備考" value="${escapeHtml(item.note)}" placeholder="備考" oninput="updateItemField(${i}, 'note', this.value)">
          </td>
          <td>
            <div class="row-actions-cell">
              <button type="button" class="icon-action-btn" title="上へ移動" aria-label="No.${i + 1}を上へ移動" onclick="moveRow(${i}, -1)" ${i === 0 ? 'disabled' : ''}>
                <i data-lucide="chevron-up" width="15" height="15" aria-hidden="true"></i>
              </button>
              <button type="button" class="icon-action-btn delete-btn" title="行を削除" aria-label="No.${i + 1}を削除" onclick="deleteRow(${i})">
                <i data-lucide="trash-2" width="15" height="15" aria-hidden="true"></i>
              </button>
            </div>
          </td>
        </tr>`;
      }

      tbody.innerHTML = html;
      renderIcons();
      renderSummaryAndPreview();
    }

    function syncControlInputs() {
      setVal(`input-margin-rate`, String(appState.marginRate));
      setVal(`select-tax-mode`, appState.taxMode);
      const padChk = document.getElementById(`chk-pad-rows`);
      if (padChk) padChk.checked = Boolean(appState.padRows25);

      const chips = document.querySelectorAll(`.preset-chip`);
      for (let i = 0; i < chips.length; i++) {
        const val = Number(chips[i].getAttribute(`data-margin`));
        if (val === Number(appState.marginRate)) {
          chips[i].classList.add(`is-active`);
        } else {
          chips[i].classList.remove(`is-active`);
        }
      }

      setVal(`meta-client`, appState.meta.clientName);
      setVal(`meta-date`, appState.meta.invoiceDate);
      setVal(`meta-invno`, appState.meta.invoiceNo);
      setVal(`meta-issuer`, appState.meta.issuerName);
      setVal(`meta-regno`, appState.meta.regNo);
      setVal(`meta-phone`, appState.meta.phone);
      setVal(`meta-address`, appState.meta.address);
      setVal(`meta-bank`, appState.meta.bankInfo);
      setVal(`meta-account`, appState.meta.accountName);
      setVal(`meta-notes`, appState.meta.notes);

      applyWorkspaceModeUI(appState.workspaceMode);
    }

    function applyWorkspaceModeUI(mode) {
      const root = document.getElementById(`workspace-root`);
      if (!root) return;
      root.classList.remove(`mode-editor`, `mode-preview`);
      if (mode === `editor`) root.classList.add(`mode-editor`);
      if (mode === `preview`) root.classList.add(`mode-preview`);

      const tabs = [
        { id: `tab-split`, key: `split` },
        { id: `tab-editor`, key: `editor` },
        { id: `tab-preview`, key: `preview` }
      ];
      for (let i = 0; i < tabs.length; i++) {
        const btn = document.getElementById(tabs[i].id);
        if (!btn) continue;
        const active = tabs[i].key === mode;
        btn.classList.toggle(`is-active`, active);
        btn.setAttribute(`aria-selected`, active ? `true` : `false`);
      }
    }

    /* Event Handlers (Hoisted function declarations) */
    function setWorkspaceMode(mode) {
      appState.workspaceMode = mode;
      applyWorkspaceModeUI(mode);
      scheduleSave();
    }

    function updateItemField(index, field, value) {
      if (!appState.items[index]) return;
      appState.items[index][field] = value;
      renderSummaryAndPreview();
      scheduleSave();
    }

    function updateItemNumber(index, field, rawValue) {
      if (!appState.items[index]) return;
      const num = Math.max(0, Math.round(Number(rawValue) || 0));
      appState.items[index][field] = num;

      const calc = computeRow(appState.items[index], appState.marginRate);
      const sellCell = document.getElementById(`row-selling-${index}`);
      if (sellCell) {
        sellCell.textContent = calc.selling > 0 ? formatYen(calc.selling) : `—`;
        sellCell.classList.toggle(`is-muted`, calc.selling === 0);
      }
      const profitCell = document.getElementById(`row-profit-${index}`);
      if (profitCell) {
        profitCell.textContent = calc.profit > 0 ? formatYen(calc.profit) : `—`;
        profitCell.classList.toggle(`is-muted`, calc.profit === 0);
      }

      renderSummaryAndPreview();
      scheduleSave();
    }


    function onMetaChange(field, value) {
      appState.meta[field] = value;
      renderSummaryAndPreview();
      scheduleSave();
    }

    function applySourceDate() {
      appState.meta.invoiceDate = `2026年11月 日`;
      setVal(`meta-date`, appState.meta.invoiceDate);
      renderSummaryAndPreview();
      scheduleSave();
    }

    function applyTodayDate() {
      const d = new Date();
      appState.meta.invoiceDate = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
      setVal(`meta-date`, appState.meta.invoiceDate);
      renderSummaryAndPreview();
      scheduleSave();
    }

    function setIssuerPreset(name, kana) {
      appState.meta.issuerName = name;
      appState.meta.accountName = kana;
      setVal(`meta-issuer`, name);
      setVal(`meta-account`, kana);
      renderSummaryAndPreview();
      scheduleSave();
    }

    function addNewRow() {
      appState.items.push({
        id: nextId++,
        name: ``,
        qty: `1式`,
        cost: 0,
        labor: 0,
        note: ``
      });
      renderEditorTable();
      scheduleSave();

      const lastIndex = appState.items.length - 1;
      const lastRow = document.querySelector(`tr[data-row-index="${lastIndex}"] input`);
      if (lastRow) lastRow.focus();
    }

    function deleteRow(index) {
      if (index < 0 || index >= appState.items.length) return;
      appState.items.splice(index, 1);
      renderEditorTable();
      scheduleSave();
    }

    function moveRow(index, delta) {
      const target = index + delta;
      if (target < 0 || target >= appState.items.length) return;
      const temp = appState.items[index];
      appState.items[index] = appState.items[target];
      appState.items[target] = temp;
      renderEditorTable();
      scheduleSave();
    }

    function handleResetClick(btn) {
      if (!btn) return;
      if (btn.dataset.armed !== `true`) {
        btn.dataset.armed = `true`;
        btn.classList.remove(`btn-danger-ghost`);
        btn.classList.add(`btn-danger-armed`);
        const span = btn.querySelector(`span`);
        if (span) span.textContent = `もう一度クリックして初期化`;
        showFeedback(`初期データ（AE86修理費用 ¥160,163）に戻すには、赤くなった確認ボタンをもう一度クリックしてください。`, `warning`);
        setTimeout(function () {
          if (btn.dataset.armed === `true`) {
            disarmResetBtn(btn);
          }
        }, 5000);
        return;
      }

      disarmResetBtn(btn);
      appState = {
        marginRate: 10,
        taxMode: `inclusive`,
        padRows25: true,
        workspaceMode: appState.workspaceMode,
        meta: cloneObj(DEFAULT_META),
        items: cloneItems(DEFAULT_ITEMS)
      };
      nextId = 17;
      syncControlInputs();
      renderEditorTable();
      persistStateNow();
      showFeedback(`初期データ（部品12点・作業10件・ご請求金額 ¥160,163）に復元しました。`);
    }

    function disarmResetBtn(btn) {
      btn.dataset.armed = `false`;
      btn.classList.remove(`btn-danger-armed`);
      btn.classList.add(`btn-danger-ghost`);
      const span = btn.querySelector(`span`);
      if (span) span.textContent = `初期データに戻す`;
    }


    function scheduleSave() {
      setText(`autosave-status`, `保存中…`);
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(function () {
        persistStateNow();
      }, 250);
    }

    async function persistStateNow() {
      if (window.notebookAppApi && typeof window.notebookAppApi.setAppState === `function`) {
        try {
          await window.notebookAppApi.setAppState(appState);
          const now = new Date();
          const hh = String(now.getHours()).padStart(2, `0`);
          const mm = String(now.getMinutes()).padStart(2, `0`);
          setText(`autosave-status`, `自動保存済 (${hh}:${mm})`);
        } catch (err) {
          setText(`autosave-status`, `保存に失敗しました`);
        }
      }
    }

    async function initApp() {
      if (window.notebookAppApi && typeof window.notebookAppApi.getAppState === `function`) {
        try {
          const saved = await window.notebookAppApi.getAppState();
          if (saved && Array.isArray(saved.items) && saved.meta) {
            appState = {
              marginRate: typeof saved.marginRate === `number` ? saved.marginRate : 10,
              taxMode: saved.taxMode === `exclusive` ? `exclusive` : `inclusive`,
              padRows25: typeof saved.padRows25 === `boolean` ? saved.padRows25 : true,
              workspaceMode: saved.workspaceMode || `split`,
              meta: Object.assign(cloneObj(DEFAULT_META), saved.meta),
              items: cloneItems(saved.items)
            };
            let maxId = 0;
            for (let i = 0; i < appState.items.length; i++) {
              if (appState.items[i].id > maxId) maxId = appState.items[i].id;
            }
            nextId = maxId + 1;
            setText(`autosave-status`, `前回の作業内容を復元しました`);
          }
        } catch (err) {
          setText(`autosave-status`, `初期データ読込済`);
        }
      }

      syncControlInputs();
      renderEditorTable();
      renderIcons();

      if (window.notebookAppApi && typeof window.notebookAppApi.notifyAppReady === `function`) {
        window.notebookAppApi.notifyAppReady();
      }
    }

    document.addEventListener(`DOMContentLoaded`, initApp);


// Connect initModal to DOMContentLoaded
document.addEventListener('DOMContentLoaded', () => {
  initApp();
  initModal();
});
