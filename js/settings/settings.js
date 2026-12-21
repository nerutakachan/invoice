/* Settings UI and in-memory settings data. Nothing here is persisted or applied to invoices. */
let settingsModalReturnFocus = null;
const SETTINGS_SECTIONS = new Set([`invoice`, `preview`, `company`, `clients`]);
let metaPreviewPreferenceSaving = false;
let memoryMetaPreviewMode = 'realtime';

function validMetaPreviewMode(value) {
	return value === 'realtime' || value === 'confirmed';
}

function metaPreviewLocalKey() {
	return window.electronAPI ? 'invoice-desktop:metaPreviewMode' : 'invoice-web:metaPreviewMode';
}

function getMetaPreviewMode() {
	let value;
	if (window.cloudAuthClient?.masterEndpoint && window.cloudAuthClient.getQaSession()) {
		const state = window.cloudMasters.getState();
		value = state.phase === 'ready' ? state.data?.businessSettings?.settings?.invoiceMetaPreviewMode : undefined;
	} else if (window.electronAPI && canUseSavedData() && storagePersistenceMode !== 'memory') {
		if (storagePersistenceMode === 'ready') value = restoredStorageSettings?.userEnvironmentSettings?.invoiceMetaPreviewMode;
	} else {
		try { value = localStorage.getItem(metaPreviewLocalKey()) ?? memoryMetaPreviewMode; }
		catch { value = memoryMetaPreviewMode; }
	}
	return validMetaPreviewMode(value) ? value : 'realtime';
}

function syncMetaPreviewModeControl() {
	const control = document.getElementById('invoice-meta-preview-mode');
	if (!control) return;
	control.value = getMetaPreviewMode();
	control.disabled = metaPreviewPreferenceSaving || Boolean(window.cloudAuthClient?.masterEndpoint &&
		window.cloudAuthClient.getQaSession() && !canUseCloudMasterData());
}

async function saveMetaPreviewMode(value) {
	if (!validMetaPreviewMode(value) || metaPreviewPreferenceSaving) return;
	const status = document.getElementById('invoice-meta-preview-mode-status');
	const cloud = window.cloudAuthClient;
	const session = cloud?.masterEndpoint ? cloud.getQaSession() : null;
	metaPreviewPreferenceSaving = true;
	syncMetaPreviewModeControl();
	status.textContent = '';
	try {
		if (session) {
			if (!canUseCloudMasterData()) throw new Error('管理データを取得してから設定してください。');
			const record = window.cloudMasters.getState().data.businessSettings;
			await window.cloudMasters.saveBusinessSettings({ ...record.settings, invoiceMetaPreviewMode: value }, record.revision);
			cloud.assertQaSession(session);
		} else if (window.electronAPI && canUseSavedData() && storagePersistenceMode !== 'memory') {
			const previous = restoredStorageSettings;
			const defaults = createStorageData(storageDataSchemaVersion);
			restoredStorageSettings = { ...(previous ?? { businessSettings: defaults.businessSettings }),
				userEnvironmentSettings: { ...(previous?.userEnvironmentSettings ?? defaults.userEnvironmentSettings), invoiceMetaPreviewMode: value } };
			const result = await persistStorageSnapshot();
			if (result.status !== 'ok') {
				restoredStorageSettings = previous;
				throw new Error(storageFailureMessage(result));
			}
		} else {
			memoryMetaPreviewMode = value;
			try { localStorage.setItem(metaPreviewLocalKey(), value); }
			catch { /* The in-memory setting remains usable. */ }
		}
		status.textContent = '設定を保存しました。';
	} catch (error) {
		if (!session || cloud.getQaSession() === session) status.textContent = error.message;
	} finally {
		metaPreviewPreferenceSaving = false;
		syncMetaPreviewModeControl();
		if (isInvoiceMetaEditing()) paginateAndRenderInvoice();
	}
}

function openSettingsModal() {
	const backdrop = document.getElementById(`settings-modal-backdrop`);
	if (!backdrop) return;
	settingsModalReturnFocus = document.activeElement;
	const initialSection = cloudCustomerDraft && canUseCustomerSettings() ? `clients` :
		isCloudIssuerEnvironment() && issuerStorageHasChanges() && canUseIssuerSettings() ? `company` : `invoice`;
	selectSettingsSection(initialSection);
	backdrop.hidden = false;
	if (window.lucide && typeof window.lucide.createIcons === `function`) window.lucide.createIcons();
	const firstTab = document.querySelector(`[data-settings-section="${initialSection}"]`);
	if (firstTab) firstTab.focus();
}

function closeSettingsModal() {
	const backdrop = document.getElementById(`settings-modal-backdrop`);
	if (!backdrop || backdrop.hidden) return;
	if (!canLeaveIssuerSettings() || !canLeaveCustomerSettings()) return;
	backdrop.hidden = true;
	if (settingsModalReturnFocus && typeof settingsModalReturnFocus.focus === `function`) settingsModalReturnFocus.focus();
	settingsModalReturnFocus = null;
}

function selectSettingsSection(sectionId) {
	if (!SETTINGS_SECTIONS.has(sectionId)) return;
	if (sectionId === `company` && !canUseIssuerSettings()) return;
	if (sectionId === `clients` && !canUseCustomerSettings()) return;
	if (sectionId !== `clients` && !canLeaveCustomerSettings()) return;
	if (sectionId !== `company` && !canLeaveIssuerSettings()) return;
	const modal = document.getElementById(`settings-modal-backdrop`);
	if (!modal) return;
	const tabs = modal.querySelectorAll(`[data-settings-section]`);
	for (const tab of tabs) {
		const isActive = tab.dataset.settingsSection === sectionId;
		tab.classList.toggle(`is-active`, isActive);
		tab.setAttribute(`aria-selected`, isActive ? `true` : `false`);
		tab.tabIndex = isActive ? 0 : -1;
	}
	for (const panel of modal.querySelectorAll(`.settings-panel`)) panel.hidden = panel.id !== `settings-panel-${sectionId}`;
	if (sectionId === `company`) renderCompanySettings();
	if (sectionId === `clients`) renderCustomerManager();
	if (sectionId === `preview`) {
		syncPreviewControlsFromState();
		syncMetaPreviewModeControl();
	}
}

document.addEventListener(`DOMContentLoaded`, function () {
	const backdrop = document.getElementById(`settings-modal-backdrop`);
	const menu = document.querySelector(`#settings-modal-backdrop .settings-menu`);
	const companyRoot = document.getElementById(`company-settings-root`);
	document.getElementById('invoice-meta-preview-mode')?.addEventListener('change', event => void saveMetaPreviewMode(event.target.value));
	document.addEventListener('qa-cloud-masters-state', () => {
		syncMetaPreviewModeControl();
		if (isInvoiceMetaEditing()) paginateAndRenderInvoice();
	});
	document.addEventListener('qa-cloud-session', () => {
		document.getElementById('invoice-meta-preview-mode-status').textContent = '';
		syncMetaPreviewModeControl();
	});
	if (backdrop) backdrop.addEventListener(`click`, event => { if (event.target === backdrop) closeSettingsModal(); });
	if (menu) menu.addEventListener(`click`, event => {
		const tab = event.target.closest(`[data-settings-section]`);
		if (tab) selectSettingsSection(tab.dataset.settingsSection);
	});
	if (companyRoot) {
		companyRoot.addEventListener(`click`, handleCompanyClick);
		companyRoot.addEventListener(`input`, handleCompanyInput);
		companyRoot.addEventListener(`change`, handleCompanyChange);
	}
	document.addEventListener(`keydown`, event => {
		if (event.key !== `Escape`) return;
		if (activeCropContext) {
			event.preventDefault();
			closeCropDialog(false);
		} else if (backdrop && !backdrop.hidden) {
			event.preventDefault();
			closeSettingsModal();
		}
	});
});
