// Sessions start with one area. Storage keeps the complete collection.
let managementAreas = [Object.freeze({
	id: createManagementId(`area`),
	ownerId: sessionOwner.id
})];
let activeManagementAreaId = managementAreas[0].id;
let rememberedManagementAreaId;

function renderManagementAreaSelector() {
	const select = document.getElementById(`management-area-select`);
	if (!select) return;
	select.replaceChildren();
	for (const [index, area] of managementAreas.entries()) {
		const name = (typeof area.name === `string` && area.name.trim()) || `管理領域 ${index + 1}`;
		select.add(new Option(name, area.id));
	}
	select.value = activeManagementAreaId;
	document.getElementById(`management-area-control`).hidden = false;
}

function canChangeManagementArea() {
	if (storageSaveInProgress || invoiceSaveInProgress || pendingInvoiceTransition) return false;
	if (!canLeaveIssuerSettings()) return false;
	if (activeCropContext || document.querySelector(`#meta-modal-backdrop:not([hidden]), #customer-edit-form:not([hidden])`)) {
		window.alert(`開いている編集画面を閉じてから管理領域を変更してください。`);
		return false;
	}
	return true;
}

async function saveManagementAreaSelection(areas, id) {
	if (storagePersistenceMode !== `memory`) {
		const result = await persistStorageSnapshot({ areas, lastManagementAreaId: id });
		if (result.status !== `ok`) {
			window.alert(storageFailureMessage(result));
			return false;
		}
	}

	managementAreas = areas;
	rememberedManagementAreaId = activeManagementAreaId = id;
	selectedIssuerId = null;
	issuerStorageBaseline = null;
	issuerStoragePreviousSelection = null;
	issuerStorageMessage = ``;
	applyInvoiceState(createNewInvoiceState(), null);
	renderInvoiceList();
	renderCompanySettings();
	resetCustomerAccountView();
	renderManagementAreaSelector();
	return true;
}

function requestManagementAreaSwitch(id) {
	if (id === activeManagementAreaId || !managementAreas.some(area => area.id === id) || !canChangeManagementArea()) return false;
	return requestInvoiceTransition(() => saveManagementAreaSelection(managementAreas, id));
}

function requestManagementAreaCreation(value) {
	const name = value.trim();
	if (!name || !canChangeManagementArea()) return false;
	return requestInvoiceTransition(() => {
		let id;
		try {
			id = createManagementId(`area`, candidate => managementAreas.some(area => area.id === candidate));
		} catch {
			window.alert(`管理領域を作成できませんでした。`);
			return false;
		}
		const area = Object.freeze({ id, name, ownerId: sessionOwner.id });
		return saveManagementAreaSelection([...managementAreas, area], id);
	});
}

function openManagementAreaCreation() {
	if (!canChangeManagementArea()) return;
	const name = document.getElementById(`management-area-name`);
	name.value = ``;
	name.setCustomValidity(``);
	document.getElementById(`management-area-create-dialog`).showModal();
}

function handleManagementAreaCreation(event) {
	event.preventDefault();
	const name = document.getElementById(`management-area-name`);
	if (!name.value.trim()) {
		name.setCustomValidity(`管理領域名を入力してください。`);
		name.reportValidity();
		return;
	}
	document.getElementById(`management-area-create-dialog`).close();
	requestManagementAreaCreation(name.value);
}

function handleManagementAreaSelection(select) {
	const id = select.value;
	// The choice changes only once any outstanding invoice edit has been resolved.
	select.value = activeManagementAreaId;
	requestManagementAreaSwitch(id);
}
