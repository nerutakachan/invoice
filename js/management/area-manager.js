// The initial area is created once when the application scripts load.
let initialManagementArea = Object.freeze({
	id: createManagementId(`area`),
	ownerId: sessionOwner.id
});
