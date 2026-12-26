let lastFocusedBeforeModal = null;
let invoiceMetaEdit = null;

function selectInvoiceMetaTab(tab) {
	const tablist = document.getElementById('meta-tab-list');
	if (!tablist?.contains(tab) || tab.getAttribute('role') !== 'tab') return;
	for (const item of tablist.querySelectorAll('[role="tab"]')) {
		const selected = item === tab;
		item.setAttribute('aria-selected', String(selected));
		item.tabIndex = selected ? 0 : -1;
		document.getElementById(item.getAttribute('aria-controls')).hidden = !selected;
	}
}

document.addEventListener('DOMContentLoaded', () => {
	const tablist = document.getElementById('meta-tab-list');
	if (!tablist) return;
	tablist.addEventListener('click', event => selectInvoiceMetaTab(event.target.closest('[role="tab"]')));
	tablist.addEventListener('keydown', event => {
		const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
		const index = tabs.indexOf(event.target);
		if (index < 0) return;
		let next;
		switch (event.key) {
			case 'ArrowRight': next = tabs[(index + 1) % tabs.length]; break;
			case 'ArrowLeft': next = tabs[(index + tabs.length - 1) % tabs.length]; break;
			case 'Home': next = tabs[0]; break;
			case 'End': next = tabs[tabs.length - 1]; break;
			default: return;
		}
		event.preventDefault();
		selectInvoiceMetaTab(next);
		next.focus();
	});
});

function isInvoiceMetaEditing() {
	return Boolean(invoiceMetaEdit && invoiceMetaEdit.state === appState);
}

function getInvoiceEditMeta() {
	return isInvoiceMetaEditing() ? invoiceMetaEdit.meta : appState.meta;
}

function hasInvoiceMetaChanges() {
	return isInvoiceMetaEditing() && JSON.stringify(invoiceMetaEdit.meta) !== JSON.stringify(appState.meta);
}

function isInvoiceMetaPreviewingDraft() {
	return isInvoiceMetaEditing() && (typeof getMetaPreviewMode !== 'function' || getMetaPreviewMode() === 'realtime');
}

function getInvoicePreviewMeta() {
	return isInvoiceMetaPreviewingDraft() ? invoiceMetaEdit.meta : appState.meta;
}

function getInvoicePreviewPage() {
	return isInvoiceMetaPreviewingDraft() ? invoiceMetaEdit.page : appState.activePage;
}

function setInvoicePreviewPage(page) {
	if (isInvoiceMetaPreviewingDraft()) invoiceMetaEdit.page = page;
	else appState.activePage = page;
}

function noteInvoiceMetaEdit() {
	if (isInvoiceMetaEditing()) {
		if (isInvoiceMetaPreviewingDraft()) paginateAndRenderInvoice();
	} else {
		paginateAndRenderInvoice();
		scheduleSave();
	}
}

function rememberInvoiceSealWidth(width, preference) {
	if (isInvoiceMetaEditing()) invoiceMetaEdit.width = width;
	else preference.set(width);
}

function openMetaModal(restored = null) {
	const backdrop = document.getElementById('meta-modal-backdrop');
	if (!backdrop || isInvoiceMetaEditing()) return;
	lastFocusedBeforeModal = document.activeElement;
	invoiceMetaEdit = { state: appState, meta: cloneStateValue(restored?.meta ?? appState.meta),
		bankDraft: restored?.bankDraft, page: restored?.page ?? appState.activePage, width: restored?.width };
	syncMetaModalInputsFromState();
	backdrop.hidden = false;
	const initialTab = document.getElementById('meta-tab-invoice');
	selectInvoiceMetaTab(initialTab);
	refreshIcons();
	document.dispatchEvent(new Event('invoice-meta-edit-opened'));
	if (isInvoiceMetaPreviewingDraft()) paginateAndRenderInvoice();
	initialTab?.focus();
}

function finishMetaModal() {
	document.getElementById('bank-registration-dialog')?.close();
	document.querySelectorAll('[data-direct-bank]').forEach(input => { input.value = ''; });
	document.getElementById('invoice-bank-register-status').textContent = '';
	document.getElementById('issuer-registration-dialog')?.close();
	cancelPendingInvoiceIssuerSelection();
	cancelInvoiceImageOperation();
	closeCropDialog(true);
	closeCustomerPicker();
	invoiceMetaEdit = null;
	const backdrop = document.getElementById('meta-modal-backdrop');
	if (backdrop) backdrop.hidden = true;
	paginateAndRenderInvoice();
	if (lastFocusedBeforeModal?.isConnected) lastFocusedBeforeModal.focus();
	lastFocusedBeforeModal = null;
}

function closeMetaModal() {
	if (!isInvoiceMetaEditing()) return false;
	if (hasInvoiceMetaChanges() && !window.confirm('編集中の変更を破棄しますか？')) return false;
	finishMetaModal();
	return true;
}

function suspendInvoiceMetaEdit() {
	if (!isInvoiceMetaEditing()) return null;
	const edit = hasInvoiceMetaChanges() || invoiceMetaEdit.bankDraft ? { bankDraft: invoiceMetaEdit.bankDraft, meta: cloneStateValue(invoiceMetaEdit.meta),
		page: invoiceMetaEdit.page, width: invoiceMetaEdit.width } : null;
	finishMetaModal();
	return edit;
}

function saveAndCloseMetaModal() {
	if (!isInvoiceMetaEditing()) return;
	if (isInvoiceBankRegistrationPending()) {
		window.alert('振込先の登録結果を確認してから「適用」を押してください。');
		return;
	}
	if (isInvoiceIssuerRegistrationPending()) {
		window.alert('発行者の登録結果を確認してから「適用」を押してください。');
		return;
	}
	if (isInvoiceCustomerRegistrationPending()) {
		window.alert('取引先の登録結果を確認してから「適用」を押してください。');
		return;
	}
	if (pendingInvoiceIssuerSelection || activeCropContext || isInvoiceImageOperationPending()) {
		window.alert('画像処理が完了してから「適用」を押してください。');
		return;
	}
	syncMetaStateFromModalInputs();
	const edit = invoiceMetaEdit;
	appState.meta = cloneStateValue(edit.meta);
	if (edit.width !== undefined && edit.meta.issuerSeal && edit.meta.issuerSealDisplayWidthMm === edit.width) {
		const preference = window.cloudAuthClient?.invoiceEndpoint ? cloudSealWidthPreference : desktopSealWidthPreference;
		preference.set(edit.width);
	}
	finishMetaModal();
	scheduleSave();
}

function handleMetaBackdropClick(event) {
	if (event.target === event.currentTarget) closeMetaModal();
}

function handleGlobalKeydown(event) {
	if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' &&
		(!canUseSavedData() || isInvoiceMetaEditing())) {
		event.preventDefault();
		return;
	}
	if (event.key === 'Escape' && isInvoiceMetaEditing()) {
		if (document.getElementById('issuer-registration-dialog')?.open || document.getElementById('bank-registration-dialog')?.open) return;
		event.preventDefault();
		if (activeCropContext) closeCropDialog(false);
		else if (!document.getElementById('customer-picker-backdrop').hidden) closeCustomerPicker();
		else closeMetaModal();
	}
}

window.addEventListener('beforeunload', event => {
	if (hasInvoiceMetaChanges() || isInvoiceImageOperationPending()) {
		event.preventDefault();
		event.returnValue = false;
	}
});

function syncMetaModalInputsFromState() {
    const meta = getInvoiceEditMeta();
	const metaMap = {
		'meta-client-name': meta.clientName,
		'meta-client-honorific': meta.honorific,
		'meta-client-postal-code': meta.clientPostalCode,
		'meta-client-address': meta.clientAddress,
		'meta-client-phone': meta.clientPhone,
		'meta-client-contact-person': meta.clientContactPerson,
		'meta-subject': meta.subject,
		'meta-issue-date': meta.issueDate,
		'meta-due-date': meta.dueDate,
		'meta-invoice-no': meta.invoiceNo,
		'meta-issuer-name': meta.issuerName,
		'meta-issuer-representative': meta.representative,
		'meta-issuer-postal-code': meta.postalCode,
		'meta-reg-no': meta.regNo,
		'meta-address': meta.address,
		'meta-phone': meta.phone,
		'meta-bank-info': meta.bankInfo,
		'meta-bank-holder': meta.bankHolder,
		'meta-notes': meta.notes
	};
	const keys = Object.keys(metaMap);
	for (let i = 0; i < keys.length; i++) {
		const el = document.getElementById(keys[i]);
		if (el) el.value = metaMap[keys[i]] || ``;
	}
	if (typeof syncIssuerInvoiceSelectors === `function`) syncIssuerInvoiceSelectors();
}

function syncMetaStateFromModalInputs() {
    const meta = getInvoiceEditMeta();
	const fieldMap = {
		'meta-client-name': `clientName`,
		'meta-client-honorific': `honorific`,
		'meta-client-postal-code': `clientPostalCode`,
		'meta-client-address': `clientAddress`,
		'meta-client-phone': `clientPhone`,
		'meta-client-contact-person': `clientContactPerson`,
		'meta-subject': `subject`,
		'meta-issue-date': `issueDate`,
		'meta-due-date': `dueDate`,
		'meta-invoice-no': `invoiceNo`,
		'meta-issuer-name': `issuerName`,
		'meta-issuer-representative': `representative`,
		'meta-issuer-postal-code': `postalCode`,
		'meta-reg-no': `regNo`,
		'meta-address': `address`,
		'meta-phone': `phone`,
		'meta-bank-info': `bankInfo`,
		'meta-bank-holder': `bankHolder`,
		'meta-notes': `notes`
	};
	const ids = Object.keys(fieldMap);
	for (let i = 0; i < ids.length; i++) {
		const el = document.getElementById(ids[i]);
		if (el) {
			meta[fieldMap[ids[i]]] = el.value;
		}
	}
}

function updateMeta(field, val) {
	getInvoiceEditMeta()[field] = val;
	noteInvoiceMetaEdit();
}
