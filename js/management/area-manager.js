// Sessions start with one area. Storage keeps the complete collection.
let managementAreas = [Object.freeze({
	id: createManagementId(`area`),
	ownerId: sessionOwner.id
})];
let activeManagementAreaId = managementAreas[0].id;

function renderManagementAreaSelector() {
	const select = document.getElementById(`management-area-select`);
	if (!select) return;
	select.replaceChildren();
	for (const [index, area] of managementAreas.entries()) {
		const name = (typeof area.name === `string` && area.name.trim()) || `管理領域 ${index + 1}`;
		select.add(new Option(name, area.id));
	}
	select.value = activeManagementAreaId;
	document.getElementById(`management-area-control`).hidden = managementAreas.length < 2;
}

function requestManagementAreaSwitch(id) {
	if (id === activeManagementAreaId || !managementAreas.some(area => area.id === id)) return false;
	if (storageSaveInProgress || invoiceSaveInProgress || pendingInvoiceTransition) return false;
	if (!canLeaveIssuerSettings()) return false;
	if (activeCropContext || document.querySelector(`#meta-modal-backdrop:not([hidden]), #customer-edit-form:not([hidden])`)) {
		window.alert(`開いている編集画面を閉じてから管理領域を切り替えてください。`);
		return false;
	}
	return requestInvoiceTransition(() => {
		activeManagementAreaId = id;
		selectedIssuerId = null;
		issuerStorageBaseline = null;
		issuerStoragePreviousSelection = null;
		issuerStorageMessage = ``;
		applyInvoiceState(createNewInvoiceState(), null);
		renderInvoiceList();
		renderCompanySettings();
		renderManagementAreaSelector();
	});
}

function handleManagementAreaSelection(select) {
	const id = select.value;
	// The choice changes only once any outstanding invoice edit has been resolved.
	select.value = activeManagementAreaId;
	requestManagementAreaSwitch(id);
}
