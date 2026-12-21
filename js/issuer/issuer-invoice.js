let pendingInvoiceIssuerSelection = null;

function listInvoiceIssuers() {
	return window.cloudAuthClient?.masterEndpoint
		? getCloudMasterDataForInvoice()?.issuers ?? []
		: listActiveIssuers();
}

function findInvoiceIssuer(id) {
	return window.cloudAuthClient?.masterEndpoint
		? listInvoiceIssuers().find(issuer => issuer.id === id)
		: findActiveIssuer(id);
}

function canUseInvoiceMasterSelection() {
	return canUseSavedData() || Boolean(window.cloudAuthClient?.masterEndpoint && getCloudMasterDataForInvoice());
}

function cancelPendingInvoiceIssuerSelection() {
	pendingInvoiceIssuerSelection = null;
}

function syncIssuerInvoiceSelectors() {
	const issuerSelect = document.getElementById(`meta-issuer-source`);
	const bankSelect = document.getElementById(`meta-issuer-bank-account`);
	const issuerStatus = document.getElementById(`meta-issuer-source-status`);
	const bankStatus = document.getElementById(`meta-issuer-bank-status`);
	if (!issuerSelect || !bankSelect) return;

	if (window.cloudAuthClient?.masterEndpoint) {
		const available = canUseInvoiceMasterSelection();
		issuerSelect.closest('[data-saved-data-visible]').hidden = !available;
		bankSelect.closest('[data-saved-data-visible]').hidden = !available;
	}
	const issuers = listInvoiceIssuers();
	const selectedIssuerId = getInvoiceEditMeta().issuerSourceId;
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

	const issuer = findInvoiceIssuer(String(selectedIssuerId));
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
	bankSelect.value = accounts.some(function (account) { return String(account.id) === String(getInvoiceEditMeta().issuerBankAccountId); })
		? String(getInvoiceEditMeta().issuerBankAccountId)
		: ``;
	bankSelect.disabled = accounts.length === 0 || Boolean(pendingInvoiceIssuerSelection);
	if (bankStatus) {
		bankStatus.textContent = !issuer
			? (issuers.length ? `先に発行者を選択してください。` : `発行者マスター未登録です。振込先欄へ直接入力できます。`)
			: accounts.length ? `口座は自動選択されません。振込先欄へコピーする口座を選択してください。` : `登録口座なし。振込先欄へ直接入力できます。`;
	}
	if (typeof refreshInvoiceIssuerSealStatus === `function`) refreshInvoiceIssuerSealStatus();
	syncInvoiceSealWidthControls();
}

function syncInvoiceSealWidthControls() {
	const section = document.getElementById(`meta-issuer-seal-size`);
	if (!section) return;
	const meta = getInvoiceEditMeta();
	section.hidden = !canUseSavedData() || !meta.issuerSeal?.dataUrl;
	if (section.hidden) return;
	const input = document.getElementById(`meta-issuer-seal-width-mm`);
	input.value = initialSealWidthMm(meta.issuerSealDisplayWidthMm, meta.issuerSealDisplayWidth, true, desktopSealWidthPreference);
	const note = document.getElementById(`meta-issuer-seal-width-note`);
	note.hidden = validSealWidthMm(meta.issuerSealDisplayWidthMm);
	note.textContent = note.hidden ? `` : `旧形式の表示幅を保持しています。mm単位で変更するには表示幅を確定してください。`;
	document.getElementById(`meta-issuer-seal-width-status`).textContent = ``;
}

async function confirmInvoiceSealWidth() {
	if (!canUseSavedData() || !getInvoiceEditMeta().issuerSeal?.dataUrl) return;
	const meta = getInvoiceEditMeta();
	const seal = meta.issuerSeal;
	const input = document.getElementById(`meta-issuer-seal-width-mm`);
	const status = document.getElementById(`meta-issuer-seal-width-status`);
	let width;
	try { width = readSealWidthMm(input); }
	catch (error) { status.textContent = error.message; input.focus(); return; }
	const image = await inspectInvoicePreviewImage(seal.dataUrl, true).promise;
	if (getInvoiceEditMeta() !== meta || meta.issuerSeal !== seal || input.valueAsNumber !== width ||
		document.getElementById(`meta-modal-backdrop`).hidden || invoiceSaveInProgress || storageSaveInProgress) return;
	const error = image.loaded ? sealHeightError(width, image.width, image.height) : `印影画像の寸法を確認できませんでした。`;
	if (error) { status.textContent = error; return; }
	meta.issuerSealDisplayWidthMm = width;
	meta.issuerSealDisplayWidth = sealWidthPxFromMm(width);
	rememberInvoiceSealWidth(width, desktopSealWidthPreference);
	syncInvoiceSealWidthControls();
	status.textContent = `印影の表示幅を確定しました。`;
	refreshInvoiceIssuerSealStatus();
	noteInvoiceMetaEdit();
}

function copyIssuerImageToInvoice(image) {
	if (!image || !image.dataUrl) return null;
	if (image.imageRef) return { ...image };
	return {
		dataUrl: String(image.dataUrl),
		sourceDataUrl: String(image.sourceDataUrl || ``),
		name: String(image.name || ``)
	};
}

function applyInvoiceIssuerSelection(value) {
	if (!canUseInvoiceMasterSelection()) return;
	cancelPendingInvoiceIssuerSelection();
	const selectedValue = String(value || ``);
	const issuer = findInvoiceIssuer(selectedValue);
	if (selectedValue && !issuer) return;
	if (!issuer) {
		getInvoiceEditMeta().issuerSourceId = ``;
		getInvoiceEditMeta().issuerBankAccountId = ``;
		syncIssuerInvoiceSelectors();
		noteInvoiceMetaEdit();
		return;
	}
	if (window.cloudAuthClient?.masterEndpoint) return applyCloudInvoiceIssuerSelection(issuer);
	copyInvoiceIssuer(issuer, copyIssuerImageToInvoice(issuer.logo), copyIssuerImageToInvoice(issuer.seal));
}

async function applyCloudInvoiceIssuerSelection(issuer) {
	const session = window.cloudAuthClient.getQaSession();
	const state = appState;
	const meta = getInvoiceEditMeta();
	const previousMeta = JSON.stringify(meta);
	const pending = pendingInvoiceIssuerSelection = {};
	const status = document.getElementById('meta-issuer-source-status');
	const selector = document.getElementById('meta-issuer-source');
	document.getElementById('meta-issuer-bank-account').disabled = true;
	status.textContent = '発行者情報・画像を読み込み中です。';
	const isCurrent = () => pendingInvoiceIssuerSelection === pending && appState === state && getInvoiceEditMeta() === meta &&
		window.cloudAuthClient.getQaSession() === session && !document.getElementById('meta-modal-backdrop').hidden;
	try {
		const images = await Promise.all(['logo', 'seal'].map(async kind => {
			const versionId = issuer[kind]?.versionId;
			return versionId ? { versionId, dataUrl: await loadCloudIssuerImage(session, kind, versionId) } : null;
		}));
		if (!isCurrent()) return;
		if (!canUseInvoiceMasterSelection() || selector.value !== issuer.id || JSON.stringify(meta) !== previousMeta) {
			throw new Error('編集中の内容または管理データが変わりました。請求元を選び直してください。');
		}
		pendingInvoiceIssuerSelection = null;
		copyInvoiceIssuer(issuer, images[0], images[1]);
		document.dispatchEvent(new Event('qa-invoice-master-applied'));
	} catch (error) {
		if (isCurrent()) {
			pendingInvoiceIssuerSelection = null;
			syncIssuerInvoiceSelectors();
			status.textContent = error.message;
		}
	} finally {
		if (pendingInvoiceIssuerSelection === pending) pendingInvoiceIssuerSelection = null;
	}
}

function copyInvoiceIssuer(issuer, logo, seal) {
	getInvoiceEditMeta().issuerSourceId = issuer.id;
	getInvoiceEditMeta().issuerLogo = logo;
	getInvoiceEditMeta().issuerSeal = seal;
	getInvoiceEditMeta().issuerSealDisplayWidth = Number.isFinite(Number(issuer.sealDisplayWidth))
		? Math.max(16, Math.min(96, Number(issuer.sealDisplayWidth)))
		: 32;
	if (validSealWidthMm(issuer.sealDisplayWidthMm)) getInvoiceEditMeta().issuerSealDisplayWidthMm = issuer.sealDisplayWidthMm;
	else delete getInvoiceEditMeta().issuerSealDisplayWidthMm;
	getInvoiceEditMeta().issuerName = String(issuer.name || ``);
	getInvoiceEditMeta().representative = String(issuer.representative || ``);
	getInvoiceEditMeta().postalCode = String(issuer.postalCode || ``);
	getInvoiceEditMeta().regNo = String(issuer.invoiceNumber || ``);
	getInvoiceEditMeta().address = String(issuer.address || ``);
	getInvoiceEditMeta().phone = String(issuer.phone || ``);
	getInvoiceEditMeta().issuerBankAccountId = ``;
	getInvoiceEditMeta().bankInfo = ``;
	getInvoiceEditMeta().bankHolder = ``;
	syncMetaModalInputsFromState();
	noteInvoiceMetaEdit();
}

function applyInvoiceIssuerBankAccount(value) {
	if (!canUseInvoiceMasterSelection() || pendingInvoiceIssuerSelection) return;
	const selectedValue = String(value || ``);
	const issuer = findInvoiceIssuer(String(getInvoiceEditMeta().issuerSourceId));
	const account = selectedValue && issuer && Array.isArray(issuer.bankAccounts)
		? issuer.bankAccounts.find(function (item) { return String(item.id) === selectedValue; })
		: null;
	if (selectedValue && !account) return;

	if (!account) {
		getInvoiceEditMeta().issuerBankAccountId = ``;
		getInvoiceEditMeta().bankInfo = ``;
		getInvoiceEditMeta().bankHolder = ``;
	} else {
		const bankParts = [account.bankName, account.branchName, account.accountType, account.accountNumber].filter(function (part) {
			return String(part || ``).trim() !== ``;
		});
		getInvoiceEditMeta().issuerBankAccountId = account.id;
		getInvoiceEditMeta().bankInfo = bankParts.join(` `);
		getInvoiceEditMeta().bankHolder = String(account.accountHolder || ``);
	}

	syncMetaModalInputsFromState();
	noteInvoiceMetaEdit();
}

document.addEventListener('DOMContentLoaded', () => {
	if (!window.cloudAuthClient?.masterEndpoint) return;
	document.addEventListener('qa-cloud-masters-state', syncIssuerInvoiceSelectors);
	document.addEventListener('qa-cloud-session', () => {
		cancelPendingInvoiceIssuerSelection();
		syncIssuerInvoiceSelectors();
	});
});
