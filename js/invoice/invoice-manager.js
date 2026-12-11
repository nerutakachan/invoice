const invoiceRecords = [];

function createInvoiceRecordId() {
	return createManagementId(`inv`, id => invoiceRecords.some(record => record.id === id));
}

function listInvoiceRecords() {
	return invoiceRecords.slice().sort(function (a, b) {
		return b.updatedAt.localeCompare(a.updatedAt);
	});
}

function getInvoiceRecord(id) {
	const record = invoiceRecords.find(function (item) { return item.id === id; });
	return record ? cloneStateValue(record) : null;
}

function saveInvoiceRecord(targetId, stateSnapshot) {
	const now = new Date().toISOString();
	const snapshot = cloneInvoiceState(stateSnapshot);
	if (targetId) {
		const existing = invoiceRecords.find(function (record) { return record.id === targetId; });
		if (!existing) return null;
		existing.appState = snapshot;
		existing.updatedAt = now;
		return cloneStateValue(existing);
	}

	const record = {
		id: createInvoiceRecordId(),
		areaId: initialManagementArea.id,
		createdAt: now,
		updatedAt: now,
		appState: snapshot
	};
	invoiceRecords.push(record);
	return cloneStateValue(record);
}

function removeInvoiceRecord(id) {
	const index = invoiceRecords.findIndex(function (record) { return record.id === id; });
	if (index < 0) return false;
	invoiceRecords.splice(index, 1);
	return true;
}
