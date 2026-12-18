let restoredStorageSettings = null;
let storageDataSchemaVersion = ACCOUNT_STORAGE_SCHEMA_VERSION;
let businessSettingsByArea = Object.create(null);

// Validate and detach data before passing it to a storage or application boundary.
function prepareStorageData(data) {
	const validation = validateStorageData(data, { allowImageReferences: Boolean(window.electronAPI?.images) });
	return {
		...validation,
		data: validation.valid ? cloneStateValue(data) : null
	};
}

function buildStorageDataForSave() {
	const data = createStorageData(storageDataSchemaVersion);
	data.owners = [sessionOwner];
	data.areas = managementAreas;
	data.customers = customerRecords;
	data.issuers = companyIssuers;
	// These records already exclude the editor draft and preview state.
	data.invoices = invoiceRecords;
	if (storageDataSchemaVersion === ACCOUNT_STORAGE_SCHEMA_VERSION) {
		data.businessSettingsByArea = businessSettingsByArea;
	} else if (restoredStorageSettings) {
		data.businessSettings = restoredStorageSettings.businessSettings;
	}
	if (restoredStorageSettings) data.userEnvironmentSettings = restoredStorageSettings.userEnvironmentSettings;
	if (rememberedManagementAreaId !== undefined) {
		data.userEnvironmentSettings = { ...data.userEnvironmentSettings, lastManagementAreaId: rememberedManagementAreaId };
	}
	return prepareStorageData(data);
}
