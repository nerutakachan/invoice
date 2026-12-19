// Reference transport for the authenticated QA Web page.
function createCloudImageClient(endpoint, getSession) {
	async function request(session, params, body, binary = false) {
		if (!session || session !== getSession()) throw new Error('ログイン状態が変わりました。');
		const url = new URL(endpoint, location.href);
		for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
		const headers = { 'X-Invoice-CSRF': session };
		if (body) headers['Content-Type'] = body.type;
		const response = await fetch(url, {
			method: body ? 'POST' : 'GET', body, headers,
			credentials: 'same-origin', cache: 'no-store'
		});
		let result;
		if (response.ok && binary) {
			result = await response.blob();
		} else {
			if (!response.headers.get('Content-Type')?.startsWith('application/json')) {
				throw new Error('画像保存先に接続できません。');
			}
			result = await response.json();
			if (!response.ok) throw new Error(result.error || '画像の操作に失敗しました。');
		}
		if (session !== getSession()) throw new Error('ログイン状態が変わりました。');
		return result;
	}

	function dataUrl(blob) {
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(String(reader.result));
			reader.onerror = () => reject(new Error('画像を読み込めませんでした。'));
			reader.readAsDataURL(blob);
		});
	}

	async function version(session, id, kind) {
		const result = (await request(session, { action: 'version', id })).version;
		if (result?.id !== id || result.kind !== kind) throw new Error('画像の参照情報が不正です。');
		return result;
	}

	async function content(session, asset) {
		const blob = await request(session, { action: 'content', id: asset.id }, undefined, true);
		if (blob.type !== asset.mime || blob.size !== asset.byteLength) {
			throw new Error('画像データが管理情報と一致しません。');
		}
		return dataUrl(blob);
	}

	return {
		dataUrl,
		async registerOriginal(session, source) {
			return (await request(session, { action: 'original' }, source)).asset.id;
		},
		async register(session, kind, originalId, crop) {
			const { mime, bytes } = binaryFromImageDataUrl(crop);
			const { version: registered } = await request(session, { action: 'processed', originalId, kind },
				new Blob([bytes], { type: mime }));
			return { versionId: registered.id, dataUrl: crop };
		},
		async restore(session, id, kind) {
			const info = await version(session, id, kind);
			return { versionId: id, dataUrl: await content(session, info.processed) };
		},
		async original(session, id, kind) {
			const info = await version(session, id, kind);
			return { id: info.original.id, dataUrl: await content(session, info.original) };
		}
	};
}
