let companyIssuers = [];
let selectedIssuerId = null;
let issuerStorageBaseline = null;
let issuerStoragePreviousSelection = null;
let issuerStorageMessage = ``;

function issuerStorageHasChanges() {
	return issuerStorageBaseline !== null && JSON.stringify(issuerStorageBaseline) !== JSON.stringify(companyIssuers);
}

function beginIssuerStorageEdit() {
	if (storagePersistenceMode !== `memory` && issuerStorageBaseline === null) {
		issuerStorageBaseline = cloneStateValue(companyIssuers);
		issuerStoragePreviousSelection = selectedIssuerId;
	}
	issuerStorageMessage = ``;
}

function updateIssuerStorageNotice() {
	const status = document.querySelector(`[data-issuer-storage-status]`);
	if (status) status.textContent = issuerStorageMessage || (issuerStorageHasChanges() ? `未保存の変更があります。` : `未保存の変更はありません。`);
	for (const button of document.querySelectorAll(`[data-issuer-save], [data-issuer-discard]`)) {
		button.disabled = !issuerStorageHasChanges();
	}
}

async function saveIssuerStorageChanges() {
	if (!canUseSavedData()) return;
	if (!issuerStorageHasChanges() || storageSaveInProgress) return;
	const result = await persistStorageSnapshot();
	if (result.status === `ok`) {
		issuerStorageBaseline = null;
		issuerStorageMessage = `発行者情報を保存しました。`;
	} else {
		issuerStorageMessage = storageFailureMessage(result);
	}
	updateIssuerStorageNotice();
}

function discardIssuerStorageChanges() {
	if (!issuerStorageHasChanges() || !window.confirm(`発行者情報の未保存の変更を破棄しますか？`)) return;
	companyIssuers = issuerStorageBaseline;
	selectedIssuerId = issuerStoragePreviousSelection;
	issuerStorageBaseline = null;
	issuerStorageMessage = `未保存の変更を破棄しました。`;
	renderCompanySettings();
}

function canLeaveIssuerSettings() {
	if (!issuerStorageHasChanges()) return true;
	window.alert(`発行者情報の未保存の変更があります。「変更を保存」または「変更を破棄」を選択してください。`);
	return false;
}

const issuerTextFields = [
	[`name`, `発行者名`], [`type`, `発行者の種類`], [`representative`, `代表者名`],
	[`postalCode`, `郵便番号`], [`address`, `住所`], [`phone`, `電話番号`],
	[`email`, `メールアドレス`], [`invoiceNumber`, `インボイス登録番号`]
];
const issuerBankFields = [
	[`name`, `振込先名称`], [`bankName`, `金融機関名`], [`branchName`, `支店名`],
	[`accountType`, `口座種別`], [`accountNumber`, `口座番号`], [`accountHolder`, `口座名義`]
];
const issuerImageFields = new Set([`logo`, `seal`]);

function listActiveIssuers() {
	return companyIssuers.filter(issuer => issuer.areaId === activeManagementAreaId);
}

function findActiveIssuer(id) {
	return companyIssuers.find(issuer => issuer.areaId === activeManagementAreaId && issuer.id === id) || null;
}

function createIssuerRecord() {
	return {
		id: createManagementId(`issuer`, id => companyIssuers.some(issuer => issuer.id === id)),
		areaId: activeManagementAreaId,
		name: ``, type: ``, representative: ``, postalCode: ``, address: ``, phone: ``, email: ``, invoiceNumber: ``,
		bankAccounts: [], logo: null, seal: null, sealDisplayWidth: 32
	};
}

function getSelectedIssuer() {
	return findActiveIssuer(selectedIssuerId);
}

function renderCompanySettings() {
	const root = document.getElementById(`company-settings-root`);
	if (!root) return;
	const selected = getSelectedIssuer();
	const issuerList = listActiveIssuers().map(issuer => `
		<button type="button" class="issuer-list-item${issuer.id === selectedIssuerId ? ` is-active` : ``}" data-issuer-select="${issuer.id}" aria-pressed="${issuer.id === selectedIssuerId}">
			<span>${escapeHtml(issuer.name.trim() || `名称未設定`)}</span><small>${escapeHtml(issuer.type || `発行者`)}</small>
		</button>`).join(``);
	root.innerHTML = `
		<div class="company-settings-heading"><div><h3>事業・個人管理</h3><p>発行者ごとに情報、振込先、ロゴ、印影を管理します。${storagePersistenceMode === `memory` ? `変更内容はメモリ内で保持されます。` : `変更後は「変更を保存」を押してください。`}</p></div>
			<button type="button" class="btn btn-primary btn-sm" data-issuer-add>事業・個人を追加</button></div>
		${storagePersistenceMode === `memory` ? `` : `<div class="company-settings-heading"><span data-issuer-storage-status role="status"></span><div><button type="button" class="btn btn-secondary btn-sm" data-issuer-discard>変更を破棄</button> <button type="button" class="btn btn-primary btn-sm" data-issuer-save>変更を保存</button></div></div>`}
		<div class="company-settings-layout">
			<aside class="issuer-list" aria-label="発行者一覧">${issuerList || `<p class="settings-empty">発行者はまだ登録されていません。</p>`}</aside>
			<div class="issuer-editor">${selected ? renderIssuerEditor(selected) : `<div class="settings-empty issuer-empty">「事業・個人を追加」を押すか、一覧から選択してください。</div>`}</div>
		</div>`;
	if (window.lucide && typeof window.lucide.createIcons === `function`) window.lucide.createIcons();
	updateIssuerStorageNotice();
}

function renderIssuerEditor(issuer) {
	const fields = issuerTextFields.map(([key, label]) => `
		<label class="company-field"><span>${label}</span><input class="carbon-input" type="${key === `email` ? `email` : `text`}" data-issuer-field="${key}" value="${escapeHtml(issuer[key])}" autocomplete="off"></label>`).join(``);
	const banks = issuer.bankAccounts.map(account => `
		<div class="bank-account-card" data-bank-card="${account.id}">
			<div class="bank-account-heading"><strong>${escapeHtml(account.name || account.bankName || `振込先`)}</strong><button type="button" class="btn btn-ghost btn-sm" data-bank-delete="${account.id}">削除</button></div>
			<div class="bank-fields">${issuerBankFields.map(([key, label]) => `<label class="company-field"><span>${label}</span><input class="carbon-input" type="text" data-bank-field="${key}" data-bank-id="${account.id}" value="${escapeHtml(account[key])}" autocomplete="off"></label>`).join(``)}</div>
		</div>`).join(``);
	return `
		<div class="issuer-editor-heading"><h3>${escapeHtml(issuer.name || `新しい発行者`)}</h3><button type="button" class="btn btn-ghost btn-sm" data-issuer-delete>この発行者を削除</button></div>
		<section class="company-section"><h4>基本情報</h4><div class="company-fields">${fields}</div></section>
		<section class="company-section"><div class="company-section-heading"><h4>振込先</h4><button type="button" class="btn btn-secondary btn-sm" data-bank-add>振込先を追加</button></div>${banks || `<p class="settings-empty">振込先は登録されていません。</p>`}</section>
		<section class="company-section"><h4>ロゴ・印影</h4><div class="company-image-grid">${renderImageControl(issuer, `logo`, `ロゴ`)}${renderImageControl(issuer, `seal`, `印影`)}</div>
			<label class="company-field seal-size-field"><span>印影の表示幅（将来の請求書表示用）</span><span class="range-row"><input type="range" min="16" max="96" step="1" data-seal-width value="${issuer.sealDisplayWidth}"><output data-seal-width-output>${issuer.sealDisplayWidth}px</output></span></label>
		</section>`;
}

function handleCompanyClick(event) {
	if (!canUseSavedData()) return;
	const target = event.target.closest(`button`);
	if (!target || storageSaveInProgress) return;
	if (target.hasAttribute(`data-issuer-save`)) { void saveIssuerStorageChanges(); return; }
	if (target.hasAttribute(`data-issuer-discard`)) { discardIssuerStorageChanges(); return; }
	if (target.hasAttribute(`data-issuer-add`)) {
		beginIssuerStorageEdit();
		const issuer = createIssuerRecord();
		companyIssuers.push(issuer);
		selectedIssuerId = issuer.id;
		renderCompanySettings();
		const firstField = document.querySelector(`[data-issuer-field="name"]`);
		if (firstField) firstField.focus();
		return;
	}
	if (target.dataset.issuerSelect) {
		if (!findActiveIssuer(target.dataset.issuerSelect)) return;
		selectedIssuerId = target.dataset.issuerSelect;
		renderCompanySettings();
		return;
	}
	const issuer = getSelectedIssuer();
	if (!issuer) return;
	if (target.hasAttribute(`data-issuer-delete`)) {
		beginIssuerStorageEdit();
		companyIssuers = companyIssuers.filter(item => item !== issuer);
		selectedIssuerId = listActiveIssuers()[0]?.id ?? null;
		renderCompanySettings();
	} else if (target.hasAttribute(`data-bank-add`)) {
		beginIssuerStorageEdit();
		const id = createManagementId(`bank`, id => companyIssuers.some(item => item.bankAccounts.some(account => account.id === id)));
		issuer.bankAccounts.push({ id, name: ``, bankName: ``, branchName: ``, accountType: ``, accountNumber: ``, accountHolder: `` });
		renderCompanySettings();
		const field = document.querySelector(`[data-bank-id="${id}"]`);
		if (field) field.focus();
	} else if (target.dataset.bankDelete) {
		if (!issuer.bankAccounts.some(account => account.id === target.dataset.bankDelete)) return;
		beginIssuerStorageEdit();
		issuer.bankAccounts = issuer.bankAccounts.filter(account => account.id !== target.dataset.bankDelete);
		renderCompanySettings();
	} else if (issuerImageFields.has(target.dataset.imageRemove)) {
		beginIssuerStorageEdit();
		issuer[target.dataset.imageRemove] = null;
		renderCompanySettings();
	} else if (issuerImageFields.has(target.dataset.imageRecrop)) {
		const image = issuer[target.dataset.imageRecrop];
		if (image) openImageCropper(image.sourceDataUrl, target.dataset.imageRecrop, image.name);
	}
}

function handleCompanyInput(event) {
	if (!canUseSavedData()) return;
	const target = event.target;
	const issuer = getSelectedIssuer();
	if (!issuer || storageSaveInProgress) return;
	if (issuerTextFields.some(([key]) => key === target.dataset.issuerField)) {
		beginIssuerStorageEdit();
		issuer[target.dataset.issuerField] = target.value;
		const heading = document.querySelector(`.issuer-editor-heading h3`);
		if (heading) heading.textContent = issuer.name || `新しい発行者`;
		const listItem = document.querySelector(`[data-issuer-select="${issuer.id}"] span`);
		if (listItem) listItem.textContent = issuer.name.trim() || `名称未設定`;
	} else if (issuerBankFields.some(([key]) => key === target.dataset.bankField)) {
		const account = issuer.bankAccounts.find(item => item.id === target.dataset.bankId);
		if (!account) return;
		beginIssuerStorageEdit();
		account[target.dataset.bankField] = target.value;
		const card = target.closest(`[data-bank-card]`);
		const heading = card && card.querySelector(`.bank-account-heading strong`);
		if (heading) heading.textContent = account.name || account.bankName || `振込先`;
	} else if (target.hasAttribute(`data-seal-width`)) {
		beginIssuerStorageEdit();
		issuer.sealDisplayWidth = Number(target.value);
		const output = document.querySelector(`[data-seal-width-output]`);
		if (output) output.value = `${issuer.sealDisplayWidth}px`;
	}
	updateIssuerStorageNotice();
}
