let currentInvoiceId = null;
let currentInvoiceBaseline = null;
let invoiceSaveInProgress = false;
let pendingInvoiceTransition = null;
let invoiceModalReturnFocus = null;
let resetArmTimer = null;
const invoiceUserSettings = { showBundleBadgePreview: false };

function initializeInvoiceUI() {
	invoiceUserSettings.showBundleBadgePreview = Boolean(appState.showBundleBadgePreview);
	setInvoiceBaseline();
	refreshInvoiceStatus();
	const itemSelect = document.getElementById(`select-header-item`);
	const workSelect = document.getElementById(`select-header-work`);
	if (itemSelect && itemSelect.options.length) itemSelect.value = appState.headerItemLabel || itemSelect.options[0].value;
	if (workSelect && workSelect.options.length) workSelect.value = appState.headerWorkLabel || workSelect.options[0].value;
}

function getInvoiceSnapshotKey(state) {
	return JSON.stringify(cloneInvoiceState(state));
}

function setInvoiceBaseline(state) {
	currentInvoiceBaseline = cloneInvoiceState(state || appState);
}

function getInvoiceIsDirty() {
	return currentInvoiceBaseline !== null && getInvoiceSnapshotKey(appState) !== getInvoiceSnapshotKey(currentInvoiceBaseline);
}

/* ================================
		In-Memory Invoice Status
================================ */
function setSaveStatus(text, isSaved, isSaving) {
	const pill = document.getElementById(`save-status-pill`);
	if (!pill) return;
	pill.textContent = text;
	pill.classList.toggle(`is-saved`, Boolean(isSaved));
	pill.classList.toggle(`is-saving`, Boolean(isSaving));
}

function scheduleSave() {
	if (typeof noteInvoiceStateChanged === "function") noteInvoiceStateChanged();
	else setSaveStatus("メモリ内・未保存の変更あり", false, false);
}

async function saveStateNow() {
	if (typeof noteInvoiceStateChanged === "function") noteInvoiceStateChanged();
	return false;
}

function refreshInvoiceStatus(isSaving) {
	const cloud = cloudInvoiceAccess();
	if (!canUseSavedData() && !cloud) {
		setSaveStatus(`簡易モード`, false, false);
		return;
	}
	const destination = cloud ? `クラウド` : storagePersistenceMode === `memory` ? `メモリ内` : `ローカル`;
	if (isSaving || cloud?.isSaving()) {
		setSaveStatus(`${destination}に保存中…`, false, true);
		return;
	}
	if (getInvoiceIsDirty()) {
		setSaveStatus(`${destination}・未保存の変更あり`, false, false);
	} else if (cloud ? cloud.currentId() : currentInvoiceId) {
		setSaveStatus(`${destination}に保存済み`, true, false);
	} else {
		setSaveStatus(`${destination}・新規（未保存）`, false, false);
	}
}

function noteInvoiceStateChanged() {
	invoiceUserSettings.showBundleBadgePreview = Boolean(appState.showBundleBadgePreview);
	if (getInvoiceIsDirty()) cloudInvoiceAccess()?.clearResult();
	refreshInvoiceStatus(invoiceSaveInProgress);
}

function cloudInvoiceAccess() {
	const boundary = window.cloudInvoiceBoundary;
	return boundary?.isAvailable() ? boundary : null;
}

function setInvoiceListBusy(busy) {
	for (const id of ['open-invoice-manager', 'save-invoice-btn', 'invoice-new-btn', 'invoice-manager-save-btn', 'invoice-list-more', 'invoice-transition-save-btn']) {
		const button = document.getElementById(id);
		if (button) button.disabled = busy;
	}
	for (const button of document.querySelectorAll('#invoice-list button, #invoice-manager-backdrop .modal-close-btn')) button.disabled = busy;
}

function clearInvoiceTransientUI() {
	if (typeof selectedIds !== `undefined`) selectedIds.clear();
	if (typeof bundlesAccordionOpen !== `undefined`) bundlesAccordionOpen = false;
	const bundlePanel = document.getElementById(`bundle-creator-panel`);
	if (bundlePanel) bundlePanel.hidden = true;
	const bundleError = document.getElementById(`bundle-creator-error`);
	if (bundleError) bundleError.textContent = ``;
}

function syncInvoiceHeaderSelects() {
	const itemSelect = document.getElementById(`select-header-item`);
	const workSelect = document.getElementById(`select-header-work`);
	if (itemSelect && itemSelect.options.length) itemSelect.value = appState.headerItemLabel || itemSelect.options[0].value;
	if (workSelect && workSelect.options.length) workSelect.value = appState.headerWorkLabel || workSelect.options[0].value;
}

function applyInvoiceState(state, invoiceId) {
	if (typeof isInvoiceMetaEditing === 'function' && isInvoiceMetaEditing()) finishMetaModal();
	appState = state;
	appState.showBundleBadgePreview = invoiceUserSettings.showBundleBadgePreview;
	currentInvoiceId = invoiceId || null;
	setInvoiceBaseline();
	clearInvoiceTransientUI();
	syncFormControlsFromState();
	syncInvoiceHeaderSelects();
	renderAll();
	refreshInvoiceStatus();
}

/* ================================
		Inline Reset
================================ */
function handleResetClick(btn) {
	const cloud = cloudInvoiceAccess();
	if (!btn || pendingInvoiceTransition || invoiceSaveInProgress || cloud?.isBusy()) return;
	const labelSpan = btn.querySelector(`span`);
	if (btn.dataset.armed !== `true`) {
		btn.dataset.armed = `true`;
		btn.classList.add(`btn-danger-armed`);
		if (labelSpan) labelSpan.textContent = `もう一度押して確定`;
		clearTimeout(resetArmTimer);
		resetArmTimer = setTimeout(function () {
			btn.dataset.armed = `false`;
			btn.classList.remove(`btn-danger-armed`);
			if (labelSpan) labelSpan.textContent = `初期データに戻す`;
		}, 3500);
		return;
	}

	clearTimeout(resetArmTimer);
	btn.dataset.armed = `false`;
	btn.classList.remove(`btn-danger-armed`);
	if (labelSpan) labelSpan.textContent = `初期データに戻す`;

	if (cloud) return cloud.reset();
	if (typeof requestInvoiceTransition === `function` && typeof applyInvoiceState === `function`) {
		requestInvoiceTransition(function () {
			applyInvoiceState(createFreshState(), null);
		});
	} else {
		selectedIds.clear();
		appState = createFreshState();
		syncFormControlsFromState();
		renderAll();
	}
}

function openInvoiceManager() {
	const cloud = cloudInvoiceAccess();
	if ((!canUseSavedData() && !cloud) || invoiceSaveInProgress || cloud?.isBusy()) return;
	if (document.body.inert || document.querySelector('.modal-backdrop:not([hidden]), dialog[open]')) return;
	const backdrop = document.getElementById(`invoice-manager-backdrop`);
	if (!backdrop) return;
	invoiceModalReturnFocus = document.activeElement;
	backdrop.hidden = false;
	refreshIcons();
	const firstButton = document.getElementById(`invoice-new-btn`);
	if (cloud) {
		void cloud.loadList().then(() => {
			if (!backdrop.hidden && cloudInvoiceAccess() === cloud && !cloud.isBusy()) firstButton?.focus();
		});
	} else {
		renderInvoiceList();
		firstButton?.focus();
	}
}

function closeInvoiceManager(force = false) {
	if (!force && (invoiceSaveInProgress || cloudInvoiceAccess()?.isBusy())) return;
	const backdrop = document.getElementById(`invoice-manager-backdrop`);
	if (backdrop) backdrop.hidden = true;
	if (invoiceModalReturnFocus && typeof invoiceModalReturnFocus.focus === `function`) invoiceModalReturnFocus.focus();
}

function handleInvoiceManagerBackdropClick(event) {
	if (event.target === event.currentTarget) closeInvoiceManager();
}

function formatInvoiceUpdatedAt(value) {
	const date = new Date(value);
	if (!Number.isFinite(date.getTime())) return `日時不明`;
	return new Intl.DateTimeFormat(`ja-JP`, { year: `numeric`, month: `2-digit`, day: `2-digit`, hour: `2-digit`, minute: `2-digit` }).format(date);
}

function renderInvoiceList(records = listInvoiceRecords(), cloud = false, total = records.length) {
	const list = document.getElementById(`invoice-list`);
	const count = document.getElementById(`invoice-list-count`);
	if (!list) return;
	if (count) count.textContent = `${total}件`;
	if (!records.length) {
		list.innerHTML = `<div class="invoice-list-empty">保存済みの請求書はありません。<br>「新規作成」から作成し、「保存」で${!cloud && storagePersistenceMode === `memory` ? `この画面内に登録` : `登録`}できます。</div>`;
		return;
	}
	list.innerHTML = records.map(function (record) {
		const meta = cloud ? record : record.appState.meta || {};
		const invoiceNo = meta.invoiceNo ? `請求書番号 ${escapeHtml(meta.invoiceNo)}` : `請求書番号未入力`;
		const client = meta.clientName ? escapeHtml(meta.clientName) : `宛先未入力`;
		const subject = meta.subject ? escapeHtml(meta.subject) : `件名未入力`;
		const issueDate = meta.issueDate ? escapeHtml(meta.issueDate) : `発行日未入力`;
		const currentClass = record.id === (cloud ? cloudInvoiceAccess()?.currentId() : currentInvoiceId) ? ` is-current` : ``;
		const title = escapeHtml([meta.invoiceNo, meta.clientName, meta.subject].filter(Boolean).join(' ・ ') || '無題の請求書');
		return `<article class="invoice-list-item${currentClass}">
			<div class="invoice-list-item-main">
				<div class="invoice-list-item-title">${invoiceNo} <span>${client}</span></div>
				<div class="invoice-list-item-subtitle">${subject} ・ ${issueDate}</div>
				<div class="invoice-list-item-updated">更新：${cloud && !record.updatedAt ? `未記録` : formatInvoiceUpdatedAt(record.updatedAt)}</div>
			</div>
			<div class="invoice-list-item-actions">
				<button type="button" class="btn btn-primary btn-sm" aria-label="${title}を開く" data-invoice-open="${escapeHtml(record.id)}">開く</button>
				<button type="button" class="btn btn-ghost btn-sm" data-invoice-delete="${escapeHtml(record.id)}">削除</button>
			</div>
		</article>`;
	}).join(``);
	for (const button of list.querySelectorAll?.('[data-invoice-open]') || []) button.addEventListener('click', () => openInvoiceRecord(button.dataset.invoiceOpen));
	for (const button of list.querySelectorAll?.('[data-invoice-delete]') || []) button.addEventListener('click', () => deleteInvoiceRecordFromList(button.dataset.invoiceDelete));
}

function loadMoreInvoices() {
	return cloudInvoiceAccess()?.loadMore();
}

async function saveCurrentInvoice() {
	if (typeof isInvoiceImageOperationPending === 'function' && isInvoiceImageOperationPending()) return false;
	if (typeof isInvoiceMetaEditing === 'function' && isInvoiceMetaEditing()) return false;
	const cloud = cloudInvoiceAccess();
	if (cloud) return cloud.save();
	if (!canUseSavedData() || invoiceSaveInProgress || storageSaveInProgress || issuerStorageHasChanges()) return false;
	invoiceSaveInProgress = true;
	setInvoiceListBusy(true);
	const targetId = currentInvoiceId;
	const stateSnapshot = cloneInvoiceState(appState);
	refreshInvoiceStatus(true);
	await Promise.resolve();
	const previous = cloneStateValue(invoiceRecords);
	let record;
	try {
		record = saveInvoiceRecord(targetId, stateSnapshot);
		if (!record) throw new Error(`Invoice record no longer exists.`);
		if (storagePersistenceMode !== `memory`) {
			const result = await persistStorageSnapshot();
			if (result.status !== `ok`) throw new Error(storageFailureMessage(result));
		}
	} catch (error) {
		restoreStorageCollection(invoiceRecords, previous);
		invoiceSaveInProgress = false;
		setInvoiceListBusy(false);
		setSaveStatus(`保存に失敗しました`, false, false);
		const status = document.getElementById('storage-startup-status');
		if (status?.textContent === '管理用フォルダに保存しました。') {
			status.textContent = '';
			status.hidden = true;
		}
		if (storagePersistenceMode !== `memory`) window.alert(error.message);
		return false;
	}
	currentInvoiceId = record.id;
	setInvoiceBaseline(stateSnapshot);
	invoiceSaveInProgress = false;
	setInvoiceListBusy(false);
	renderInvoiceList();
	refreshInvoiceStatus();
	return true;
}

function requestInvoiceTransition(transition, save = null) {
	if (typeof isInvoiceImageOperationPending === 'function' && isInvoiceImageOperationPending()) return false;
	if (typeof isInvoiceMetaEditing === 'function' && isInvoiceMetaEditing()) return false;
	if (invoiceSaveInProgress || pendingInvoiceTransition || cloudInvoiceAccess()?.isBusy()) return false;
	if (!getInvoiceIsDirty()) {
		transition();
		return true;
	}
	pendingInvoiceTransition = { transition, save: save ?? saveCurrentInvoice };
	const backdrop = document.getElementById(`invoice-transition-backdrop`);
	const saveButton = document.getElementById(`invoice-transition-save-btn`);
	const canSave = Boolean(save) || canUseSavedData();
	if (saveButton) saveButton.hidden = !canSave;
	if (backdrop) backdrop.hidden = false;
	const firstButton = canSave ? saveButton : document.getElementById(`invoice-transition-discard-btn`);
	if (firstButton) firstButton.focus();
	return true;
}

function setInvoiceTransitionSaving(value) {
	for (const button of document.querySelectorAll('#invoice-transition-backdrop button')) button.disabled = value;
}

function cancelInvoiceTransition(force = false) {
	if (pendingInvoiceTransition?.saving && !force) return;
	if (pendingInvoiceTransition?.saving) setInvoiceTransitionSaving(false);
	pendingInvoiceTransition = null;
	const backdrop = document.getElementById(`invoice-transition-backdrop`);
	if (backdrop) backdrop.hidden = true;
}

function discardAndContinueInvoiceTransition() {
	if (pendingInvoiceTransition?.saving) return;
	const transition = pendingInvoiceTransition?.transition;
	cancelInvoiceTransition();
	return transition?.();
}

async function saveAndContinueInvoiceTransition() {
	const pending = pendingInvoiceTransition;
	if (!pending || pending.saving || invoiceSaveInProgress || cloudInvoiceAccess()?.isBusy()) return;
	pending.saving = true;
	setInvoiceTransitionSaving(true);
	try {
		if (!await pending.save() || pendingInvoiceTransition !== pending || getInvoiceIsDirty()) return;
	} finally {
		if (pendingInvoiceTransition === pending) {
			pending.saving = false;
			setInvoiceTransitionSaving(false);
		}
	}
	cancelInvoiceTransition();
	return pending.transition();
}

function createNewInvoice() {
	const cloud = cloudInvoiceAccess();
	if (cloud) return cloud.create();
	if (!canUseSavedData()) return;
	requestInvoiceTransition(function () {
		applyInvoiceState(createNewInvoiceState(), null);
		closeInvoiceManager();
	});
}

function openInvoiceRecord(id) {
	const cloud = cloudInvoiceAccess();
	if (cloud) return cloud.open(id);
	if (!canUseSavedData()) return;
	if (id === currentInvoiceId) {
		closeInvoiceManager();
		return;
	}
	let state;
	try {
		const record = getInvoiceRecord(id);
		if (!record) throw new Error(`請求書が見つかりません。`);
		state = hydrateSavedState(record.appState);
	} catch (error) {
		window.alert(`請求書を復元できませんでした。\n${error.message}`);
		return;
	}
	requestInvoiceTransition(function () {
		applyInvoiceState(state, id);
		closeInvoiceManager();
	});
}

function deleteInvoiceRecordFromList(id) {
	const cloud = cloudInvoiceAccess();
	if ((!cloud && !canUseSavedData()) || cloud?.isBusy()) return;
	const record = cloud ? cloud.getRecord(id) : getInvoiceRecord(id);
	if (!record) return;
	const meta = cloud ? record : record.appState.meta || {};
	const label = meta.invoiceNo || meta.clientName || `この請求書`;
	if (!window.confirm(`「${label}」を請求書一覧から削除しますか？`)) return;
	if (cloud) return cloud.remove(id);
	const remove = async function () {
		if (storageSaveInProgress || issuerStorageHasChanges()) return;
		const previous = cloneStateValue(invoiceRecords);
		if (!removeInvoiceRecord(id)) return;
		if (storagePersistenceMode !== `memory`) {
			const result = await persistStorageSnapshot();
			if (result.status !== `ok`) {
				restoreStorageCollection(invoiceRecords, previous);
				window.alert(storageFailureMessage(result));
				return;
			}
		}
		if (id === currentInvoiceId) {
			applyInvoiceState(createNewInvoiceState(), null);
		}
		renderInvoiceList();
	};
	if (id === currentInvoiceId) requestInvoiceTransition(remove);
	else remove();
}

document.addEventListener(`DOMContentLoaded`, initializeInvoiceUI);
document.addEventListener('keydown', event => {
	if (event.key !== 'Escape' || !cloudInvoiceAccess()) return;
	if (!document.getElementById('invoice-manager-backdrop')?.hidden && document.getElementById('invoice-transition-backdrop')?.hidden) {
		event.preventDefault();
		closeInvoiceManager();
	}
});
