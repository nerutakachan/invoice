'use strict';

const { validateStorageData } = require('./storage-validator');

function diagnoseLegacyAccounts(data) {
  if (data?.schemaVersion !== 1) {
    return { valid: false, errors: [{ path: 'schemaVersion', message: '診断対象は旧形式（バージョン1）です。' }] };
  }
  const validation = validateStorageData(data);
  if (!validation.valid) return validation;

  const accounts = new Map(data.areas.map((area, index) => [area.id, {
    areaId: area.id,
    name: (typeof area.name === 'string' && area.name.trim()) || `管理領域 ${index + 1}`,
    invoiceCount: 0,
    issuerCount: 0
  }]));
  const references = new Map();
  for (const issuer of data.issuers) accounts.get(issuer.areaId).issuerCount++;
  for (const invoice of data.invoices) {
    accounts.get(invoice.areaId).invoiceCount++;
    const customerId = invoice.appState.meta?.customerId;
    if (customerId === undefined || customerId === '') continue;
    if (!references.has(customerId)) references.set(customerId, new Set());
    references.get(customerId).add(invoice.areaId);
  }

  const onlyAreaId = data.areas.length === 1 ? data.areas[0].id : null;
  const customers = data.customers.map(customer => {
    const referencedAreaIds = [...(references.get(customer.id) ?? [])];
    references.delete(customer.id);
    return {
      customerId: customer.id,
      name: customer.name,
      referencedAreaIds,
      candidateAreaId: referencedAreaIds.length === 1 ? referencedAreaIds[0] : onlyAreaId,
      requiresConfirmation: true
    };
  });
  return {
    valid: true,
    accounts: [...accounts.values()],
    customers,
    historicalCustomerReferences: [...references].map(([customerId, areaIds]) => ({ customerId, areaIds: [...areaIds] })),
    businessSettings: Object.keys(data.businessSettings).length
      ? { candidateAreaId: onlyAreaId, requiresConfirmation: true }
      : null
  };
}

module.exports = { diagnoseLegacyAccounts };
