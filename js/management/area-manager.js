// The initial area is created once when the application scripts load.
const initialManagementArea = Object.freeze({
	id: createManagementId(`area`),
	ownerId: sessionOwner.id
});
