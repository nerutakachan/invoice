let lastFocusedBeforeModal = null;

/* ================================
		Metadata Modal Dialog
================================ */
function openMetaModal() {
	const backdrop = document.getElementById(`meta-modal-backdrop`);
	if (!backdrop) return;
	lastFocusedBeforeModal = document.activeElement;
	syncMetaModalInputsFromState();
	backdrop.hidden = false;
	refreshIcons();
	const firstInput = document.getElementById(`meta-client-name`);
	if (firstInput) firstInput.focus();
}

function closeMetaModal() {
	const backdrop = document.getElementById(`meta-modal-backdrop`);
	if (!backdrop || backdrop.hidden) return;
	cancelPendingInvoiceIssuerSelection();
	syncMetaStateFromModalInputs();
	backdrop.hidden = true;
	paginateAndRenderInvoice();
	saveStateNow();
	if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === `function`) {
		lastFocusedBeforeModal.focus();
	}
}

function saveAndCloseMetaModal() {
	cancelPendingInvoiceIssuerSelection();
	syncMetaStateFromModalInputs();
	const backdrop = document.getElementById(`meta-modal-backdrop`);
	if (backdrop) backdrop.hidden = true;
	paginateAndRenderInvoice();
	saveStateNow();
	if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === `function`) {
		lastFocusedBeforeModal.focus();
	}
}

function handleMetaBackdropClick(event) {
	const backdrop = document.getElementById(`meta-modal-backdrop`);
	if (event.target === backdrop) {
		closeMetaModal();
	}
}

function handleGlobalKeydown(event) {
	if (!canUseSavedData() && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === `s`) {
		event.preventDefault();
		return;
	}
	if (event.key === `Escape`) {
		const backdrop = document.getElementById(`meta-modal-backdrop`);
		if (backdrop && !backdrop.hidden) {
			event.preventDefault();
			closeMetaModal();
		}
	}
}

function syncMetaModalInputsFromState() {
	const metaMap = {
		'meta-client-name': appState.meta.clientName,
		'meta-client-honorific': appState.meta.honorific,
		'meta-client-postal-code': appState.meta.clientPostalCode,
		'meta-client-address': appState.meta.clientAddress,
		'meta-client-phone': appState.meta.clientPhone,
		'meta-client-contact-person': appState.meta.clientContactPerson,
		'meta-subject': appState.meta.subject,
		'meta-issue-date': appState.meta.issueDate,
		'meta-due-date': appState.meta.dueDate,
		'meta-invoice-no': appState.meta.invoiceNo,
		'meta-issuer-name': appState.meta.issuerName,
		'meta-issuer-representative': appState.meta.representative,
		'meta-issuer-postal-code': appState.meta.postalCode,
		'meta-reg-no': appState.meta.regNo,
		'meta-address': appState.meta.address,
		'meta-phone': appState.meta.phone,
		'meta-bank-info': appState.meta.bankInfo,
		'meta-bank-holder': appState.meta.bankHolder,
		'meta-notes': appState.meta.notes
	};
	const keys = Object.keys(metaMap);
	for (let i = 0; i < keys.length; i++) {
		const el = document.getElementById(keys[i]);
		if (el) el.value = metaMap[keys[i]] || ``;
	}
	if (typeof syncIssuerInvoiceSelectors === `function`) syncIssuerInvoiceSelectors();
}

function syncMetaStateFromModalInputs() {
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
			appState.meta[fieldMap[ids[i]]] = el.value;
		}
	}
}

function updateMeta(field, val) {
	appState.meta[field] = val;
	paginateAndRenderInvoice();
	scheduleSave();
}
