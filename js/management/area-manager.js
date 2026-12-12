// Sessions start with one area. Storage keeps the complete collection.
let managementAreas = [Object.freeze({
	id: createManagementId(`area`),
	ownerId: sessionOwner.id
})];
let activeManagementAreaId = managementAreas[0].id;
let rememberedManagementAreaId;

function getManagementAreaLabel() {
	return storageDataSchemaVersion === ACCOUNT_STORAGE_SCHEMA_VERSION ? `アカウント` : `管理領域`;
}

function renderManagementAreaSelector() {
	const select = document.getElementById(`management-area-select`);
	if (!select) return;
	const term = getManagementAreaLabel();
	const selectLabel = select.labels?.[0];
	const dialogTitle = document.getElementById(`management-area-create-title`);
	const nameLabel = document.getElementById(`management-area-name`)?.labels?.[0];
	if (selectLabel) selectLabel.textContent = term;
	if (dialogTitle) dialogTitle.textContent = `${term}の新規作成`;
	if (nameLabel) nameLabel.textContent = `${term}名`;
	const currentName = document.getElementById(`current-management-area-name`);
	select.replaceChildren();
	for (const [index, area] of managementAreas.entries()) {
		const name = (typeof area.name === `string` && area.name.trim()) || `${term} ${index + 1}`;
		select.add(new Option(name, area.id));
		if (currentName && area.id === activeManagementAreaId) currentName.textContent = name;
	}
	select.value = activeManagementAreaId;
	document.getElementById(`management-area-control`).hidden = false;
}

function bindManagementAreaControls(beforeTransition) {
	const select = document.getElementById(`management-area-select`);
	const create = document.getElementById(`management-area-create-btn`);
	if (select) select.onchange = () => handleManagementAreaSelection(select, beforeTransition);
	if (create) create.onclick = () => openManagementAreaCreation(beforeTransition);
}

function canChangeManagementArea() {
	if (storageSaveInProgress || invoiceSaveInProgress || pendingInvoiceTransition) return false;
	if (!canLeaveIssuerSettings()) return false;
	if (activeCropContext || document.querySelector(`#meta-modal-backdrop:not([hidden]), #customer-edit-form:not([hidden])`)) {
		window.alert(`開いている編集画面を閉じてから${getManagementAreaLabel()}を切り替えてください。`);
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

function requestManagementAreaSwitch(id, beforeSwitch) {
	if (id === activeManagementAreaId || !managementAreas.some(area => area.id === id) || !canChangeManagementArea()) return false;
	beforeSwitch?.();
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
			window.alert(`${getManagementAreaLabel()}を作成できませんでした。`);
			return false;
		}
		const area = Object.freeze({ id, name, ownerId: sessionOwner.id });
		return saveManagementAreaSelection([...managementAreas, area], id);
	});
}

function openManagementAreaCreation(beforeOpen) {
	if (!canChangeManagementArea()) return;
	beforeOpen?.();
	const name = document.getElementById(`management-area-name`);
	name.value = ``;
	name.setCustomValidity(``);
	document.getElementById(`management-area-create-dialog`).showModal();
}

function handleManagementAreaCreation(event) {
	event.preventDefault();
	const name = document.getElementById(`management-area-name`);
	if (!name.value.trim()) {
		name.setCustomValidity(`${getManagementAreaLabel()}名を入力してください。`);
		name.reportValidity();
		return;
	}
	document.getElementById(`management-area-create-dialog`).close();
	requestManagementAreaCreation(name.value);
}

function handleManagementAreaSelection(select, beforeSwitch) {
	const id = select.value;
	// The choice changes only once any outstanding invoice edit has been resolved.
	select.value = activeManagementAreaId;
	return requestManagementAreaSwitch(id, beforeSwitch);
}
