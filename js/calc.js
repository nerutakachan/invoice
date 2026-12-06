    function cloneObj(obj) {
      return Object.assign({}, obj);
    }

    function cloneItems(arr) {
      return arr.map(function (item) {
        return {
          id: item.id,
          name: item.name,
          qty: item.qty,
          cost: Number(item.cost) || 0,
          labor: Number(item.labor) || 0,
          note: item.note || ``
        };
      });
    }

    function formatYen(num) {
      const n = Math.round(Number(num) || 0);
      return `¥${n.toLocaleString('ja-JP')}`;
    }

    function computeRow(item, marginRate) {
      const cost = Math.max(0, Number(item.cost) || 0);
      const labor = Math.max(0, Number(item.labor) || 0);
      const rate = Math.max(0, Number(marginRate) || 0);
      const selling = cost > 0 ? Math.round(cost * (1 + rate / 100)) : 0;
      const profit = selling - cost;
      return {
        cost: cost,
        selling: selling,
        profit: profit,
        labor: labor
      };
    }

    function computeTotals() {
      let totalCost = 0;
      let totalParts = 0;
      let totalProfit = 0;
      let totalLabor = 0;

      for (let i = 0; i < appState.items.length; i++) {
        const calc = computeRow(appState.items[i], appState.marginRate);
        totalCost += calc.cost;
        totalParts += calc.selling;
        totalProfit += calc.profit;
        totalLabor += calc.labor;
      }

      const subtotal = totalParts + totalLabor;
      let tax = 0;
      let grandTotal = subtotal;

      if (appState.taxMode === `exclusive`) {
        tax = Math.floor(subtotal * 0.10);
        grandTotal = subtotal + tax;
      } else {
        tax = Math.floor((subtotal * 10) / 110);
        grandTotal = subtotal;
      }

      return {
        totalCost: totalCost,
        totalParts: totalParts,
        totalProfit: totalProfit,
        totalLabor: totalLabor,
        subtotal: subtotal,
        tax: tax,
        grandTotal: grandTotal
      };
    }


    function onMarginInput(rawValue) {
      const val = Number(rawValue);
      if (isNaN(val) || val < 0) {
        appState.marginRate = 0;
      } else if (val > 200) {
        appState.marginRate = 200;
        setVal(`input-margin-rate`, `200`);
      } else {
        appState.marginRate = val;
      }
      syncMarginChips();
      updateAllRowCalcCells();
      renderSummaryAndPreview();
      scheduleSave();
    }

    function setMarginPreset(val) {
      appState.marginRate = val;
      setVal(`input-margin-rate`, String(val));
      syncMarginChips();
      updateAllRowCalcCells();
      renderSummaryAndPreview();
      scheduleSave();
    }

    function syncMarginChips() {
      const chips = document.querySelectorAll(`.preset-chip`);
      for (let i = 0; i < chips.length; i++) {
        const v = Number(chips[i].getAttribute(`data-margin`));
        chips[i].classList.toggle(`is-active`, v === Number(appState.marginRate));
      }
    }

    function updateAllRowCalcCells() {
      for (let i = 0; i < appState.items.length; i++) {
        const calc = computeRow(appState.items[i], appState.marginRate);
        const sellCell = document.getElementById(`row-selling-${i}`);
        if (sellCell) {
          sellCell.textContent = calc.selling > 0 ? formatYen(calc.selling) : `—`;
          sellCell.classList.toggle(`is-muted`, calc.selling === 0);
        }
        const profitCell = document.getElementById(`row-profit-${i}`);
        if (profitCell) {
          profitCell.textContent = calc.profit > 0 ? formatYen(calc.profit) : `—`;
          profitCell.classList.toggle(`is-muted`, calc.profit === 0);
        }
      }
    }

    function onTaxModeChange(mode) {
      appState.taxMode = mode === `exclusive` ? `exclusive` : `inclusive`;
      renderSummaryAndPreview();
      scheduleSave();
    }

    function onPadRowsChange(checked) {
      appState.padRows25 = Boolean(checked);
      renderSummaryAndPreview();
      scheduleSave();
    }
