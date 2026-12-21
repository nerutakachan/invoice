const customerRecords = [];

function isLegacyCustomerScopeBlocked() {
	return storageDataSchemaVersion === STORAGE_SCHEMA_VERSION && managementAreas.length !== 1;
}

function isCustomerInActiveAccount(customer) {
	if (storageDataSchemaVersion === ACCOUNT_STORAGE_SCHEMA_VERSION) return customer.areaId === activeManagementAreaId;
	return !isLegacyCustomerScopeBlocked() && managementAreas[0]?.id === activeManagementAreaId && customer.ownerId === sessionOwner.id;
}

function findActiveCustomerIndex(id) {
	return customerRecords.findIndex(customer => customer.id === id && isCustomerInActiveAccount(customer));
}

function createCustomerRecordId() {
	return createManagementId(`customer`, id => customerRecords.some(customer => customer.id === id));
}

function normalizeCustomerData(data) {
	return {
		name: String(data.name || ``).trim(),
		honorific: String(data.honorific || ``).trim(),
		postalCode: String(data.postalCode || ``).trim(),
		address: String(data.address || ``).trim(),
		phone: String(data.phone || ``).trim(),
		contactPerson: String(data.contactPerson || ``).trim()
	};
}

function listCustomers(query, records = customerRecords, filter = isCustomerInActiveAccount) {
	const normalizedQuery = String(query || ``).trim().toLocaleLowerCase(`ja-JP`);
	return records
		.filter(function (customer) {
			if (!filter(customer)) return false;
			if (!normalizedQuery) return true;
			return [customer.name, customer.honorific, customer.postalCode, customer.address, customer.phone, customer.contactPerson]
				.some(function (value) { return String(value || ``).toLocaleLowerCase(`ja-JP`).includes(normalizedQuery); });
		})
		.slice()
		.sort(function (a, b) { return a.name.localeCompare(b.name, `ja`); })
		.map(cloneStateValue);
}

function getCustomerById(id) {
	const customer = customerRecords[findActiveCustomerIndex(id)];
	return customer ? cloneStateValue(customer) : null;
}

function createCustomer(data) {
	if (!canUseSavedData()) return null;
	const area = managementAreas.find(item => item.id === activeManagementAreaId);
	if (!area || isLegacyCustomerScopeBlocked()) return null;
	const normalized = normalizeCustomerData(data || {});
	if (!normalized.name) return null;
	const now = new Date().toISOString();
	const customer = Object.assign({
		id: createCustomerRecordId(),
		...(storageDataSchemaVersion === ACCOUNT_STORAGE_SCHEMA_VERSION ? { areaId: area.id } : { ownerId: sessionOwner.id }),
		createdAt: now,
		updatedAt: now
	}, normalized);
	customerRecords.push(customer);
	return cloneStateValue(customer);
}

function updateCustomer(id, data) {
	if (!canUseSavedData()) return null;
	const customer = customerRecords[findActiveCustomerIndex(id)];
	if (!customer) return null;
	const normalized = normalizeCustomerData(data || {});
	if (!normalized.name) return null;
	Object.assign(customer, normalized, { updatedAt: new Date().toISOString() });
	return cloneStateValue(customer);
}

function deleteCustomer(id) {
	if (!canUseSavedData()) return false;
	const index = findActiveCustomerIndex(id);
	if (index < 0) return false;
	customerRecords.splice(index, 1);
	return true;
}
