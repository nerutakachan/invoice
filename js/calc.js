function toSafeNumber(val) {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

function getEffectiveMargin(item) {
  if (item.marginOverride !== `` && item.marginOverride !== null && item.marginOverride !== undefined) {
    const parsed = Number(item.marginOverride);
    if (Number.isFinite(parsed)) return parsed;
  }
  return toSafeNumber(appState.globalMargin);
}

function computeSellingPrice(item) {
  const cost = toSafeNumber(item.cost);
  if (cost <= 0) return 0;
  const margin = getEffectiveMargin(item);
  return Math.round(cost * (1 + margin / 100));
}

function computeTotals() {
  let costSum = 0;
  let sellingSum = 0;
  let laborSum = 0;

  for (let i = 0; i < appState.items.length; i++) {
    const item = appState.items[i];
    costSum += toSafeNumber(item.cost);
    sellingSum += computeSellingPrice(item);
    laborSum += toSafeNumber(item.labor);
  }

  const profitSum = sellingSum - costSum;
  const grandTotal = sellingSum + laborSum;
  const taxIncluded = Math.floor((grandTotal * 10) / 110);

  return {
    costSum: costSum,
    sellingSum: sellingSum,
    profitSum: profitSum,
    laborSum: laborSum,
    grandTotal: grandTotal,
    taxIncluded: taxIncluded
  };
}

function formatYen(num, showZero) {
  const n = Math.round(toSafeNumber(num));
  if (!showZero && n === 0) return ``;
  if (n < 0) {
    return `-¥${Math.abs(n).toLocaleString(`ja-JP`)}`;
  }
  return `¥${n.toLocaleString(`ja-JP`)}`;
}

function escapeHtml(str) {
  return String(str == null ? `` : str)
    .replace(/&/g, `&amp;`)
    .replace(/</g, `&lt;`)
    .replace(/>/g, `&gt;`)
    .replace(/"/g, `&quot;`)
    .replace(/'/g, `&#39;`);
}

function isItemBlank(item) {
  return (
    !String(item.name || ``).trim() &&
    !String(item.qty || ``).trim() &&
    toSafeNumber(item.cost) === 0 &&
    toSafeNumber(item.labor) === 0 &&
    !String(item.note || ``).trim() &&
    !item.bundleId
  );
}
