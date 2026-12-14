(function () {
	const license = window.electronAPI?.license;
	if (!license) return;

	const dialog = document.getElementById(`product-key-dialog`);
	const form = document.getElementById(`product-key-form`);
	const input = document.getElementById(`product-key-input`);
	const error = document.getElementById(`product-key-error`);
	const submit = document.getElementById(`product-key-submit`);
	const cancel = document.getElementById(`product-key-cancel`);

	cancel.addEventListener(`click`, () => dialog.close());
	dialog.addEventListener(`cancel`, event => { if (submit.disabled) event.preventDefault(); });
	dialog.addEventListener(`close`, () => form.reset());
	form.addEventListener(`submit`, async event => {
		event.preventDefault();
		if (submit.disabled) return;
		submit.disabled = cancel.disabled = input.disabled = true;
		error.hidden = true;
		try {
			const result = await license.activateProductKey(input.value);
			if (result === `ok`) {
				dialog.close();
				return;
			}
			error.textContent = result === `invalid`
				? `製品キーを認証できません。購入時に届いた製品キーを確認してください。`
				: `認証情報を保存できませんでした。`;
		} catch {
			error.textContent = `製品キーを認証できませんでした。`;
		} finally {
			submit.disabled = cancel.disabled = input.disabled = false;
		}
		error.hidden = false;
		input.focus();
	});

	const unsubscribe = license.onOpenProductKey(() => {
		if (document.body.inert || document.querySelector(`.modal-backdrop:not([hidden]), dialog[open]`)) return;
		form.reset();
		error.hidden = true;
		dialog.showModal();
	});
	window.addEventListener(`unload`, unsubscribe, { once: true });
})();
