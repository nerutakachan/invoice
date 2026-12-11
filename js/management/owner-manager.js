function createManagementId(prefix) {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	const token = Array.from(bytes, byte => byte.toString(16).padStart(2, `0`)).join(``);
	return `${prefix}_${token}`;
}

// In-memory data owner for this session.
const sessionOwner = Object.freeze({ id: createManagementId(`owner`) });
