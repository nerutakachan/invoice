/* Settings UI and in-memory settings data. Nothing here is persisted or applied to invoices. */
let settingsModalReturnFocus = null;
const SETTINGS_SECTIONS = new Set([`invoice`, `preview`, `company`, `clients`]);

function openSettingsModal() {
	const backdrop = document.getElementById(`settings-modal-backdrop`);
	if (!backdrop) return;
	settingsModalReturnFocus = document.activeElement;
	selectSettingsSection(`invoice`);
	backdrop.hidden = false;
	if (window.lucide && typeof window.lucide.createIcons === `function`) window.lucide.createIcons();
	const firstTab = document.querySelector(`[data-settings-section="invoice"]`);
	if (firstTab) firstTab.focus();
}

function closeSettingsModal() {
	const backdrop = document.getElementById(`settings-modal-backdrop`);
	if (!backdrop || backdrop.hidden) return;
	if (!canLeaveIssuerSettings()) return;
	backdrop.hidden = true;
	if (settingsModalReturnFocus && typeof settingsModalReturnFocus.focus === `function`) settingsModalReturnFocus.focus();
	settingsModalReturnFocus = null;
}

function selectSettingsSection(sectionId) {
	if (!SETTINGS_SECTIONS.has(sectionId)) return;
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
	if (sectionId === `preview`) syncPreviewControlsFromState();
}

document.addEventListener(`DOMContentLoaded`, function () {
	const backdrop = document.getElementById(`settings-modal-backdrop`);
	const menu = document.querySelector(`#settings-modal-backdrop .settings-menu`);
	const companyRoot = document.getElementById(`company-settings-root`);
	const dataTab = document.getElementById(`settings-tab-data`);
	if (dataTab && typeof window.electronAPI?.onOpenEnvironmentSettings !== `function`) {
		SETTINGS_SECTIONS.add(`data`);
		dataTab.hidden = false;
		bindManagementAreaControls(closeSettingsModal);
	}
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
