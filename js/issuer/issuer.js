let companyIssuers = [];
let selectedIssuerId = null;
let issuerStorageBaseline = null;
let issuerStoragePreviousSelection = null;
let issuerStorageMessage = ``;
let cloudIssuerEditor = null;
let cloudIssuerSaving = null;
const suspendedIssuerEdits = new Map();

function isCloudIssuerEnvironment() {
	return Boolean(window.cloudAuthClient?.masterEndpoint);
}

function canUseIssuerSettings() {
	return canUseSavedData() || (isCloudIssuerEnvironment() && canUseCloudMasterData() &&
		cloudIssuerEditor?.session === window.cloudAuthClient.getQaSession());
}

function issuerEditorRecords() {
	return isCloudIssuerEnvironment() ? cloudIssuerEditor?.records ?? [] : companyIssuers;
}

function issuerEditorList() {
	return isCloudIssuerEnvironment() ? issuerEditorRecords() : listActiveIssuers();
}

function cloudIssuerHasChanges(editor = cloudIssuerEditor) {
	return Boolean(editor && JSON.stringify(editor.records) !== JSON.stringify(editor.baseline));
}

function cloudIssuerDraftKey(session) {
	return session.accountId ? `account:${session.accountId}` : `session:${session.csrf}`;
}

function resetCloudIssuerEditor(session, records) {
	cloudIssuerEditor = { session, records: cloneStateValue(records), baseline: cloneStateValue(records) };
	if (!records.some(record => record.id === selectedIssuerId)) selectedIssuerId = null;
}

function syncCloudIssuerSettings() {
	const session = window.cloudAuthClient.getQaSession();
	const state = window.cloudMasters.getState();
	if (session && state.phase === 'ready' && !state.writing && !cloudIssuerSaving) {
		if (!cloudIssuerEditor || cloudIssuerEditor.session !== session) {
			const key = cloudIssuerDraftKey(session);
			const suspended = suspendedIssuerEdits.get(key);
			if (suspended) {
				cloudIssuerEditor = { ...suspended, session };
				suspendedIssuerEdits.delete(key);
				issuerStorageMessage = '保留した発行者の編集を復元しました。';
			} else resetCloudIssuerEditor(session, state.data.issuers);
		} else if (!cloudIssuerHasChanges()) resetCloudIssuerEditor(session, state.data.issuers);
	}
	const tab = document.getElementById('settings-tab-company');
	tab.disabled = !canUseIssuerSettings();
	if (!document.getElementById('settings-panel-company').hidden && cloudIssuerEditor?.session === session) {
		renderCompanySettings();
	}
}

if (isCloudIssuerEnvironment()) {
	document.addEventListener('qa-cloud-masters-state', syncCloudIssuerSettings);
	document.addEventListener('qa-cloud-session', ({ detail }) => {
		const { previous, reason } = detail;
		if (previous && cloudIssuerEditor?.session === previous && reason !== 'logout' && cloudIssuerHasChanges()) {
			suspendedIssuerEdits.set(cloudIssuerDraftKey(previous), cloudIssuerEditor);
		}
		cloudIssuerEditor = null;
		cloudIssuerSaving = null;
		clearCloudIssuerImageCache();
		selectedIssuerId = null;
		issuerStorageMessage = '';
		document.getElementById('company-settings-root').replaceChildren();
		// A session boundary must close the private editor even when its draft is being retained.
		if (!document.getElementById('settings-panel-company').hidden) {
			selectSettingsSection('invoice');
			closeSettingsModal();
		}
		syncCloudIssuerSettings();
	});
	window.addEventListener('beforeunload', event => {
		if (cloudIssuerHasChanges() || suspendedIssuerEdits.size || cloudIssuerSaving) {
			event.preventDefault();
			event.returnValue = false;
		}
	});
}

function issuerStorageHasChanges() {
	if (isCloudIssuerEnvironment()) return cloudIssuerHasChanges();
	return issuerStorageBaseline !== null && JSON.stringify(issuerStorageBaseline) !== JSON.stringify(companyIssuers);
}

function beginIssuerStorageEdit() {
	if (!isCloudIssuerEnvironment() && storagePersistenceMode !== `memory` && issuerStorageBaseline === null) {
		issuerStorageBaseline = cloneStateValue(companyIssuers);
		issuerStoragePreviousSelection = selectedIssuerId;
	}
	issuerStorageMessage = ``;
}

function updateIssuerStorageNotice() {
	const status = document.querySelector(`[data-issuer-storage-status]`);
	if (status) status.textContent = issuerStorageMessage || (issuerStorageHasChanges() ? `未保存の変更があります。` : `未保存の変更はありません。`);
	for (const button of document.querySelectorAll(`[data-issuer-save], [data-issuer-discard]`)) {
		button.disabled = !issuerStorageHasChanges() || Boolean(cloudIssuerSaving) ||
			(button.hasAttribute('data-issuer-save') && !canUseIssuerSettings());
	}
}

function cloudIssuerPayload(issuer, previous = null) {
	const data = Object.fromEntries(issuerTextFields.map(([key]) => [key, issuer[key]]));
	data.bankAccounts = issuer.bankAccounts.map(bank => ({ id: bank.id, ...Object.fromEntries(issuerBankFields.map(([key]) => [key, bank[key]])) }));
	for (const kind of issuerImageFields) {
		if (!previous || issuer[kind]?.versionId !== previous[kind]?.versionId) {
			data[kind] = issuer[kind] ? { versionId: issuer[kind].versionId } : null;
		}
	}
	if (!previous || issuer.sealDisplayWidth !== previous.sealDisplayWidth || issuer.sealDisplayWidthMm !== previous.sealDisplayWidthMm) {
		data.sealDisplayWidth = issuer.sealDisplayWidth;
		if (issuer.sealDisplayWidthMm !== undefined) data.sealDisplayWidthMm = issuer.sealDisplayWidthMm;
	}
	return data;
}

async function saveCloudIssuerChanges() {
	const editor = cloudIssuerEditor;
	if (!canUseIssuerSettings() || !cloudIssuerHasChanges(editor) || cloudIssuerSaving || activeCropContext?.confirming) return;
	const prior = new Map(editor.baseline.map(record => [record.id, record]));
	const operations = [];
	for (const issuer of editor.records) {
		const previous = prior.get(issuer.id);
		prior.delete(issuer.id);
		if (previous && JSON.stringify(previous) === JSON.stringify(issuer)) continue;
		const data = cloudIssuerPayload(issuer, previous);
		operations.push(previous ? { op: 'update', id: issuer.id, expectedRevision: previous.revision, data } : { op: 'create', id: issuer.id, data });
	}
	for (const record of prior.values()) operations.push({ op: 'delete', id: record.id, expectedRevision: record.revision });
	if (!operations.length) return;
	cloudIssuerSaving = editor.session;
	issuerStorageMessage = '発行者情報を保存中です。';
	renderCompanySettings();
	try {
		await window.cloudMasters.saveIssuers(operations);
		if (cloudIssuerEditor !== editor || window.cloudAuthClient.getQaSession() !== editor.session) return;
		resetCloudIssuerEditor(editor.session, window.cloudMasters.getState().data.issuers);
		issuerStorageMessage = '発行者情報を保存しました。';
	} catch (error) {
		if (cloudIssuerEditor !== editor) return;
		issuerStorageMessage = error.status === 409 ? `${error.message} 入力内容は保持しています。変更を破棄すると最新情報を再取得します。` : error.message;
	} finally {
		if (cloudIssuerSaving === editor.session) {
			cloudIssuerSaving = null;
			syncCloudIssuerSettings();
		}
	}
}

async function saveIssuerStorageChanges() {
	if (isCloudIssuerEnvironment()) return saveCloudIssuerChanges();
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
	if (isCloudIssuerEnvironment()) {
		if (cloudIssuerSaving || activeCropContext?.confirming) return;
		const session = cloudIssuerEditor.session;
		resetCloudIssuerEditor(session, window.cloudMasters.getState().data?.issuers ?? cloudIssuerEditor.baseline);
		issuerStorageMessage = '未保存の変更を破棄しました。';
		renderCompanySettings();
		void window.cloudMasters.reload();
		return;
	}
	companyIssuers = issuerStorageBaseline;
	selectedIssuerId = issuerStoragePreviousSelection;
	issuerStorageBaseline = null;
	issuerStorageMessage = `未保存の変更を破棄しました。`;
	renderCompanySettings();
}

function canLeaveIssuerSettings() {
	if (cloudIssuerSaving || (isCloudIssuerEnvironment() && activeCropContext?.confirming)) return false;
	if (!issuerStorageHasChanges()) return true;
	window.alert(`発行者情報の未保存の変更があります。「変更を保存」または「変更を破棄」を選択してください。`);
	return false;
}

const issuerTextFields = [
	[`name`, `発行者名`], [`type`, `発行者の種類`], [`representative`, `代表者名`],
	[`postalCode`, `郵便番号`], [`address`, `住所`], [`phone`, `電話番号`],
	[`email`, `メールアドレス`], [`invoiceNumber`, `インボイス登録番号`]
];
const bankTypes = ['銀行', '信用金庫', '信用組合', '農業協同組合（JA）', '労働金庫', '漁業協同組合', 'ゆうちょ銀行', 'その他'];
const bankAccountTypes = ['普通', '当座', '貯蓄', 'その他'];

function bankDisplayName(account) {
	return (account.bankName || '') + (account.bankType || '');
}

function invoiceBankText(account) {
	return [bankDisplayName(account), account.branchName, account.accountType, account.accountNumber]
		.filter(value => String(value || '').trim()).join(' ');
}

function createIssuerBankId() {
	return createManagementId('bank', id => issuerEditorRecords().some(item => item.bankAccounts.some(account => account.id === id)));
}

const issuerBankFields = [
	[`name`, `振込先名称`], [`bankName`, `金融機関名`], [`bankType`, `金融機関の種類`], [`branchName`, `支店名`],
	[`accountType`, `口座種別`], [`accountNumber`, `口座番号`], [`accountHolder`, `口座名義`]
];

// Keep legacy labels and free text intact. Structured accounts use the same choices as the invoice editor.
function renderIssuerBankFields(account) {
	return issuerBankFields.map(([key, label]) => {
		if (key === 'bankType' && !account.bankType) return '';
		if (key === 'name' && account.bankType && !account.name) return '';
		const value = account[key] || '';
		const attrs = 'class="carbon-input" data-bank-field="' + key + '" data-bank-id="' + account.id + '"';
		const options = account.bankType && (key === 'bankType' ? bankTypes : key === 'accountType' && bankAccountTypes);
		const control = options && options.includes(value)
			? '<select ' + attrs + '>' + options.map(item => '<option' + (item === value ? ' selected' : '') + '>' + item + '</option>').join('') + '</select>'
			: '<input ' + attrs + ' type="text" value="' + escapeHtml(value) + '" autocomplete="off">';
		return '<label class="company-field"><span>' + label + '</span>' + control + '</label>';
	}).join('');
}

const issuerImageFields = new Set([`logo`, `seal`]);
const desktopSealWidthPreference = createSealWidthPreference(`invoice-desktop:lastSealWidthMm`);

function initialIssuerSealWidth(issuer) {
	return initialSealWidthMm(issuer.sealDisplayWidthMm, issuer.sealDisplayWidth, Boolean(issuer.seal?.dataUrl || issuer.seal?.versionId),
		isCloudIssuerEnvironment() ? cloudSealWidthPreference : desktopSealWidthPreference);
}

function setIssuerSealWidth(issuer, width) {
	issuer.sealDisplayWidthMm = width;
	issuer.sealDisplayWidth = sealWidthPxFromMm(width);
	(isCloudIssuerEnvironment() ? cloudSealWidthPreference : desktopSealWidthPreference).set(width);
}

function readIssuerSealWidth() {
	return readSealWidthMm(document.querySelector(`[data-seal-width]`));
}

function showIssuerSealWidthStatus(message) {
	const status = document.querySelector(`[data-seal-width-status]`);
	if (status) status.textContent = message;
}

async function confirmIssuerSealWidth(issuer) {
	const input = document.querySelector(`[data-seal-width]`);
	const seal = issuer.seal;
	if (!input || !seal || !canUseIssuerSettings()) return;
	const session = isCloudIssuerEnvironment() ? window.cloudAuthClient.getQaSession() : null;
	const isCurrent = () => issuer === getSelectedIssuer() && issuer.seal === seal && input === document.querySelector(`[data-seal-width]`) &&
		!storageSaveInProgress && !cloudIssuerSaving && !document.getElementById(`settings-modal-backdrop`)?.hidden &&
		(!session || (session === window.cloudAuthClient.getQaSession() && canUseIssuerSettings()));
	let width;
	try { width = readSealWidthMm(input); }
	catch (error) { showIssuerSealWidthStatus(error.message); input.focus(); return; }
	let image;
	try {
		const dataUrl = session ? await loadCloudIssuerImage(session, 'seal', seal.versionId) : seal.dataUrl;
		if (!isCurrent() || input.valueAsNumber !== width) return;
		image = await inspectInvoicePreviewImage(dataUrl, true).promise;
	} catch (error) {
		if (isCurrent()) showIssuerSealWidthStatus(error.message);
		return;
	}
	if (!isCurrent() || input.valueAsNumber !== width) return;
	const error = image.loaded ? sealHeightError(width, image.width, image.height) : `印影画像の寸法を確認できませんでした。`;
	if (error) { showIssuerSealWidthStatus(error); return; }
	beginIssuerStorageEdit();
	setIssuerSealWidth(issuer, width);
	renderCompanySettings();
	showIssuerSealWidthStatus(`印影の表示幅を確定しました。`);
}

function listActiveIssuers() {
	return companyIssuers.filter(issuer => issuer.areaId === activeManagementAreaId);
}

function findActiveIssuer(id) {
	return companyIssuers.find(issuer => issuer.areaId === activeManagementAreaId && issuer.id === id) || null;
}

function createIssuerRecord() {
	return {
		id: createManagementId(`issuer`, id => issuerEditorRecords().some(issuer => issuer.id === id)),
		...(isCloudIssuerEnvironment() ? {} : { areaId: activeManagementAreaId }),
		name: ``, type: ``, representative: ``, postalCode: ``, address: ``, phone: ``, email: ``, invoiceNumber: ``,
		bankAccounts: [], logo: null, seal: null, sealDisplayWidth: 32
	};
}

function getSelectedIssuer() {
	return issuerEditorList().find(issuer => issuer.id === selectedIssuerId) || null;
}

function renderCompanySettings() {
	const root = document.getElementById(`company-settings-root`);
	if (!root) return;
	const selected = getSelectedIssuer();
	const cloudMode = isCloudIssuerEnvironment();
	const explicitSave = cloudMode || storagePersistenceMode !== `memory`;
	const issuerList = issuerEditorList().map(issuer => `
		<button type="button" class="issuer-list-item${issuer.id === selectedIssuerId ? ` is-active` : ``}" data-issuer-select="${issuer.id}" aria-pressed="${issuer.id === selectedIssuerId}">
			<span>${escapeHtml(issuer.name.trim() || `名称未設定`)}</span><small>${escapeHtml(issuer.type || `発行者`)}</small>
		</button>`).join(``);
	root.innerHTML = `
		<div class="company-settings-heading"><div><h3>事業・個人管理</h3><p>発行者ごとに情報、振込先、ロゴ、印影を管理します。${explicitSave ? `変更後は「変更を保存」を押してください。` : `変更内容はメモリ内で保持されます。`}</p></div>
			<button type="button" class="btn btn-primary btn-sm" data-issuer-add>事業・個人を追加</button></div>
		${explicitSave ? `<div class="company-settings-heading"><span data-issuer-storage-status role="status"></span><div><button type="button" class="btn btn-secondary btn-sm" data-issuer-discard>変更を破棄</button> <button type="button" class="btn btn-primary btn-sm" data-issuer-save>変更を保存</button></div></div>` : ``}
		<div class="company-settings-layout">
			<aside class="issuer-list" aria-label="発行者一覧">${issuerList || `<p class="settings-empty">発行者はまだ登録されていません。</p>`}</aside>
			<div class="issuer-editor">${selected ? renderIssuerEditor(selected) : `<div class="settings-empty issuer-empty">「事業・個人を追加」を押すか、一覧から選択してください。</div>`}</div>
		</div>`;
	if (window.lucide && typeof window.lucide.createIcons === `function`) window.lucide.createIcons();
	updateIssuerStorageNotice();
	if (cloudMode && !canUseIssuerSettings()) {
		for (const control of root.querySelectorAll('button:not([data-issuer-discard]), input')) control.disabled = true;
		if (!cloudIssuerSaving) root.querySelector('[data-issuer-storage-status]').textContent = '管理データを利用できません。再取得してください。';
	}
	if (cloudMode && selected && canUseIssuerSettings()) refreshCloudIssuerPreviews(selected);
	if (selected?.seal?.dataUrl && validSealWidthMm(selected.sealDisplayWidthMm)) {
		const seal = selected.seal;
		const width = selected.sealDisplayWidthMm;
		inspectInvoicePreviewImage(seal.dataUrl, true).promise.then(image => {
			if (getSelectedIssuer() !== selected || selected.seal !== seal || selected.sealDisplayWidthMm !== width) return;
			const error = image.loaded ? sealHeightError(width, image.width, image.height) : `印影画像の寸法を確認できませんでした。`;
			if (error) showIssuerSealWidthStatus(error);
		});
	}
}

function renderIssuerEditor(issuer) {
	const fields = issuerTextFields.map(([key, label]) => `
		<label class="company-field"><span>${label}</span><input class="carbon-input" type="${key === `email` ? `email` : `text`}" data-issuer-field="${key}" value="${escapeHtml(issuer[key])}" autocomplete="off"></label>`).join(``);
	const banks = issuer.bankAccounts.map(account => `
		<div class="bank-account-card" data-bank-card="${account.id}">
			<div class="bank-account-heading"><strong>${escapeHtml(account.name || bankDisplayName(account) || `振込先`)}</strong><button type="button" class="btn btn-ghost btn-sm" data-bank-delete="${account.id}">削除</button></div>
			<div class="bank-fields">${renderIssuerBankFields(account)}</div>
		</div>`).join(``);
	return `
		<div class="issuer-editor-heading"><h3>${escapeHtml(issuer.name || `新しい発行者`)}</h3><button type="button" class="btn btn-ghost btn-sm" data-issuer-delete>この発行者を削除</button></div>
		<section class="company-section"><h4>基本情報</h4><div class="company-fields">${fields}</div></section>
		<section class="company-section"><div class="company-section-heading"><h4>振込先</h4><button type="button" class="btn btn-secondary btn-sm" data-bank-add>振込先を追加</button></div>${banks || `<p class="settings-empty">振込先は登録されていません。</p>`}</section>
		<section class="company-section"><h4>ロゴ・印影</h4><div class="company-image-grid">${renderImageControl(issuer, `logo`, `ロゴ`)}${renderImageControl(issuer, `seal`, `印影`)}</div>
			<div class="company-field seal-size-field"><label for="issuer-seal-width-mm">印影の表示幅（mm）</label>
				<div class="range-row"><input id="issuer-seal-width-mm" type="number" min="5" max="30" step="1" required class="carbon-input" data-seal-width value="${initialIssuerSealWidth(issuer)}"><button type="button" class="btn btn-secondary btn-sm" data-seal-width-confirm ${issuer.seal ? `` : `disabled`}>表示幅を確定</button></div>
				${issuer.seal && !validSealWidthMm(issuer.sealDisplayWidthMm) ? `<small>旧形式の表示幅を保持しています。mm単位で変更するには表示幅を確定してください。</small>` : ``}
				<small data-seal-width-status role="status"></small>
			</div>
		</section>`;
}

function handleCompanyClick(event) {
	const target = event.target.closest(`button`);
	if (!target || storageSaveInProgress || cloudIssuerSaving || (isCloudIssuerEnvironment() && activeCropContext?.confirming)) return;
	if (isCloudIssuerEnvironment() && target.hasAttribute(`data-issuer-discard`) && cloudIssuerEditor?.session === window.cloudAuthClient.getQaSession()) { discardIssuerStorageChanges(); return; }
	if (!canUseIssuerSettings()) return;
	if (target.hasAttribute(`data-issuer-save`)) { void saveIssuerStorageChanges(); return; }
	if (target.hasAttribute(`data-issuer-discard`)) { discardIssuerStorageChanges(); return; }
	if (target.hasAttribute(`data-issuer-add`)) {
		beginIssuerStorageEdit();
		const issuer = createIssuerRecord();
		issuerEditorRecords().push(issuer);
		selectedIssuerId = issuer.id;
		renderCompanySettings();
		const firstField = document.querySelector(`[data-issuer-field="name"]`);
		if (firstField) firstField.focus();
		return;
	}
	if (target.dataset.issuerSelect) {
		if (!issuerEditorList().some(record => record.id === target.dataset.issuerSelect)) return;
		selectedIssuerId = target.dataset.issuerSelect;
		renderCompanySettings();
		return;
	}
	const issuer = getSelectedIssuer();
	if (!issuer) return;
	if (target.hasAttribute(`data-seal-width-confirm`)) {
		void confirmIssuerSealWidth(issuer);
	} else if (isCloudIssuerEnvironment() && issuerImageFields.has(target.dataset.imagePreviewRetry)) {
		refreshCloudIssuerPreviews(issuer);
	} else if (target.hasAttribute(`data-issuer-delete`)) {
		beginIssuerStorageEdit();
		if (isCloudIssuerEnvironment()) cloudIssuerEditor.records = cloudIssuerEditor.records.filter(item => item !== issuer);
		else companyIssuers = companyIssuers.filter(item => item !== issuer);
		selectedIssuerId = issuerEditorList()[0]?.id ?? null;
		renderCompanySettings();
	} else if (target.hasAttribute(`data-bank-add`)) {
		beginIssuerStorageEdit();
		const id = createIssuerBankId();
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
		if (image) void recropIssuerImage(issuer, target.dataset.imageRecrop, image);
	}
}

function handleCompanyInput(event) {
	if (!canUseIssuerSettings() || cloudIssuerSaving || (isCloudIssuerEnvironment() && activeCropContext?.confirming)) return;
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
		if (heading) heading.textContent = account.name || bankDisplayName(account) || `振込先`;
	}
	updateIssuerStorageNotice();
}
