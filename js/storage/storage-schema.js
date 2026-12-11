const STORAGE_SCHEMA_VERSION = 1;

// Logical collections. Storage implementations can persist them separately.
function createStorageData() {
	return {
		schemaVersion: STORAGE_SCHEMA_VERSION,
		owners: [],
		areas: [],
		customers: [],
		issuers: [], // bankAccounts belong to their containing issuer.
		invoices: [], // Each record owns its appState snapshot.
		businessSettings: {},
		userEnvironmentSettings: {}
	};
}
