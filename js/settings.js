/* Settings modal UI only. Settings values are intentionally not persisted or applied. */
let settingsModalReturnFocus = null;

function openSettingsModal() {
	const backdrop = document.getElementById(`settings-modal-backdrop`);
	if (!backdrop) return;
	settingsModalReturnFocus = document.activeElement;
	selectSettingsSection(`invoice`);
	backdrop.hidden = false;
	if (window.lucide && typeof window.lucide.createIcons === `function`) {
		window.lucide.createIcons();
	}
	const firstTab = document.querySelector(`[data-settings-section="invoice"]`);
	if (firstTab) firstTab.focus();
}

function closeSettingsModal() {
	const backdrop = document.getElementById(`settings-modal-backdrop`);
	if (!backdrop || backdrop.hidden) return;
	backdrop.hidden = true;
	if (settingsModalReturnFocus && typeof settingsModalReturnFocus.focus === `function`) {
		settingsModalReturnFocus.focus();
	}
	settingsModalReturnFocus = null;
}

function selectSettingsSection(sectionId) {
	const tabs = document.querySelectorAll(`[data-settings-section]`);
	const panels = document.querySelectorAll(`.settings-panel`);
	for (const tab of tabs) {
		const isActive = tab.dataset.settingsSection === sectionId;
		tab.classList.toggle(`is-active`, isActive);
		tab.setAttribute(`aria-selected`, isActive ? `true` : `false`);
		tab.tabIndex = isActive ? 0 : -1;
	}
	for (const panel of panels) {
		panel.hidden = panel.id !== `settings-panel-${sectionId}`;
	}
}

document.addEventListener(`DOMContentLoaded`, function () {
	const backdrop = document.getElementById(`settings-modal-backdrop`);
	const menu = document.querySelector(`.settings-menu`);
	if (backdrop) {
		backdrop.addEventListener(`click`, function (event) {
			if (event.target === backdrop) closeSettingsModal();
		});
	}
	if (menu) {
		menu.addEventListener(`click`, function (event) {
			const tab = event.target.closest(`[data-settings-section]`);
			if (tab) selectSettingsSection(tab.dataset.settingsSection);
		});
	}
	document.addEventListener(`keydown`, function (event) {
		if (event.key === `Escape` && backdrop && !backdrop.hidden) {
			event.preventDefault();
			closeSettingsModal();
		}
	});
});
