const STORAGE_SCHEMA_VERSION = 1;
const ACCOUNT_STORAGE_SCHEMA_VERSION = 2;

// Logical collections. Storage implementations can persist them separately.
function createStorageData(schemaVersion = STORAGE_SCHEMA_VERSION) {
	return {
		schemaVersion,
		owners: [],
		areas: [],
		customers: [],
		issuers: [], // bankAccounts belong to their containing issuer.
		invoices: [], // Each record owns its appState snapshot.
		...(schemaVersion === ACCOUNT_STORAGE_SCHEMA_VERSION ? { businessSettingsByArea: {} } : { businessSettings: {} }),
		userEnvironmentSettings: {}
	};
}
