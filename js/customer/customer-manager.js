const customerRecords = [];
let customerRecordSequence = 0;

function createCustomerRecordId() {
	let id;
	do {
		customerRecordSequence++;
		id = `customer_${Date.now().toString(36)}_${customerRecordSequence.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
	} while (customerRecords.some(function (customer) { return customer.id === id; }));
	return id;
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

function listCustomers(query) {
	const normalizedQuery = String(query || ``).trim().toLocaleLowerCase(`ja-JP`);
	return customerRecords
		.filter(function (customer) {
			if (!normalizedQuery) return true;
			return [customer.name, customer.honorific, customer.postalCode, customer.address, customer.phone, customer.contactPerson]
				.some(function (value) { return String(value || ``).toLocaleLowerCase(`ja-JP`).includes(normalizedQuery); });
		})
		.slice()
		.sort(function (a, b) { return a.name.localeCompare(b.name, `ja`); })
		.map(cloneStateValue);
}

function getCustomerById(id) {
	const customer = customerRecords.find(function (item) { return item.id === id; });
	return customer ? cloneStateValue(customer) : null;
}

function createCustomer(data) {
	const normalized = normalizeCustomerData(data || {});
	if (!normalized.name) return null;
	const now = new Date().toISOString();
	const customer = Object.assign({
		id: createCustomerRecordId(),
		ownerId: sessionOwner.id,
		createdAt: now,
		updatedAt: now
	}, normalized);
	customerRecords.push(customer);
	return cloneStateValue(customer);
}

function updateCustomer(id, data) {
	const customer = customerRecords.find(function (item) { return item.id === id; });
	if (!customer) return null;
	const normalized = normalizeCustomerData(data || {});
	if (!normalized.name) return null;
	Object.assign(customer, normalized, { updatedAt: new Date().toISOString() });
	return cloneStateValue(customer);
}

function deleteCustomer(id) {
	const index = customerRecords.findIndex(function (customer) { return customer.id === id; });
	if (index < 0) return false;
	customerRecords.splice(index, 1);
	return true;
}
