(function () {
	const sections = new Set([
		`general`,
		`display`,
		`operation`,
		`print`,
		`storage`,
		`backup`,
		`notifications`
	]);
	const backdrop = document.getElementById(`environment-settings-backdrop`);
	const dialog = document.getElementById(`environment-settings-dialog`);
	if (!backdrop || !dialog) return;

	let returnFocus = null;

	function selectSection(sectionId) {
		if (!sections.has(sectionId)) return;
		const tabs = dialog.querySelectorAll(`[data-environment-section]`);
		for (const tab of tabs) {
			const isActive = tab.dataset.environmentSection === sectionId;
			tab.classList.toggle(`is-active`, isActive);
			tab.setAttribute(`aria-selected`, isActive ? `true` : `false`);
			tab.tabIndex = isActive ? 0 : -1;
		}
		for (const panel of dialog.querySelectorAll(`[role="tabpanel"]`)) {
			panel.hidden = panel.id !== `environment-panel-${sectionId}`;
		}
	}

	function closeEnvironmentSettings() {
		if (backdrop.hidden) return;
		backdrop.hidden = true;
		if (returnFocus && returnFocus.isConnected && typeof returnFocus.focus === `function`) returnFocus.focus();
		returnFocus = null;
	}

	function openEnvironmentSettings() {
		if (document.body.inert) return;
		const settingsBackdrop = document.getElementById(`settings-modal-backdrop`);
		if (settingsBackdrop && !settingsBackdrop.hidden && typeof window.closeSettingsModal === `function`) {
			window.closeSettingsModal();
			if (!settingsBackdrop.hidden) return;
		}
		returnFocus = document.activeElement;
		selectSection(`general`);
		backdrop.hidden = false;
		if (window.lucide && typeof window.lucide.createIcons === `function`) window.lucide.createIcons();
		const firstTab = dialog.querySelector(`[data-environment-section="general"]`);
		if (firstTab) firstTab.focus();
	}

	const menu = dialog.querySelector(`[role="tablist"]`);
	if (menu) {
		menu.addEventListener(`click`, event => {
			const tab = event.target.closest(`[data-environment-section]`);
			if (tab && dialog.contains(tab)) selectSection(tab.dataset.environmentSection);
		});
	}

	const closeButton = dialog.querySelector(`[data-environment-settings-close]`);
	if (closeButton) closeButton.addEventListener(`click`, closeEnvironmentSettings);
	backdrop.addEventListener(`click`, event => {
		if (event.target === backdrop) closeEnvironmentSettings();
	});
	document.addEventListener(`keydown`, event => {
		if (event.key === `Escape` && !backdrop.hidden) {
			event.preventDefault();
			event.stopImmediatePropagation();
			closeEnvironmentSettings();
		}
	}, true);

	const electronAPI = window.electronAPI;
	if (electronAPI && typeof electronAPI.onOpenEnvironmentSettings === `function`) {
		const areaSection = document.getElementById(`desktop-management-area`);
		const areaControl = document.getElementById(`management-area-control`);
		const areaSelect = document.getElementById(`management-area-select`);
		const createArea = document.getElementById(`management-area-create-btn`);
		if (areaSection && areaControl && areaSelect && createArea) {
			areaSection.append(areaControl);
			areaSection.hidden = false;
			areaSelect.onchange = () => handleManagementAreaSelection(areaSelect, closeEnvironmentSettings);
			createArea.onclick = () => openManagementAreaCreation(closeEnvironmentSettings);
		}
		const unsubscribe = electronAPI.onOpenEnvironmentSettings(openEnvironmentSettings);
		if (typeof unsubscribe === `function`) window.addEventListener(`unload`, unsubscribe, { once: true });
	}
})();
