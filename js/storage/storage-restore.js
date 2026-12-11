const storageStartupInvoiceKey = getInvoiceSnapshotKey(appState);
let storageRestoreApplied = false;

function prepareStorageRestore(source) {
	const prepared = prepareStorageData(source);
	if (!prepared.valid) return prepared;
	const data = prepared.data;
	const reservedIds = [data.owners[0].id, ...data.areas.map(area => area.id)];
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

	return { ...prepared, reservedIds };
}

function restoreStorageDataAtStartup(source) {
	const failure = (path, message) => ({ valid: false, errors: [{ path, message }] });
	const prepared = prepareStorageRestore(source);
	if (!prepared.valid) return { valid: false, errors: prepared.errors };
	const { data, reservedIds } = prepared;
	if (data.schemaVersion !== STORAGE_SCHEMA_VERSION) {
		return failure(`schemaVersion`, `アカウント別の保存データは移行対応後に読み込めます。`);
	}
	if (storageRestoreApplied || customerRecords.length || companyIssuers.length || invoiceRecords.length) {
		return failure(`$`, `復元済みまたは登録済みのデータがあるため、起動時の復元は実行できません。`);
	}
	if (currentInvoiceId !== null || invoiceSaveInProgress || pendingInvoiceTransition ||
		getInvoiceIsDirty() || getInvoiceSnapshotKey(appState) !== storageStartupInvoiceKey ||
		document.querySelector(`.modal-backdrop:not([hidden]), #customer-edit-form:not([hidden])`)) {
		return failure(`$`, `請求書の編集または画面操作の途中に起動時の復元は実行できません。`);
	}

	// Commit the prepared state together. The editor keeps its startup invoice.
	sessionOwner = Object.freeze(data.owners[0]);
	storageDataSchemaVersion = STORAGE_SCHEMA_VERSION;
	managementAreas = data.areas.map(area => Object.freeze(area));
	const savedAreaId = data.userEnvironmentSettings.lastManagementAreaId;
	activeManagementAreaId = managementAreas.find(area => area.id === savedAreaId)?.id ?? managementAreas[0].id;
	rememberedManagementAreaId = Object.hasOwn(data.userEnvironmentSettings, `lastManagementAreaId`) ? activeManagementAreaId : undefined;
	for (const customer of data.customers) customerRecords.push(customer);
	companyIssuers = data.issuers;
	for (const invoice of data.invoices) invoiceRecords.push(invoice);
	restoredStorageSettings = {
		businessSettings: data.businessSettings,
		userEnvironmentSettings: data.userEnvironmentSettings
	};
	for (const id of reservedIds) issuedManagementIds.add(id);
	storageRestoreApplied = true;
	if (currentInvoiceBaseline !== null) renderCustomerManager();
	return { valid: true, errors: [] };
}
