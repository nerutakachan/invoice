// Reference transport for the authenticated QA Web page.
function createCloudImageClient(endpoint) {
	async function request(session, params, body, binary = false) {
		return window.cloudAuthClient.qaRequest(session, endpoint, params, body, body?.type, binary);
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
		const result = await dataUrl(blob);
		window.cloudAuthClient.assertQaSession(session);
		return result;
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
