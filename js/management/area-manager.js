// Sessions start with one area. Storage keeps the complete collection.
let managementAreas = [Object.freeze({
	id: createManagementId(`area`),
	ownerId: sessionOwner.id
})];
