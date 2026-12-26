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
		uncertainInvoiceIssuers.clear();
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
	if (isInvoiceCustomerRegistrationPending()) return false;
	return isInvoiceMetaEditing() && canUseIssuerSettings() && canUseInvoiceMasterSelection() &&
		!issuerStorageHasChanges() && (isCloudIssuerEnvironment() ||
			(storagePersistenceMode === 'ready' && !storageSaveInProgress));
}

function syncInvoiceIssuerRegistration() {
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
