(function () {
	const trigger = document.getElementById(`open-usage-help`);
	const settings = document.getElementById(`settings-modal-backdrop`);
	const dialog = document.getElementById(`usage-help-dialog`);
	if (!trigger || !settings || !dialog) return;

	let returnToSettings = false;

	function openUsageHelp() {
		if (document.body.inert || activeCropContext ||
			document.querySelector(`.modal-backdrop:not([hidden]):not(#settings-modal-backdrop), dialog[open]`)) return;
		returnToSettings = !settings.hidden;
		// Suspend settings in place so the current tab and edits survive.
		if (returnToSettings) settings.hidden = true;
		dialog.showModal();
	}

	dialog.addEventListener(`close`, () => {
		if (!returnToSettings) return;
		returnToSettings = false;
		settings.hidden = false;
		trigger.focus();
	});
	trigger.addEventListener(`click`, openUsageHelp);

	const unsubscribe = window.electronAPI?.onOpenUsageHelp?.(openUsageHelp);
	if (typeof unsubscribe === `function`) window.addEventListener(`unload`, unsubscribe, { once: true });
})();
