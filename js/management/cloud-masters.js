// Cloud master data stays in its own session-scoped cache until the management UI is connected.
(function () {
	const cloud = window.cloudAuthClient;
	if (!cloud?.masterEndpoint) return;

	let session = null;
	let phase = 'unavailable';
	let data = null;
	let error = '';
	let loading = null;
	let writing = false;
	const resources = ['issuers', 'customers', 'business-settings'];

	function isCurrent(context) {
		return Boolean(context && context === session && context === cloud.getQaSession());
	}

	function notify() {
		document.dispatchEvent(new CustomEvent('qa-cloud-masters-state'));
	}

	function getState() {
		return { phase, error, writing, data: isCurrent(session) && data ? structuredClone(data) : null };
	}

	function canUse() {
		return isCurrent(session) && phase === 'ready' && !writing;
	}

	function checkResource(resource) {
		if (!resources.includes(resource)) throw new Error('管理データの種類が不正です。');
	}

	function request(context, resource, params = {}, operations) {
		checkResource(resource);
		const body = operations === undefined ? undefined : JSON.stringify({ operations });
		if (body !== undefined && new Blob([body]).size > 256 * 1024) throw new Error('管理データは256 KiBまでです。');
		return cloud.qaRequest(context, cloud.masterEndpoint, { resource, ...params }, body, body === undefined ? undefined : 'application/json');
	}

	async function listAll(context, resource) {
		const records = [];
		const ids = new Set();
		const cursors = new Set();
		let cursor = null;
		do {
			const page = await request(context, resource, cursor === null ? {} : { cursor });
			if (!Array.isArray(page.records) || (page.nextCursor !== null && typeof page.nextCursor !== 'string')) {
				throw new Error('管理データの一覧形式が不正です。');
			}
			for (const record of page.records) {
				if (!record || typeof record.id !== 'string' || typeof record.revision !== 'string' || ids.has(record.id)) {
					throw new Error('管理データの一覧情報が不正です。');
				}
				ids.add(record.id);
				records.push(record);
			}
			cursor = page.nextCursor;
			if (cursor !== null) {
				if (!cursor || !page.records.length || cursors.has(cursor)) throw new Error('管理データの一覧位置が不正です。');
				cursors.add(cursor);
			}
		} while (cursor !== null);
		cloud.assertQaSession(context);
		return records;
	}

	async function load(context) {
		try {
			const [issuers, customers, settings] = await Promise.all([
				listAll(context, 'issuers'), listAll(context, 'customers'), request(context, 'business-settings')
			]);
			if (!settings.record || typeof settings.record.exists !== 'boolean' || !settings.record.settings ||
				(settings.record.exists ? typeof settings.record.revision !== 'string' : settings.record.revision !== null)) {
				throw new Error('業務設定の取得情報が不正です。');
			}
			if (!isCurrent(context)) return false;
			data = { issuers, customers, businessSettings: settings.record };
			phase = 'ready';
			return true;
		} catch (failure) {
			if (isCurrent(context)) {
				phase = 'error';
				error = failure.message;
			}
			return false;
		} finally {
			if (isCurrent(context)) {
				loading = null;
				notify();
			}
		}
	}

	function reload() {
		if (!isCurrent(session) || writing) return Promise.resolve(false);
		if (loading) return loading;
		phase = 'loading';
		error = '';
		loading = load(session);
		notify();
		return loading;
	}

	document.addEventListener('qa-cloud-session', ({ detail }) => {
		session = detail.current;
		data = null;
		loading = null;
		writing = false;
		error = '';
		phase = 'unavailable';
		if (session) void reload();
		else notify();
	});

	function requireReady() {
		if (!canUse()) throw new Error('管理データを利用できません。');
		return session;
	}

	async function write(resource, operations) {
		const context = requireReady();
		writing = true;
		error = '';
		notify();
		try {
			const result = await request(context, resource, {}, operations);
			cloud.assertQaSession(context);
			if (!Array.isArray(result.records) || !Array.isArray(result.deleted)) throw new Error('管理データの保存結果を確認できません。');
			if (resource === 'business-settings') {
				if (result.records.length !== 1) throw new Error('業務設定の保存結果を確認できません。');
				data.businessSettings = result.records[0];
			} else {
				const records = new Map(data[resource].map(record => [record.id, record]));
				for (const id of result.deleted) records.delete(id);
				for (const record of result.records) records.set(record.id, record);
				data[resource] = [...records.values()];
				if (resource === 'issuers') data.issuers.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
			}
			return structuredClone(result);
		} catch (failure) {
			if (isCurrent(context)) error = failure.message;
			throw failure;
		} finally {
			if (isCurrent(context)) {
				writing = false;
				notify();
			}
		}
	}

	window.cloudMasters = Object.freeze({
		getState, reload, canUse,
		isWriting: () => writing,
		list: resource => listAll(requireReady(), resource),
		get: async (resource, id) => {
			const context = requireReady();
			const result = await request(context, resource, { id });
			cloud.assertQaSession(context);
			return result.record;
		},
		create: (resource, id, fields) => write(resource, [{ op: 'create', id, data: fields }]),
		update: (resource, id, revision, fields) => write(resource, [{ op: 'update', id, expectedRevision: revision, data: fields }]),
		remove: (resource, id, revision) => write(resource, [{ op: 'delete', id, expectedRevision: revision }]),
		saveIssuers: operations => write('issuers', operations),
		getBusinessSettings: async () => {
			const context = requireReady();
			const result = await request(context, 'business-settings');
			cloud.assertQaSession(context);
			return result.record;
		},
		saveBusinessSettings: (settings, revision) => write('business-settings', [revision === null
			? { op: 'create', data: { settings } }
			: { op: 'update', expectedRevision: revision, data: { settings } }])
	});
})();

function canUseCloudMasterData() {
	return window.cloudMasters?.canUse() === true;
}

function getCloudMasterDataForInvoice() {
	const session = window.cloudAuthClient?.getQaSession();
	return session?.accountId && canUseCloudMasterData() ? window.cloudMasters.getState().data : null;
}
