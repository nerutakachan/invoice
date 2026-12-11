let restoredStorageSettings = null;

// Validate and detach data before passing it to a storage or application boundary.
function prepareStorageData(data) {
	const validation = validateStorageData(data);
	return {
		...validation,
		data: validation.valid ? cloneStateValue(data) : null
	};
}

function buildStorageDataForSave({ areas = managementAreas, lastManagementAreaId = rememberedManagementAreaId } = {}) {
	const data = createStorageData();
	data.owners = [sessionOwner];
	data.areas = areas;
	data.customers = customerRecords;
	data.issuers = companyIssuers;
	// These records already exclude the editor draft and preview state.
	data.invoices = invoiceRecords;
	if (restoredStorageSettings) {
		data.businessSettings = restoredStorageSettings.businessSettings;
		data.userEnvironmentSettings = restoredStorageSettings.userEnvironmentSettings;
	}
	if (lastManagementAreaId !== undefined) {
		data.userEnvironmentSettings = { ...data.userEnvironmentSettings, lastManagementAreaId };
	}
	return prepareStorageData(data);
}
