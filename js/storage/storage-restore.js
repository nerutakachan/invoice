const storageStartupInvoiceKey = getInvoiceSnapshotKey(appState);
let storageRestoreApplied = false;

function restoreStorageDataAtStartup(source) {
	const failure = (path, message) => ({ valid: false, errors: [{ path, message }] });
	const prepared = prepareStorageData(source);
	if (!prepared.valid) return { valid: false, errors: prepared.errors };
	const data = prepared.data;
	if (data.owners.length !== 1) return failure(`owners`, `起動時に復元できるオーナーは1件です。`);
	if (data.areas.length !== 1) return failure(`areas`, `起動時に復元できる管理領域は1件です。`);

	if (storageRestoreApplied || customerRecords.length || companyIssuers.length || invoiceRecords.length) {
		return failure(`$`, `復元済みまたは登録済みのデータがあるため、起動時の復元は実行できません。`);
	}
	if (currentInvoiceId !== null || invoiceSaveInProgress || pendingInvoiceTransition ||
		getInvoiceIsDirty() || getInvoiceSnapshotKey(appState) !== storageStartupInvoiceKey ||
		document.querySelector(`.modal-backdrop:not([hidden]), #customer-edit-form:not([hidden])`)) {
		return failure(`$`, `請求書の編集または画面操作の途中に起動時の復元は実行できません。`);
	}

	const owner = Object.freeze(data.owners[0]);
	const area = Object.freeze(data.areas[0]);
	const settings = {
		businessSettings: data.businessSettings,
		userEnvironmentSettings: data.userEnvironmentSettings
	};
	const reservedIds = [owner.id, area.id];
	for (const customer of data.customers) reservedIds.push(customer.id);
	for (const issuer of data.issuers) {
		reservedIds.push(issuer.id);
		for (const account of issuer.bankAccounts) reservedIds.push(account.id);
	}
	for (const invoice of data.invoices) {
		reservedIds.push(invoice.id);
		const meta = invoice.appState.meta;
		for (const id of [meta?.customerId, meta?.issuerSourceId, meta?.issuerBankAccountId]) {
			if (typeof id === `string` && id) reservedIds.push(id);
		}
	}

	// Commit the prepared state together. The editor keeps its startup invoice.
	sessionOwner = owner;
	initialManagementArea = area;
	for (const customer of data.customers) customerRecords.push(customer);
	companyIssuers = data.issuers;
	for (const invoice of data.invoices) invoiceRecords.push(invoice);
	restoredStorageSettings = settings;
	for (const id of reservedIds) issuedManagementIds.add(id);
	storageRestoreApplied = true;
	if (currentInvoiceBaseline !== null) renderCustomerManager();
	return { valid: true, errors: [] };
}
