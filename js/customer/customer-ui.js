let selectedCustomerId = null;
let editingCustomerId = null;
let customerPickerReturnFocus = null;
let cloudCustomerSession = null;
let cloudCustomerDraft = null;
let cloudCustomerOperation = null;
const suspendedCustomerEdits = new Map();
const legacyCustomerScopeNotice = `複数の管理領域がある形式1の共通顧客は、形式2のアカウントに所属を割り当てて移行するまで、この画面では利用できません。`;

function isCloudCustomerEnvironment() {
	return Boolean(window.cloudAuthClient?.masterEndpoint);
}

function canUseCustomerSettings() {
	return canUseSavedData() || (isCloudCustomerEnvironment() && canUseCloudMasterData() &&
		Boolean(cloudCustomerSession?.accountId) && cloudCustomerSession === window.cloudAuthClient.getQaSession());
}

function cloudCustomerRecords() {
	const state = window.cloudMasters?.getState();
	return cloudCustomerSession?.accountId && cloudCustomerSession === window.cloudAuthClient.getQaSession() &&
		state?.data ? state.data.customers : [];
}

function getCustomerForManager(id) {
	return isCloudCustomerEnvironment() ? cloudCustomerRecords().find(customer => customer.id === id) : getCustomerById(id);
}

function customerFormData() {
	return {
		name: document.getElementById('customer-name').value,
		honorific: document.getElementById('customer-honorific').value,
		postalCode: document.getElementById('customer-postal-code').value,
		address: document.getElementById('customer-address').value,
		phone: document.getElementById('customer-phone').value,
		contactPerson: document.getElementById('customer-contact-person').value
	};
}

function canLeaveCustomerSettings() {
	if (!isCloudCustomerEnvironment()) return true;
	if (cloudCustomerOperation) return false;
	if (!cloudCustomerDraft) return true;
	window.alert('顧客情報の編集中です。「登録・更新」または「キャンセル」を選択してください。');
	return false;
}

function setCloudCustomerStatus(message) {
	const label = document.getElementById('customer-storage-label');
	label.textContent = message;
	label.setAttribute('role', 'status');
}

function syncCloudCustomerSettings() {
	const session = window.cloudAuthClient.getQaSession();
	const state = window.cloudMasters.getState();
	if (session?.accountId && state.phase === 'ready' && !state.writing && cloudCustomerSession !== session) {
		cloudCustomerSession = session;
		const draft = suspendedCustomerEdits.get(session.accountId);
		if (draft) {
			suspendedCustomerEdits.delete(session.accountId);
			cloudCustomerDraft = draft;
			editingCustomerId = draft.revision === null ? null : draft.id;
			selectedCustomerId = editingCustomerId;
			setCustomerFormValues(draft.data);
			document.getElementById('customer-form-title').textContent = editingCustomerId ? '顧客情報を編集' : '新しい顧客を登録';
			document.getElementById('customer-edit-form').hidden = false;
			setCloudCustomerStatus('保留した顧客の編集を復元しました。');
		} else setCloudCustomerStatus('クラウドに保存します。');
	}
	const available = canUseCustomerSettings();
	document.getElementById('settings-tab-clients').disabled = !available;
	for (const control of document.querySelectorAll('#settings-panel-clients .customer-manager-toolbar input, #settings-panel-clients .customer-manager-toolbar button')) {
		control.disabled = !available;
	}
	const form = document.getElementById('customer-edit-form');
	for (const control of form.elements) {
		// Cancel must remain possible even if a management-data reload failed.
		control.disabled = Boolean(cloudCustomerOperation) || (!available && control.type !== 'button');
	}
	if (!document.getElementById('settings-panel-clients').hidden) renderCustomerManager();
	syncCloudCustomerPicker();
}

function syncCloudCustomerPicker() {
	const available = canUseInvoiceMasterSelection();
	document.getElementById('select-customer-btn').disabled = !available;
	const backdrop = document.getElementById('customer-picker-backdrop');
	if (!available) {
		backdrop.hidden = true;
		customerPickerReturnFocus = null;
		document.getElementById('customer-picker-search').value = '';
		document.getElementById('customer-picker-list').replaceChildren();
		document.getElementById('customer-picker-count').textContent = '0件';
	} else if (!backdrop.hidden) renderCustomerPicker();
}

function initializeCustomerUI() {
	if (isCloudCustomerEnvironment()) {
		document.addEventListener('qa-cloud-masters-state', syncCloudCustomerSettings);
		document.addEventListener('qa-cloud-session', ({ detail }) => {
			const { previous, reason } = detail;
			if (previous?.accountId && cloudCustomerSession === previous && cloudCustomerDraft && reason !== 'logout') {
				suspendedCustomerEdits.set(previous.accountId, { ...cloudCustomerDraft, data: customerFormData() });
			}
			cloudCustomerSession = null;
			cloudCustomerDraft = null;
			cloudCustomerOperation = null;
			selectedCustomerId = editingCustomerId = null;
			document.getElementById('customer-search').value = '';
			cancelCustomerEdit();
			setCloudCustomerStatus('クラウドに保存します。');
			if (!document.getElementById('settings-panel-clients').hidden) {
				selectSettingsSection('invoice');
				closeSettingsModal();
			}
			syncCloudCustomerSettings();
		});
		window.addEventListener('beforeunload', event => {
			if (cloudCustomerDraft || cloudCustomerOperation || suspendedCustomerEdits.size) {
				event.preventDefault();
				event.returnValue = false;
			}
		});
		syncCloudCustomerSettings();
	}
	renderCustomerManager();
}

function renderCustomerManager() {
	const list = document.getElementById(`customer-manager-list`);
	const detail = document.getElementById(`customer-detail-panel`);
	const detailContent = document.getElementById(`customer-detail-content`);
	const count = document.getElementById(`customer-manager-count`);
	const search = document.getElementById(`customer-search`);
	if (!list) return;
	const customers = isCloudCustomerEnvironment()
		? listCustomers(search?.value, cloudCustomerRecords(), () => true)
		: listCustomers(search?.value);
	if (count) count.textContent = `${customers.length}件`;
	if (!customers.length) {
		list.innerHTML = `<div class="customer-list-empty">${!isCloudCustomerEnvironment() && isLegacyCustomerScopeBlocked() ? legacyCustomerScopeNotice : `該当する顧客はありません。`}</div>`;
	} else {
		list.innerHTML = customers.map(function (customer) {
			const activeClass = customer.id === selectedCustomerId ? ` is-active` : ``;
			return `<button type="button" class="customer-list-item${activeClass}" onclick="selectCustomerForDetails('${customer.id}')">
				<strong>${escapeHtml(customer.name)}</strong>
				<span>${escapeHtml(customer.contactPerson || customer.honorific || `詳細を表示`)}</span>
			</button>`;
		}).join(``);
	}
	if (detail) detail.hidden = true;
	if (detailContent) detailContent.innerHTML = ``;
	if (selectedCustomerId && !customers.some(function (customer) { return customer.id === selectedCustomerId; })) selectedCustomerId = null;
	if (selectedCustomerId && !cloudCustomerDraft) renderCustomerDetails(selectedCustomerId);
}

function renderCustomerDetails(id) {
	const customer = getCustomerForManager(id);
	const detail = document.getElementById(`customer-detail-panel`);
	const content = document.getElementById(`customer-detail-content`);
	if (!customer || !detail || !content) return;
	detail.hidden = false;
	content.innerHTML = `
		<dl class="customer-detail-grid">
			<div><dt>顧客名</dt><dd>${escapeHtml(customer.name)}</dd></div>
			<div><dt>敬称</dt><dd>${escapeHtml(customer.honorific || `未設定`)}</dd></div>
			<div><dt>郵便番号</dt><dd>${escapeHtml(customer.postalCode || `未設定`)}</dd></div>
			<div class="customer-detail-wide"><dt>住所</dt><dd>${escapeHtml(customer.address || `未設定`)}</dd></div>
			<div><dt>電話番号</dt><dd>${escapeHtml(customer.phone || `未設定`)}</dd></div>
			<div><dt>担当者名</dt><dd>${escapeHtml(customer.contactPerson || `未設定`)}</dd></div>
		</dl>
		<div class="customer-detail-actions">
			<button type="button" class="btn btn-secondary btn-sm" onclick="startCustomerEdit('${customer.id}')">編集</button>
			<button type="button" class="btn btn-ghost btn-sm" onclick="deleteCustomerFromManager('${customer.id}')">削除</button>
		</div>`;
}

function selectCustomerForDetails(id) {
	if ((isCloudCustomerEnvironment() && !canUseCustomerSettings()) || !canLeaveCustomerSettings()) return;
	selectedCustomerId = id;
	renderCustomerManager();
}

function setCustomerFormValues(customer) {
	const values = {
		"customer-name": customer ? customer.name : ``,
		"customer-honorific": customer ? customer.honorific : `様`,
		"customer-postal-code": customer ? customer.postalCode : ``,
		"customer-address": customer ? customer.address : ``,
		"customer-phone": customer ? customer.phone : ``,
		"customer-contact-person": customer ? customer.contactPerson : ``
	};
	Object.keys(values).forEach(function (id) {
		const field = document.getElementById(id);
		if (field) field.value = values[id];
	});
	const error = document.getElementById(`customer-form-error`);
	if (error) error.textContent = ``;
}

function startCustomerCreate() {
	if (!canUseCustomerSettings() || !canLeaveCustomerSettings()) return;
	if (!isCloudCustomerEnvironment() && isLegacyCustomerScopeBlocked()) {
		window.alert(legacyCustomerScopeNotice);
		return;
	}
	editingCustomerId = null;
	selectedCustomerId = null;
	setCustomerFormValues(null);
	if (isCloudCustomerEnvironment()) {
		cloudCustomerDraft = { id: createManagementId('customer'), revision: null };
		setCloudCustomerStatus('クラウドに保存します。');
	}
	const form = document.getElementById(`customer-edit-form`);
	const detail = document.getElementById(`customer-detail-panel`);
	const title = document.getElementById(`customer-form-title`);
	if (title) title.textContent = `新しい顧客を登録`;
	if (detail) detail.hidden = true;
	if (form) form.hidden = false;
	const name = document.getElementById(`customer-name`);
	if (name) name.focus();
}

function startCustomerEdit(id) {
	if (!canUseCustomerSettings() || !canLeaveCustomerSettings()) return;
	const customer = getCustomerForManager(id);
	if (!customer) return;
	editingCustomerId = id;
	selectedCustomerId = id;
	setCustomerFormValues(customer);
	if (isCloudCustomerEnvironment()) {
		cloudCustomerDraft = { id, revision: customer.revision };
		setCloudCustomerStatus('クラウドに保存します。');
	}
	const form = document.getElementById(`customer-edit-form`);
	const detail = document.getElementById(`customer-detail-panel`);
	const title = document.getElementById(`customer-form-title`);
	if (title) title.textContent = `顧客情報を編集`;
	if (detail) detail.hidden = true;
	if (form) form.hidden = false;
	const name = document.getElementById(`customer-name`);
	if (name) name.focus();
}

function cancelCustomerEdit() {
	if (cloudCustomerOperation) return;
	const reloadAfterConflict = cloudCustomerDraft?.needsReload;
	cloudCustomerDraft = null;
	editingCustomerId = null;
	const form = document.getElementById(`customer-edit-form`);
	if (form) form.hidden = true;
	setCustomerFormValues(null);
	renderCustomerManager();
	if (reloadAfterConflict) void window.cloudMasters.reload();
}

async function saveCustomerFromForm(event) {
	event.preventDefault();
	if (isCloudCustomerEnvironment()) {
		await saveCloudCustomer();
		return;
	}
	if (!canUseSavedData() || storageSaveInProgress || issuerStorageHasChanges()) return;
	const data = customerFormData();
	if (!data.name.trim()) {
		const error = document.getElementById(`customer-form-error`);
		if (error) error.textContent = `顧客名を入力してください。`;
		document.getElementById(`customer-name`).focus();
		return;
	}
	const previous = cloneStateValue(customerRecords);
	const customer = editingCustomerId ? updateCustomer(editingCustomerId, data) : createCustomer(data);
	if (!customer) {
		const error = document.getElementById(`customer-form-error`);
		if (error) error.textContent = `顧客を保存できませんでした。もう一度お試しください。`;
		return;
	}
	if (storagePersistenceMode !== `memory`) {
		const result = await persistStorageSnapshot();
		if (result.status !== `ok`) {
			restoreStorageCollection(customerRecords, previous);
			const error = document.getElementById(`customer-form-error`);
			if (error) error.textContent = storageFailureMessage(result);
			return;
		}
	}
	selectedCustomerId = customer.id;
	editingCustomerId = null;
	const form = document.getElementById(`customer-edit-form`);
	if (form) form.hidden = true;
	setCustomerFormValues(null);
	renderCustomerManager();
	setSaveStatus(storagePersistenceMode === `memory` ? `顧客マスターをメモリ内で更新しました` : `顧客マスターを保存しました`, false, false);
}

async function deleteCustomerFromManager(id) {
	if (isCloudCustomerEnvironment()) {
		await deleteCloudCustomer(id);
		return;
	}
	if (storageSaveInProgress || issuerStorageHasChanges()) return;
	const customer = getCustomerById(id);
	if (!customer || !window.confirm(`「${customer.name}」を顧客マスターから削除しますか？\n保存済み請求書の宛先コピーは変更されません。`)) return;
	const previous = cloneStateValue(customerRecords);
	if (!deleteCustomer(id)) return;
	if (storagePersistenceMode !== `memory`) {
		const result = await persistStorageSnapshot();
		if (result.status !== `ok`) {
			restoreStorageCollection(customerRecords, previous);
			window.alert(storageFailureMessage(result));
			return;
		}
	}
	if (selectedCustomerId === id) selectedCustomerId = null;
	renderCustomerManager();
	setSaveStatus(storagePersistenceMode === `memory` ? `顧客をメモリ内のマスターから削除しました` : `顧客マスターから削除しました`, false, false);
}

async function saveCloudCustomer() {
	if (!canUseCustomerSettings() || !cloudCustomerDraft || cloudCustomerOperation) return;
	const draft = cloudCustomerDraft;
	const data = normalizeCustomerData(customerFormData());
	const error = document.getElementById('customer-form-error');
	if (!data.name) {
		error.textContent = '顧客名を入力してください。';
		return;
	}
	const session = cloudCustomerSession;
	const operation = cloudCustomerOperation = {};
	setCloudCustomerStatus('保存中です。');
	error.textContent = '';
	try {
		if (draft.revision === null) await window.cloudMasters.create('customers', draft.id, data);
		else await window.cloudMasters.update('customers', draft.id, draft.revision, data);
		if (cloudCustomerOperation !== operation || cloudCustomerSession !== session) return;
		cloudCustomerOperation = null;
		selectedCustomerId = draft.id;
		cancelCustomerEdit();
		setCloudCustomerStatus('顧客マスターを保存しました。');
	} catch (failure) {
		if (cloudCustomerOperation === operation) {
			draft.needsReload = failure.status === 409;
			error.textContent = failure.message;
			setCloudCustomerStatus('顧客情報の保存に失敗しました。');
		}
	} finally {
		if (cloudCustomerOperation === operation) cloudCustomerOperation = null;
		if (cloudCustomerSession === session) syncCloudCustomerSettings();
	}
}

async function deleteCloudCustomer(id) {
	if (!canUseCustomerSettings() || !canLeaveCustomerSettings()) return;
	const customer = getCustomerForManager(id);
	if (!customer || !window.confirm(`「${customer.name}」を顧客マスターから削除しますか？\n保存済み請求書の宛先コピーは変更されません。`)) return;
	const session = cloudCustomerSession;
	const operation = cloudCustomerOperation = {};
	setCloudCustomerStatus('削除中です。');
	try {
		await window.cloudMasters.remove('customers', id, customer.revision);
		if (cloudCustomerOperation !== operation || cloudCustomerSession !== session) return;
		if (selectedCustomerId === id) selectedCustomerId = null;
		setCloudCustomerStatus('顧客マスターから削除しました。');
	} catch (failure) {
		if (cloudCustomerOperation === operation) setCloudCustomerStatus(`顧客の削除に失敗しました。${failure.message}`);
	} finally {
		if (cloudCustomerOperation === operation) cloudCustomerOperation = null;
		if (cloudCustomerSession === session) syncCloudCustomerSettings();
	}
}

function openCustomerPicker() {
	if (!canUseInvoiceMasterSelection()) return;
	const backdrop = document.getElementById(`customer-picker-backdrop`);
	if (!backdrop) return;
	customerPickerReturnFocus = document.activeElement;
	const search = document.getElementById(`customer-picker-search`);
	if (search) search.value = ``;
	renderCustomerPicker();
	backdrop.hidden = false;
	const firstButton = document.querySelector(`#customer-picker-list .customer-picker-item`);
	if (firstButton) firstButton.focus();
}

function closeCustomerPicker() {
	const backdrop = document.getElementById(`customer-picker-backdrop`);
	if (backdrop) backdrop.hidden = true;
	if (customerPickerReturnFocus && typeof customerPickerReturnFocus.focus === `function`) customerPickerReturnFocus.focus();
}

function handleCustomerPickerBackdropClick(event) {
	if (event.target === event.currentTarget) closeCustomerPicker();
}

function renderCustomerPicker() {
	const list = document.getElementById(`customer-picker-list`);
	const count = document.getElementById(`customer-picker-count`);
	const search = document.getElementById(`customer-picker-search`);
	if (!list) return;
	const customers = isCloudCustomerEnvironment()
		? listCustomers(search?.value, getCloudMasterDataForInvoice()?.customers ?? [], () => true)
		: listCustomers(search?.value);
	if (count) count.textContent = `${customers.length}件`;
	if (!customers.length) {
		list.innerHTML = `<div class="customer-list-empty">${!isCloudCustomerEnvironment() && isLegacyCustomerScopeBlocked() ? legacyCustomerScopeNotice : `該当する顧客はありません。設定画面の「取引先管理」で登録できます。`}</div>`;
		return;
	}
	list.innerHTML = customers.map(function (customer) {
		const addressLine = customer.postalCode || customer.address
			? `${customer.postalCode ? `〒${escapeHtml(customer.postalCode)} ` : ``}${escapeHtml(customer.address || ``)}`
			: `住所未登録`;
		return `<button type="button" class="customer-picker-item" onclick="applyCustomerToInvoice('${customer.id}')">
			<strong>${escapeHtml(customer.name)}${customer.honorific ? ` ${escapeHtml(customer.honorific)}` : ``}</strong>
			<span>${addressLine}</span>
			<span>${escapeHtml(customer.contactPerson || customer.phone || ``)}</span>
		</button>`;
	}).join(``);
}

function applyCustomerToInvoice(id) {
	if (isCloudCustomerEnvironment() && !canUseInvoiceMasterSelection()) return;
	const customer = isCloudCustomerEnvironment()
		? getCloudMasterDataForInvoice()?.customers.find(record => record.id === id)
		: getCustomerById(id);
	if (!customer) return;
	Object.assign(appState.meta, {
		customerId: customer.id,
		clientName: customer.name,
		honorific: customer.honorific,
		clientPostalCode: customer.postalCode,
		clientAddress: customer.address,
		clientPhone: customer.phone,
		clientContactPerson: customer.contactPerson
	});
	syncMetaModalInputsFromState();
	paginateAndRenderInvoice();
	scheduleSave();
	closeCustomerPicker();
}

document.addEventListener(`DOMContentLoaded`, initializeCustomerUI);
