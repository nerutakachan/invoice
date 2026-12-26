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
	syncInvoiceIssuerRegistration();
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
		const accountLabel = invoiceBankText(account) || `銀行情報未入力`;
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
	if (typeof syncInvoiceImageControls === `function`) syncInvoiceImageControls();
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
	if (typeof cancelInvoiceImageOperation === 'function') cancelInvoiceImageOperation();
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
	syncInvoiceImageControls();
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
		getInvoiceEditMeta().issuerBankAccountId = account.id;
		getInvoiceEditMeta().bankInfo = invoiceBankText(account);
		getInvoiceEditMeta().bankHolder = String(account.accountHolder || ``);
	}

	syncMetaModalInputsFromState();
	noteInvoiceMetaEdit();
}

document.addEventListener('DOMContentLoaded', () => {
	if (!window.cloudAuthClient?.masterEndpoint) return;
	document.addEventListener('qa-cloud-masters-state', syncIssuerInvoiceSelectors);
	document.addEventListener('qa-cloud-session', () => {
		uncertainInvoiceIssuers.clear();
		document.getElementById('bank-registration-dialog')?.close();
		document.getElementById('issuer-registration-dialog')?.close();
		document.getElementById('invoice-issuer-register-status').textContent = '';
		cancelPendingInvoiceIssuerSelection();
		syncIssuerInvoiceSelectors();
	});
});

let invoiceIssuerRegistration = null;
const uncertainInvoiceIssuers = new Map();

function isInvoiceIssuerRegistrationPending() {
	return isInvoiceMetaEditing() && invoiceIssuerRegistration?.meta === getInvoiceEditMeta();
}

function canRegisterInvoiceIssuer() {
	return !isInvoiceBankRegistrationPending() && invoiceMasterRegistrationReady();
}

function invoiceMasterRegistrationReady() {
	if (isInvoiceCustomerRegistrationPending()) return false;
	return isInvoiceMetaEditing() && canUseIssuerSettings() && canUseInvoiceMasterSelection() &&
		!issuerStorageHasChanges() && (isCloudIssuerEnvironment() ||
			(storagePersistenceMode === 'ready' && !storageSaveInProgress));
}

function syncInvoiceIssuerRegistration() {
	syncInvoiceBankRegistration();
	const actions = document.getElementById('invoice-issuer-registration');
	if (!actions) return;
	actions.hidden = !canUseInvoiceMasterSelection();
	document.getElementById('register-invoice-issuer-btn').disabled =
		!canRegisterInvoiceIssuer() || isInvoiceIssuerRegistrationPending();
}

document.addEventListener('invoice-meta-edit-opened', () => {
	const hint = !isCloudIssuerEnvironment() && canUseSavedData() && storagePersistenceMode !== 'ready'
		? '永続保存できる管理用フォルダを設定してから登録してください。'
		: issuerStorageHasChanges() ? '事業・個人管理の変更を保存または破棄してから登録してください。' : '';
	document.getElementById('invoice-issuer-register-status').textContent = hint;
	syncInvoiceIssuerRegistration();
});

function invoiceIssuerRecord(meta, excluded) {
	const record = createIssuerRecord();
	Object.assign(record, {
		name: meta.issuerName.trim(), representative: meta.representative, postalCode: meta.postalCode,
		invoiceNumber: meta.regNo, address: meta.address, phone: meta.phone
	});
	for (const { kind, key, label } of invoiceImageFields) {
		const image = meta[key];
		if (!image) continue;
		if (isCloudIssuerEnvironment() && image.versionId) record[kind] = { versionId: image.versionId };
		else if (!isCloudIssuerEnvironment() && image.imageRef) record[kind] = { ...image };
		else excluded.push(label);
	}
	if (record.seal) {
		record.sealDisplayWidth = Number(meta.issuerSealDisplayWidth) || 32;
		if (validSealWidthMm(meta.issuerSealDisplayWidthMm)) setIssuerSealWidth(record, meta.issuerSealDisplayWidthMm);
	}
	return record;
}

function invoiceIssuerMatches(records, data) {
	const number = value => String(value || '').normalize('NFKC').replace(/[\s‐‑−ー-]/g, '').toUpperCase();
	const registration = number(data.invoiceNumber);
	const matches = [];
	const reference = isCloudIssuerEnvironment() ? 'versionId' : 'imageRef';
	for (const record of records) {
		const sameName = record.name.trim() === data.name;
		const sameNumber = registration && registration === number(record.invoiceNumber);
		if (!sameName && !sameNumber) continue;
		const sameText = sameName && ['representative', 'postalCode', 'address', 'phone', 'invoiceNumber']
			.every(key => (record[key] || '').trim() === (data[key] || '').trim());
		const sameImages = invoiceImageFields.every(({ kind }) =>
			(!record[kind] && !data[kind]) || (data[kind] && record[kind]?.[reference] === data[kind][reference]));
		const sameWidth = !data.seal || (Number(record.sealDisplayWidth) === data.sealDisplayWidth &&
			(record.sealDisplayWidthMm ?? undefined) === data.sealDisplayWidthMm);
		matches.push({ record, exact: sameText && sameImages && sameWidth, sameNumber });
	}
	return matches;
}

function confirmInvoiceIssuerRegistration(data, matches, extra) {
	const dialog = document.getElementById('issuer-registration-dialog');
	const form = dialog.querySelector('form');
	form.reset();
	const type = document.getElementById('issuer-registration-type');
	const email = document.getElementById('issuer-registration-email');
	type.value = extra?.type || '';
	email.value = extra?.email || '';
	dialog.returnValue = '';
	const describe = issuer => [issuer.name, issuer.type, issuer.invoiceNumber, issuer.representative,
		issuer.postalCode, issuer.address, issuer.phone, issuer.email, issuer.logo && 'ロゴあり',
		issuer.seal && (issuer.sealDisplayWidthMm ? '印影 ' + issuer.sealDisplayWidthMm + 'mm' : '印影 ' + issuer.sealDisplayWidth + 'px')]
		.filter(Boolean).join(' ／ ');
	const summary = document.getElementById('issuer-registration-summary');
	summary.textContent = describe(data);
	const list = document.getElementById('issuer-registration-candidates');
	list.replaceChildren();
	const choice = document.getElementById('issuer-registration-choice');
	choice.replaceChildren();
	const exact = matches.filter(match => match.exact);
	for (const [index, match] of matches.entries()) {
		const reason = match.exact ? '完全一致' : match.sameNumber ? '登録番号一致' : '同名';
		const item = document.createElement('li');
		item.textContent = (index + 1) + '（' + reason + '）' + describe(match.record);
		list.append(item);
		if (match.exact) choice.add(new Option('候補 ' + (index + 1) + ' を利用', match.record.id));
	}
	const message = document.getElementById('issuer-registration-message');
	message.textContent = exact.length ? '請求書の発行者欄・画像・印影幅が一致しています。既存の登録内容は変わりません。' :
		matches.length ? '同名または同じ登録番号の発行者があります。別の発行者か確認してください。' : '登録方法';
	if (!exact.length) choice.add(new Option(matches.length ? '別の発行者として新規登録' : '新規登録', 'new'));
	if (matches.length) {
		choice.add(new Option('候補を確認して選択してください', ''), 0);
		choice.value = '';
	}
	const extraFields = document.getElementById('issuer-registration-extra');
	extraFields.hidden = extraFields.disabled = Boolean(exact.length);
	document.getElementById('issuer-registration-submit').textContent = exact.length ? '既存の発行者を関連付ける' : '新規登録';
	return new Promise(resolve => {
		dialog.addEventListener('close', () => {
			const result = dialog.returnValue === 'confirmed' && choice.value
				? { id: choice.value, type: type.value.trim(), email: email.value.trim() } : null;
			form.reset();
			summary.textContent = '';
			list.replaceChildren();
			choice.replaceChildren();
			resolve(result);
		}, { once: true });
		dialog.showModal();
	});
}

async function insertLocalInvoiceIssuer(record) {
	companyIssuers.push(record);
	try {
		const result = await persistStorageSnapshot();
		if (result.status !== 'ok') throw new Error(storageFailureMessage(result));
		issuerStorageBaseline = null;
		return record.id;
	} catch (error) {
		const index = companyIssuers.indexOf(record);
		if (index >= 0) companyIssuers.splice(index, 1);
		throw error;
	}
}

async function createCloudInvoiceIssuer(session, data) {
	const fields = cloudIssuerPayload(data);
	// A lost response may mean the insert committed. Reuse its ID for this account and payload only.
	const key = JSON.stringify([session.accountId, fields]);
	const id = uncertainInvoiceIssuers.get(key) || data.id;
	uncertainInvoiceIssuers.set(key, id);
	const result = await window.cloudMasters.create('issuers', id, fields);
	if (!result.records.some(record => record.id === id)) throw new Error('発行者の保存結果を確認できません。');
	uncertainInvoiceIssuers.delete(key);
	return id;
}

async function registerInvoiceIssuer() {
	if (!canRegisterInvoiceIssuer() || isInvoiceIssuerRegistrationPending()) return;
	const meta = getInvoiceEditMeta();
	const status = document.getElementById('invoice-issuer-register-status');
	if (!meta.issuerName.trim()) {
		status.textContent = '発行者名を入力してください。';
		document.getElementById('meta-issuer-name').focus();
		return;
	}
	if (pendingInvoiceIssuerSelection || activeCropContext || isInvoiceImageOperationPending()) {
		status.textContent = '画像処理が完了してから登録してください。';
		return;
	}
	const excluded = [];
	const data = invoiceIssuerRecord(meta, excluded);
	const cloud = isCloudIssuerEnvironment();
	const session = cloud ? window.cloudAuthClient.getQaSession() : null;
	const area = activeManagementAreaId;
	// Image operations replace the image object. Avoid serializing large preview URLs.
	const snapshot = { ...meta };
	const operation = invoiceIssuerRegistration = { meta };
	syncInvoiceCustomerRegistration();
	const current = () => invoiceIssuerRegistration === operation && isInvoiceMetaEditing() &&
		getInvoiceEditMeta() === meta && (cloud ? session === window.cloudAuthClient.getQaSession() : area === activeManagementAreaId);
	const unchanged = () => current() && Object.keys(snapshot).length === Object.keys(meta).length &&
		Object.keys(snapshot).every(key => meta[key] === snapshot[key]) &&
		!pendingInvoiceIssuerSelection && !isInvoiceImageOperationPending() && !activeCropContext;
	syncInvoiceIssuerRegistration();
	status.textContent = '登録状況を確認しています。';
	try {
		if (excluded.length && !window.confirm(excluded.join('・') + 'は旧形式のため引き継げません。該当画像を除外して登録しますか？ キャンセルすると画像を差し替えられます。')) {
			status.textContent = '請求書の画像は変更していません。差し替えてから再度登録してください。';
			return;
		}
		// Read all pages, including records committed before an interrupted response.
		const records = cloud ? await window.cloudMasters.list('issuers') : listActiveIssuers();
		if (!unchanged() || !canRegisterInvoiceIssuer()) {
			if (current()) status.textContent = '編集内容または保存状態が変わりました。もう一度確認してください。';
			return;
		}
		const matches = invoiceIssuerMatches(records, data);
		const choice = await confirmInvoiceIssuerRegistration(data, matches, invoiceMetaEdit.issuerExtra);
		if (!current()) return;
		if (!choice) {
			status.textContent = '登録をキャンセルしました。';
			return;
		}
		if (!unchanged() || !canRegisterInvoiceIssuer()) {
			status.textContent = '編集内容または保存状態が変わりました。もう一度確認してください。';
			return;
		}
		let id = choice.id;
		if (id === 'new') {
			// Optional master-only fields survive a failed save, never enter invoice metadata.
			invoiceMetaEdit.issuerExtra = { type: choice.type, email: choice.email };
			data.type = choice.type;
			data.email = choice.email;
			status.textContent = '発行者を登録中です。';
			id = cloud ? await createCloudInvoiceIssuer(session, data) : await insertLocalInvoiceIssuer(data);
		} else if (!matches.some(match => match.exact && match.record.id === id)) {
			throw new Error('一致する候補を選択してください。');
		} else if (cloud) {
			if (!await window.cloudMasters.reload() || !unchanged()) throw new Error('登録状況を再確認してください。');
			if (!invoiceIssuerMatches(listInvoiceIssuers(), data).some(match => match.exact && match.record.id === id)) {
				throw new Error('登録内容が変わりました。もう一度確認してください。');
			}
			for (const [key, pendingId] of uncertainInvoiceIssuers) {
				if (pendingId === id) uncertainInvoiceIssuers.delete(key);
			}
		}
		if (!current()) return;
		delete invoiceMetaEdit.issuerExtra;
		if (!unchanged() || !canUseInvoiceMasterSelection()) {
			status.textContent = '編集内容が変わったため関連付けを見送りました。マスターをご確認ください。';
			return;
		}
		// Selecting a master copies its fields and clears bank text. Registration only links the draft.
		if (meta.issuerSourceId !== id) meta.issuerBankAccountId = '';
		meta.issuerSourceId = id;
		syncIssuerInvoiceSelectors();
		noteInvoiceMetaEdit();
		status.textContent = choice.id === 'new' ? '発行者マスターに登録しました。' : '登録済みの発行者を関連付けました。';
	} catch (error) {
		if (current()) status.textContent = '登録を確認できませんでした。' + error.message +
			(cloud ? ' 再試行時に登録状況を照合します。' : '');
	} finally {
		if (invoiceIssuerRegistration === operation) invoiceIssuerRegistration = null;
		syncInvoiceCustomerRegistration();
		syncInvoiceIssuerRegistration();
	}
}

// Bank registration has its own draft. Never parse or replace the printable transfer text.
let pendingBankRegistration = null;

function isInvoiceBankRegistrationPending() {
	return isInvoiceMetaEditing() && pendingBankRegistration?.edit === invoiceMetaEdit;
}

function directBankInputs() {
	return [...document.querySelectorAll('[data-direct-bank]')];
}

function readDirectBank() {
	return Object.fromEntries(directBankInputs().map(input => [input.dataset.directBank, input.value.trim()]));
}

function bankDestination(issuer) {
	return [issuer.name || '名称未設定', issuer.invoiceNumber, issuer.address].filter(Boolean).join(' ／ ');
}

function syncInvoiceBankRegistration() {
	const panel = document.getElementById('invoice-bank-registration');
	if (!panel) return;
	panel.hidden = !canUseInvoiceMasterSelection();
	const editing = isInvoiceMetaEditing();
	const meta = getInvoiceEditMeta();
	const issuer = editing && !panel.hidden && findInvoiceIssuer(meta.issuerSourceId);
	const busy = isInvoiceBankRegistrationPending();
	if (editing && !busy && issuer && invoiceMetaEdit.bankTarget !== issuer.id) {
		const status = document.getElementById('invoice-bank-register-status');
		status.textContent = invoiceMetaEdit.bankTarget && invoiceMetaEdit.bankDraft
			? '登録先が変わりました。入力した口座の所属を確認してください。' : '';
		invoiceMetaEdit.bankTarget = issuer.id;
	}
	const available = Boolean(issuer && !busy && !isInvoiceIssuerRegistrationPending() &&
		!pendingInvoiceIssuerSelection && invoiceMasterRegistrationReady());
	document.getElementById('register-invoice-bank-btn').disabled = !available;
	document.getElementById('invoice-bank-destination').textContent = issuer
		? '登録先：' + bankDestination(issuer) + (issuer.name !== meta.issuerName ? '（請求書の発行者名と異なります）' : '')
		: '発行者情報で登録先の発行者を選択または登録してください。';
	for (const input of directBankInputs()) input.disabled = !available;
}

document.addEventListener('DOMContentLoaded', () => {
	const fields = document.getElementById('invoice-bank-fields');
	if (!fields) return;
	for (const input of fields.querySelectorAll('select')) {
		const options = input.dataset.directBank === 'bankType' ? bankTypes : bankAccountTypes;
		input.replaceChildren(new Option('選択してください', ''), ...options.map(value => new Option(value, value)));
	}
	fields.addEventListener('input', event => {
		if (!isInvoiceMetaEditing()) return;
		event.target.setCustomValidity('');
		invoiceMetaEdit.bankDraft = Object.fromEntries(directBankInputs().map(input => [input.dataset.directBank, input.value]));
		document.getElementById('invoice-bank-register-status').textContent = '';
	});
	document.addEventListener('invoice-meta-edit-opened', () => {
		for (const input of directBankInputs()) {
			input.setCustomValidity('');
			input.value = invoiceMetaEdit.bankDraft?.[input.dataset.directBank] ?? '';
		}
		syncInvoiceBankRegistration();
	});
});

function validateDirectBank() {
	for (const field of directBankInputs()) {
		const value = field.value.trim();
		const invalid = !value || /[\x00-\x1f\x7f]/.test(field.value) || (field.maxLength > 0 && value.length > field.maxLength);
		const suffix = field.dataset.directBank === 'bankName' && bankTypes.some(type =>
			type !== 'その他' && (value.endsWith(type) || value.endsWith(type.split('（')[0])));
		field.setCustomValidity(invalid ? '必須項目を正しく入力してください。' : suffix ? '金融機関名から種類を除いてください（例：静岡）。' : '');
		if (!field.reportValidity()) return false;
	}
	return true;
}

function bankRegistrationMatches(issuer, data) {
	const normalize = value => String(value || '').normalize('NFKC').replace(/[\s‐‑−-]/g, '').toUpperCase();
	const matches = [];
	for (const bank of issuer.bankAccounts) {
		const sameNumber = normalize(bank.accountNumber) === normalize(data.accountNumber);
		const sameBank = normalize(bankDisplayName(bank)) === normalize(bankDisplayName(data)) &&
			normalize(bank.branchName) === normalize(data.branchName);
		const sameHolder = normalize(bank.accountHolder) === normalize(data.accountHolder);
		if (!sameNumber && !(sameBank && sameHolder)) continue;
		const exact = sameNumber && sameBank && sameHolder && normalize(bank.accountType) === normalize(data.accountType);
		matches.push({ bank, exact, reason: exact ? '登録済み' : sameNumber ? '同じ口座番号' : '同じ金融機関・支店・名義' });
	}
	return matches;
}

function confirmInvoiceBank(issuer, bank, conflict) {
	const dialog = document.getElementById('bank-registration-dialog');
	const choice = document.getElementById('bank-registration-choice');
	const summary = document.getElementById('bank-registration-summary');
	const candidates = document.getElementById('bank-registration-candidates');
	const matches = bankRegistrationMatches(issuer, bank);
	const existing = matches.some(item => item.exact);
	const describe = item => [item.name, invoiceBankText(item), item.accountHolder].filter(Boolean).join(' ／ ');
	dialog.returnValue = '';
	summary.textContent = '登録先：' + bankDestination(issuer) + '　振込先：' + describe(bank);
	choice.replaceChildren();
	candidates.replaceChildren();
	if (conflict) {
		const latest = document.createElement('li');
		latest.textContent = '現在の登録口座（' + issuer.bankAccounts.length + '件）：' +
			issuer.bankAccounts.map(item => invoiceBankText(item) || item.name || '情報未入力').join(' ／ ');
		candidates.append(latest);
	}
	if (matches.length || conflict) choice.add(new Option('内容を確認して選択してください', ''));
	for (const [index, match] of matches.entries()) {
		const line = document.createElement('li');
		line.textContent = (index + 1) + '（' + match.reason + '）' + describe(match.bank);
		candidates.append(line);
		if (match.exact) choice.add(new Option('候補 ' + (index + 1) + ' を利用', match.bank.id));
	}
	if (!existing) choice.add(new Option(matches.length ? '別口座として追加' : '新規登録', 'new'));
	document.getElementById('bank-registration-message').textContent =
		(conflict ? '他の変更を検出しました。最新の情報で再確認してください。' : '') +
		(existing ? '登録済みの口座を選択してください。' : matches.length ? '重複候補があります。既存口座は変更しません。' : '登録方法');
	document.getElementById('bank-registration-submit').textContent = existing ? '既存口座を関連付ける' : '新規登録';
	return new Promise(resolve => {
		dialog.addEventListener('close', () => {
			const result = dialog.returnValue === 'confirmed' ? choice.value : '';
			choice.replaceChildren();
			summary.textContent = '';
			candidates.replaceChildren();
			resolve(result);
		}, { once: true });
		dialog.showModal();
	});
}

async function appendLocalInvoiceBank(issuer, bank) {
	const previous = issuer.bankAccounts;
	issuer.bankAccounts = [...previous, bank];
	try {
		const result = await persistStorageSnapshot();
		if (result.status !== 'ok') throw new Error(storageFailureMessage(result));
		issuerStorageBaseline = null;
	} catch (error) {
		issuer.bankAccounts = previous;
		throw error;
	}
}

async function registerInvoiceBank() {
	if (isInvoiceBankRegistrationPending() || !invoiceMasterRegistrationReady() || isInvoiceIssuerRegistrationPending() ||
		pendingInvoiceIssuerSelection || isInvoiceImageOperationPending() || activeCropContext) return;
	const edit = invoiceMetaEdit;
	const meta = edit.meta;
	const issuerId = meta.issuerSourceId;
	const status = document.getElementById('invoice-bank-register-status');
	if (!findInvoiceIssuer(issuerId) || !validateDirectBank()) return;
	const fields = readDirectBank();
	const cloud = isCloudIssuerEnvironment();
	const session = cloud ? window.cloudAuthClient.getQaSession() : null;
	const area = activeManagementAreaId;
	const current = () => invoiceMetaEdit === edit && isInvoiceMetaEditing() && edit.meta === meta &&
		(cloud ? window.cloudAuthClient.getQaSession() === session : area === activeManagementAreaId);
	const priorAccount = meta.issuerBankAccountId;
	const unchanged = () => current() && meta.issuerBankAccountId === priorAccount && meta.issuerSourceId === issuerId && !pendingInvoiceIssuerSelection &&
		JSON.stringify(readDirectBank()) === JSON.stringify(fields);
	const operation = pendingBankRegistration = { edit };
	syncInvoiceIssuerRegistration();
	syncInvoiceCustomerRegistration();
	status.textContent = '登録先と口座を確認しています。';
	try {
		let conflict = false;
		while (unchanged()) {
			const issuer = cloud ? await window.cloudMasters.get('issuers', issuerId) : findActiveIssuer(issuerId);
			if (!unchanged()) break;
			if (!issuer || issuer.id !== issuerId || !Array.isArray(issuer.bankAccounts) ||
				issuer.bankAccounts.some(item => !item?.id) || !invoiceMasterRegistrationReady()) {
				throw new Error('登録先を再確認してください。');
			}
			const choice = await confirmInvoiceBank(issuer, fields, conflict);
			if (!unchanged()) break;
			if (!choice) {
				status.textContent = '登録をキャンセルしました。';
				return;
			}
			if (!invoiceMasterRegistrationReady()) throw new Error('保存状態が変わりました。再確認してください。');
			let id = choice;
			if (choice === 'new') {
				if (bankRegistrationMatches(issuer, fields).some(item => item.exact)) return;
				id = createIssuerBankId();
				const bank = { id, name: '', ...fields };
				status.textContent = '振込先を登録中です。';
				if (cloud) {
					// The API deletes omitted accounts. Append to the exact list whose revision was confirmed.
					if (!issuer.revision) throw new Error('更新番号を取得できません。');
					try {
						const saved = await window.cloudMasters.update('issuers', issuerId, issuer.revision,
							{ bankAccounts: [...issuer.bankAccounts, bank] });
						if (!saved.records.some(row => row.id === issuerId && row.bankAccounts.some(item => item.id === id))) {
							throw new Error('保存結果が不明です。');
						}
					} catch (error) {
						if (error.status !== 409 || !unchanged()) throw error;
						conflict = true;
						continue; // Every attempt requires an explicit confirmation with the fresh revision.
					}
				} else await appendLocalInvoiceBank(issuer, bank);
			} else {
				if (!bankRegistrationMatches(issuer, fields).some(item => item.exact && item.bank.id === id)) return;
				if (cloud && !await window.cloudMasters.reload()) throw new Error('登録口座を再確認できません。');
			}
			if (!unchanged() || !canUseInvoiceMasterSelection()) break;
			const savedIssuer = findInvoiceIssuer(issuerId);
			if (!savedIssuer || !bankRegistrationMatches(savedIssuer, fields).some(item => item.exact && item.bank.id === id)) {
				throw new Error('振込先が変更されました。再確認してください。');
			}
			meta.issuerBankAccountId = id;
			delete edit.bankDraft;
			syncIssuerInvoiceSelectors();
			noteInvoiceMetaEdit();
			status.textContent = choice === 'new' ? '振込先マスターに登録しました。' : '登録済みの口座を関連付けました。';
			return;
		}
		if (current()) status.textContent = '編集内容が変わりました。登録状況をご確認ください。';
	} catch (error) {
		if (!current()) return;
		if (cloud && error.status === 404) {
			await window.cloudMasters.reload();
			if (!current()) return;
		}
		status.textContent = '登録を確認できませんでした。' + error.message +
			(cloud ? ' 再操作時に最新の口座を照合します。' : '');
	} finally {
		if (pendingBankRegistration === operation) pendingBankRegistration = null;
		syncInvoiceCustomerRegistration();
		syncInvoiceIssuerRegistration();
	}
}
