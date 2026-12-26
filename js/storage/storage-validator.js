const storageValidatorInvoiceData = typeof module !== `undefined` && module.exports
	? require(`../common/invoice-data`)
	: { EMPTY_INVOICE_META, isInvoiceEntryId, hydrateSavedState };
const storageValidatorSealWidth = typeof module !== `undefined` && module.exports
	? require(`../common/seal-dimensions`).validSealWidthMm
	: validSealWidthMm;

function isStorageObject(value) {
	if (value === null || typeof value !== `object`) return false;
	const prototype = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

function validateStorageData(data, { allowImageReferences = false } = {}) {
	if (!isStorageObject(data)) {
		return { valid: false, errors: [{ path: `$`, message: `保存データはオブジェクトで指定してください。` }] };
	}
	if (!Object.hasOwn(data, `schemaVersion`) || !Number.isSafeInteger(data.schemaVersion) || data.schemaVersion < 1) {
		return { valid: false, errors: [{ path: `schemaVersion`, message: `形式バージョンには正の整数が必要です。` }] };
	}
	switch (data.schemaVersion) {
		case 1:
		case 2:
			return validateStorageRecords(data, allowImageReferences);
		default:
			return { valid: false, errors: [{ path: `schemaVersion`, message: `形式バージョン ${data.schemaVersion} には対応していません。` }] };
	}
}

function validateStorageRecords(data, allowImageReferences) {
	const accountScoped = data.schemaVersion === 2;
	const areaLabel = accountScoped ? `アカウント` : `管理領域`;
	const { EMPTY_INVOICE_META, isInvoiceEntryId, hydrateSavedState } = storageValidatorInvoiceData;
	const errors = [];
	const ids = new Set();
	const ancestors = new Set();
	const text = value => typeof value === `string`;
	const boolean = value => typeof value === `boolean`;
	const reference = value => text(value) || isInvoiceEntryId(value);
	const amount = value => Number.isFinite(value) || (text(value) && Number.isFinite(Number(value)));
	const addError = (path, message) => errors.push({ path, message });

	function checkValue(value, path) {
		if (value === null || text(value) || boolean(value) || Number.isFinite(value)) return;
		if (!Array.isArray(value) && !isStorageObject(value)) {
			addError(path, `保存できる値（文字列、数値、真偽値、null、配列、オブジェクト）が必要です。`);
			return;
		}
		if (ancestors.has(value)) {
			addError(path, `循環参照は保存できません。`);
			return;
		}
		ancestors.add(value);
		for (const [key, entry] of Object.entries(value)) {
			checkValue(entry, Array.isArray(value) ? `${path}[${key}]` : `${path}.${key}`);
		}
		ancestors.delete(value);
	}

	function checkFields(record, path, fields, predicate, typeLabel, required = false) {
		for (const field of fields) {
			if (!Object.hasOwn(record, field)) {
				if (required) addError(`${path}.${field}`, `必須項目がありません。`);
			} else if (!predicate(record[field])) {
				addError(`${path}.${field}`, `${typeLabel}が必要です。`);
			}
		}
	}

	function checkRecords(list, path, prefix, checkRecord) {
		const recordIds = new Set();
		if (!Array.isArray(list)) {
			addError(path, `レコードの配列が必要です。`);
			return recordIds;
		}
		const pattern = new RegExp(`^${prefix}_[0-9a-f]{32}$`);
		for (const [index, record] of list.entries()) {
			const entryPath = `${path}[${index}]`;
			if (!isStorageObject(record)) {
				addError(entryPath, `レコードはオブジェクトで指定してください。`);
				continue;
			}
			if (!text(record.id) || !pattern.test(record.id)) {
				addError(`${entryPath}.id`, `${prefix}_ で始まる管理IDが必要です。`);
			} else if (ids.has(record.id)) {
				addError(`${entryPath}.id`, `管理ID ${record.id} が重複しています。`);
			} else {
				ids.add(record.id);
				recordIds.add(record.id);
			}
			if (checkRecord) checkRecord(record, entryPath);
		}
		return recordIds;
	}

	function checkImage(value, path) {
		if (value === undefined || value === null) return;
		if (!isStorageObject(value)) {
			addError(path, `画像データはオブジェクトで指定してください。`);
			return;
		}
		if (allowImageReferences && Object.hasOwn(value, `imageRef`)) {
			checkFields(value, path, [`imageRef`], id => text(id) && /^[0-9a-f-]{36}$/.test(id), `画像の参照ID`, true);
			checkFields(value, path, [`hasOriginal`], boolean, `真偽値`, true);
			checkFields(value, path, [`name`], text, `文字列`);
			checkFields(value, path, [`dataUrl`], url => text(url) && url.startsWith(`data:image/`), `画像のデータURL`);
			return;
		}
		checkFields(value, path, [`dataUrl`], url => text(url) && url.startsWith(`data:image/`), `画像のデータURL`, true);
		checkFields(value, path, [`sourceDataUrl`, `name`], text, `文字列`);
	}

	function checkSnapshot(snapshot, path) {
		try {
			hydrateSavedState(snapshot);
		} catch (error) {
			addError(path, error.message);
			return;
		}
		checkFields(snapshot, path, [`globalMargin`], Number.isFinite, `数値`);
		checkFields(snapshot, path, [`pad25Rows`, `showBundleBadgePreview`], boolean, `真偽値`);
		checkFields(snapshot, path, [`paperSize`], size => size === `A4` || size === `B5`, `A4 または B5`);
		checkFields(snapshot, path, [`headerItemLabel`, `headerWorkLabel`], text, `文字列`);
		checkFields(snapshot, path, [`nextItemId`, `nextBundleId`], isInvoiceEntryId, `正の整数`);
		for (const [index, item] of snapshot.items.entries()) {
			const itemPath = `${path}.items[${index}]`;
			checkFields(item, itemPath, [`name`, `qty`, `note`], text, `文字列`);
			checkFields(item, itemPath, [`cost`, `labor`], amount, `数値または数値の文字列`);
			checkFields(item, itemPath, [`marginOverride`], value => value === null || amount(value), `数値、数値の文字列、または null`);
		}
		for (const [index, bundle] of (snapshot.bundles ?? []).entries()) {
			checkFields(bundle, `${path}.bundles[${index}]`, [`name`], text, `文字列`);
		}
		if (!snapshot.meta) return;
		const metaPath = `${path}.meta`;
		const referenceFields = [`customerId`, `issuerSourceId`, `issuerBankAccountId`];
		const imageFields = [`issuerLogo`, `issuerSeal`];
		const textFields = Object.keys(EMPTY_INVOICE_META).filter(key => !referenceFields.includes(key) && !imageFields.includes(key) && key !== `issuerSealDisplayWidth`);
		checkFields(snapshot.meta, metaPath, textFields, text, `文字列`);
		// Historical source IDs do not need a live master record.
		checkFields(snapshot.meta, metaPath, referenceFields, reference, `参照元ID（文字列または旧数値ID）`);
		checkFields(snapshot.meta, metaPath, [`issuerSealDisplayWidth`], amount, `数値または数値の文字列`);
		checkFields(snapshot.meta, metaPath, [`issuerSealDisplayWidthMm`], storageValidatorSealWidth, `5〜30mmの整数`);
		for (const field of imageFields) {
			// The existing new-invoice state uses an empty string for an absent image.
			if (snapshot.meta[field] !== ``) checkImage(snapshot.meta[field], `${metaPath}.${field}`);
		}
	}

	checkValue(data, `$`);
	if (errors.length) return { valid: false, errors };

	const ownerIds = checkRecords(data.owners, `owners`, `owner`);
	if (Array.isArray(data.owners) && data.owners.length !== 1) addError(`owners`, `オーナーは1件必要です。`);
	const ownerExists = id => ownerIds.has(id);
	const areaIds = checkRecords(data.areas, `areas`, `area`, (area, path) => {
		checkFields(area, path, [`ownerId`], ownerExists, `登録済みオーナーのID`, true);
	});
	if (Array.isArray(data.areas) && !data.areas.length) addError(`areas`, `${areaLabel}は1件以上必要です。`);
	const areaExists = id => areaIds.has(id);
	checkRecords(data.customers, `customers`, `customer`, (customer, path) => {
		if (accountScoped) {
			checkFields(customer, path, [`areaId`], areaExists, `登録済みアカウントのID`, true);
			if (Object.hasOwn(customer, `ownerId`)) addError(`${path}.ownerId`, `旧形式の顧客所属は使用できません。`);
		} else {
			checkFields(customer, path, [`ownerId`], ownerExists, `登録済みオーナーのID`, true);
			if (Object.hasOwn(customer, `areaId`)) addError(`${path}.areaId`, `旧形式にはアカウント別の顧客を保存できません。`);
		}
		checkFields(customer, path, [`name`, `createdAt`, `updatedAt`], text, `文字列`, true);
		checkFields(customer, path, [`honorific`, `postalCode`, `address`, `phone`, `contactPerson`], text, `文字列`);
	});
	checkRecords(data.issuers, `issuers`, `issuer`, (issuer, path) => {
		checkFields(issuer, path, [`areaId`], areaExists, `登録済み${areaLabel}のID`, true);
		checkFields(issuer, path, [`name`], text, `文字列`, true);
		checkFields(issuer, path, [`type`, `representative`, `postalCode`, `address`, `phone`, `email`, `invoiceNumber`], text, `文字列`);
		checkFields(issuer, path, [`sealDisplayWidth`], Number.isFinite, `数値`);
		checkFields(issuer, path, [`sealDisplayWidthMm`], storageValidatorSealWidth, `5〜30mmの整数`);
		checkImage(issuer.logo, `${path}.logo`);
		checkImage(issuer.seal, `${path}.seal`);
		checkRecords(issuer.bankAccounts, `${path}.bankAccounts`, `bank`, (account, accountPath) => {
			checkFields(account, accountPath, [`name`, `bankName`, `bankType`, `branchName`, `accountType`, `accountNumber`, `accountHolder`], text, `文字列`);
		});
	});
	checkRecords(data.invoices, `invoices`, `inv`, (invoice, path) => {
		checkFields(invoice, path, [`areaId`], areaExists, `登録済み${areaLabel}のID`, true);
		checkFields(invoice, path, [`createdAt`, `updatedAt`], text, `文字列`, true);
		checkSnapshot(invoice.appState, `${path}.appState`);
	});
	checkFields(data, `$`, [`userEnvironmentSettings`], isStorageObject, `設定のオブジェクト`, true);
	if (accountScoped) {
		if (Object.hasOwn(data, `businessSettings`)) addError(`businessSettings`, `旧形式の共通業務設定は使用できません。`);
		checkFields(data, `$`, [`businessSettingsByArea`], isStorageObject, `アカウント別設定のオブジェクト`, true);
		if (isStorageObject(data.businessSettingsByArea)) {
			for (const [areaId, settings] of Object.entries(data.businessSettingsByArea)) {
				if (!areaExists(areaId) || !isStorageObject(settings)) {
					addError(`businessSettingsByArea.${areaId}`, `登録済みアカウントの設定オブジェクトが必要です。`);
				}
			}
		}
	} else {
		checkFields(data, `$`, [`businessSettings`], isStorageObject, `設定のオブジェクト`, true);
		if (Object.hasOwn(data, `businessSettingsByArea`)) addError(`businessSettingsByArea`, `旧形式にはアカウント別の業務設定を保存できません。`);
	}
	if (Object.hasOwn(data, `deviceSettings`)) addError(`deviceSettings`, `端末固有の設定は共通保存データとは別に管理してください。`);
	return { valid: errors.length === 0, errors };
}

if (typeof module !== `undefined` && module.exports) {
	module.exports = { validateStorageData };
}
