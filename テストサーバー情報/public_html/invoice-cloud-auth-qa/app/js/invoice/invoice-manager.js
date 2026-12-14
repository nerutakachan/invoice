const invoiceRecords = [];

function createInvoiceRecordId() {
	return createManagementId(`inv`, id => invoiceRecords.some(record => record.id === id));
}

function listInvoiceRecords() {
	return invoiceRecords.filter(record => record.areaId === activeManagementAreaId).sort(function (a, b) {
		return b.updatedAt.localeCompare(a.updatedAt);
	});
}

function findActiveInvoiceRecordIndex(id) {
	return invoiceRecords.findIndex(record => record.areaId === activeManagementAreaId && record.id === id);
}

function getInvoiceRecord(id) {
	const record = invoiceRecords[findActiveInvoiceRecordIndex(id)];
	return record ? cloneStateValue(record) : null;
}

function saveInvoiceRecord(targetId, stateSnapshot) {
	if (!canUseSavedData()) return null;
	const now = new Date().toISOString();
	const snapshot = cloneInvoiceState(stateSnapshot);
	if (targetId) {
		const existing = invoiceRecords[findActiveInvoiceRecordIndex(targetId)];
		if (!existing) return null;
		existing.appState = snapshot;
		existing.updatedAt = now;
		return cloneStateValue(existing);
	}

	const record = {
		id: createInvoiceRecordId(),
		areaId: activeManagementAreaId,
		createdAt: now,
		updatedAt: now,
		appState: snapshot
	};
	invoiceRecords.push(record);
	return cloneStateValue(record);
}

function removeInvoiceRecord(id) {
	if (!canUseSavedData()) return false;
	const index = findActiveInvoiceRecordIndex(id);
	if (index < 0) return false;
	invoiceRecords.splice(index, 1);
	return true;
}
