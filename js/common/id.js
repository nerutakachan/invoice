const issuedManagementIds = new Set();

function createManagementId(prefix, isInUse = () => false) {
	let id;
	do {
		const bytes = crypto.getRandomValues(new Uint8Array(16));
		const token = Array.from(bytes, byte => byte.toString(16).padStart(2, `0`)).join(``);
		id = `${prefix}_${token}`;
	} while (issuedManagementIds.has(id) || isInUse(id));
	issuedManagementIds.add(id);
	return id;
}
