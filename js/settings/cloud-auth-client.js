(function () {
	const { protocol, hostname, pathname } = window.location;
	const isLocalQa = protocol === 'http:' && (hostname === '127.0.0.1' || hostname === 'localhost');
	const isQaPage = /^\/invoice-cloud-auth-qa\/app\/(?:index\.html)?$/.test(pathname);
	const isPublicPage = /^\/invoice\/(?:index\.html)?$/.test(pathname);
	if (window.electronAPI) return;

	let authPath;
	if (isPublicPage && protocol === 'https:') {
		authPath = '/invoice/auth/index.php';
	} else if (isQaPage && (protocol === 'https:' || isLocalQa)) {
		authPath = '/invoice-cloud-auth-qa/index.php';
	} else {
		return;
	}

	const endpoint = authPath + '?mode=session';
	async function request(body) {
		const response = await fetch(endpoint, { method: body ? 'POST' : 'GET', body, credentials: 'same-origin', cache: 'no-store' });
		if (!response.headers.get('Content-Type')?.startsWith('application/json')) {
			throw new Error('クラウドのログイン状態を確認できません。');
		}
		const session = await response.json();
		if (!response.ok || session.error) {
			throw new Error(session.error || 'クラウドの操作を完了できませんでした。');
		}
		return { name: session.displayName ?? '', csrf: session.csrf };
	}

	async function submit(action, fields) {
		const { csrf } = await request();
		return request(new URLSearchParams({ ...fields, action, csrf }));
	}

	window.cloudAuthClient = {
		invoiceEndpoint: isQaPage ? authPath + '?mode=invoices' : null,
		imageEndpoint: isQaPage ? authPath + '?mode=images' : null,
		registrationUrl: authPath + '#registration',
		getSession: () => request(),
		login: (email, password) => submit('login', { email, password }),
		logout: () => submit('logout')
	};
})();
