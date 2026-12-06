function calculateTotals(items) {
  let partsTotal = 0;
  let laborTotal = 0;
  items.forEach(item => {
    partsTotal += (Number(item.parts) || 0) * (Number(item.qty) || 1);
    laborTotal += (Number(item.labor) || 0) * (Number(item.qty) || 1);
  });
  const subtotal = partsTotal + laborTotal;
  const tax = Math.floor(subtotal * 0.1);
  const grandTotal = subtotal + tax;
  return { partsTotal, laborTotal, subtotal, tax, grandTotal };
}