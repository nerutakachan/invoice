function syncIssuerInvoiceSelectors() {
	const issuerSelect = document.getElementById(`meta-issuer-source`);
	const bankSelect = document.getElementById(`meta-issuer-bank-account`);
	const issuerStatus = document.getElementById(`meta-issuer-source-status`);
	const bankStatus = document.getElementById(`meta-issuer-bank-status`);
	if (!issuerSelect || !bankSelect) return;

	const issuers = typeof companyIssuers !== `undefined` ? companyIssuers : [];
	const selectedIssuerId = appState.meta.issuerSourceId;
	issuerSelect.replaceChildren(new Option(`発行者を選択（手入力情報は保持）`, ``));
	issuers.forEach(function (issuer) {
		const option = new Option(issuer.name || `名称未設定`, String(issuer.id));
		if (issuer.type) option.textContent += `（${issuer.type}）`;
		issuerSelect.add(option);
	});
	issuerSelect.value = issuers.some(function (issuer) { return String(issuer.id) === String(selectedIssuerId); })
		? String(selectedIssuerId)
		: ``;
	issuerSelect.disabled = issuers.length === 0;
	if (issuerStatus) {
		issuerStatus.textContent = issuers.length
			? `選択時点の情報を請求書へコピーします。以後、マスターとは連動しません。`
			: `発行者マスター未登録です。発行者欄へ直接入力できます。`;
	}

	const issuer = issuers.find(function (item) { return String(item.id) === String(appState.meta.issuerSourceId); }) || null;
	const accounts = issuer && Array.isArray(issuer.bankAccounts) ? issuer.bankAccounts : [];
	bankSelect.replaceChildren(new Option(`口座を選択（振込先欄は手入力できます）`, ``));
	accounts.forEach(function (account) {
		const bankParts = [account.bankName, account.branchName, account.accountType, account.accountNumber].filter(function (part) {
			return String(part || ``).trim() !== ``;
		});
		const accountLabel = bankParts.join(` `) || `銀行情報未入力`;
		const option = new Option(account.name ? `${account.name} — ${accountLabel}` : accountLabel, String(account.id));
		bankSelect.add(option);
	});
	bankSelect.value = accounts.some(function (account) { return String(account.id) === String(appState.meta.issuerBankAccountId); })
		? String(appState.meta.issuerBankAccountId)
		: ``;
	bankSelect.disabled = accounts.length === 0;
	if (bankStatus) {
		bankStatus.textContent = !issuer
			? (issuers.length ? `先に発行者を選択してください。` : `発行者マスター未登録です。振込先欄へ直接入力できます。`)
			: accounts.length ? `口座は自動選択されません。振込先欄へコピーする口座を選択してください。` : `登録口座なし。振込先欄へ直接入力できます。`;
	}
	if (typeof refreshInvoiceIssuerSealStatus === `function`) refreshInvoiceIssuerSealStatus();
}

function copyIssuerImageToInvoice(image) {
	if (!image || !image.dataUrl) return null;
	return {
		dataUrl: String(image.dataUrl),
		sourceDataUrl: String(image.sourceDataUrl || ``),
		name: String(image.name || ``)
	};
}

function applyInvoiceIssuerSelection(value) {
	const selectedValue = String(value || ``);
	const issuer = selectedValue && typeof companyIssuers !== `undefined`
		? companyIssuers.find(function (item) { return String(item.id) === selectedValue; })
		: null;
	if (!issuer) {
		appState.meta.issuerSourceId = ``;
		appState.meta.issuerBankAccountId = ``;
		syncIssuerInvoiceSelectors();
		scheduleSave();
		return;
	}

	appState.meta.issuerSourceId = issuer.id;
	appState.meta.issuerLogo = copyIssuerImageToInvoice(issuer.logo);
	appState.meta.issuerSeal = copyIssuerImageToInvoice(issuer.seal);
	appState.meta.issuerSealDisplayWidth = Number.isFinite(Number(issuer.sealDisplayWidth))
		? Math.max(16, Math.min(96, Number(issuer.sealDisplayWidth)))
		: 32;
	appState.meta.issuerName = String(issuer.name || ``);
	appState.meta.representative = String(issuer.representative || ``);
	appState.meta.postalCode = String(issuer.postalCode || ``);
	appState.meta.regNo = String(issuer.invoiceNumber || ``);
	appState.meta.address = String(issuer.address || ``);
	appState.meta.phone = String(issuer.phone || ``);
	appState.meta.issuerBankAccountId = ``;
	appState.meta.bankInfo = ``;
	appState.meta.bankHolder = ``;
	syncMetaModalInputsFromState();
	paginateAndRenderInvoice();
	scheduleSave();
}

function applyInvoiceIssuerBankAccount(value) {
	const selectedValue = String(value || ``);
	const issuer = typeof companyIssuers !== `undefined`
		? companyIssuers.find(function (item) { return String(item.id) === String(appState.meta.issuerSourceId); })
		: null;
	const account = selectedValue && issuer && Array.isArray(issuer.bankAccounts)
		? issuer.bankAccounts.find(function (item) { return String(item.id) === selectedValue; })
		: null;

	if (!account) {
		appState.meta.issuerBankAccountId = ``;
		appState.meta.bankInfo = ``;
		appState.meta.bankHolder = ``;
	} else {
		const bankParts = [account.bankName, account.branchName, account.accountType, account.accountNumber].filter(function (part) {
			return String(part || ``).trim() !== ``;
		});
		appState.meta.issuerBankAccountId = account.id;
		appState.meta.bankInfo = bankParts.join(` `);
		appState.meta.bankHolder = String(account.accountHolder || ``);
	}

	syncMetaModalInputsFromState();
	paginateAndRenderInvoice();
	scheduleSave();
}
