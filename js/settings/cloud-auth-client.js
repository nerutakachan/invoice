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
	let qaSession = null;
	let qaGeneration = 0;
	let qaRequests = null;
	function setQaSession(auth, reason = 'session') {
		if (!isQaPage) return;
		const previous = qaSession;
		const csrf = auth?.name && typeof auth.csrf === 'string' && auth.csrf ? auth.csrf : null;
		const accountId = csrf && typeof auth.accountId === 'string' && /^[1-9][0-9]*$/.test(auth.accountId) ? auth.accountId : null;
		if ((!csrf && !previous) || (csrf && previous?.csrf === csrf && previous.accountId === accountId)) return;
		qaRequests?.abort();
		qaRequests = csrf ? new AbortController() : null;
		qaSession = csrf ? Object.freeze({ csrf, accountId, name: auth.name }) : null;
		qaGeneration++;
		document.dispatchEvent(new CustomEvent('qa-cloud-session', { detail: { current: qaSession, previous, reason } }));
	}
	function assertQaSession(session) {
		if (!session || session !== qaSession) throw new Error('ログイン状態が変わりました。');
	}
	async function qaRequest(session, target, params = {}, body, contentType, binary = false) {
		assertQaSession(session);
		const url = new URL(target, location.href);
		if (url.origin !== location.origin) throw new Error('クラウド接続先が不正です。');
		for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
		const headers = { 'X-Invoice-CSRF': session.csrf };
		if (contentType) headers['Content-Type'] = contentType;
		const signal = qaRequests.signal;
		const response = await fetch(url, {
			method: body === undefined ? 'GET' : 'POST', body, headers,
			credentials: 'same-origin', cache: 'no-store', signal
		});
		assertQaSession(session);
		signal.throwIfAborted();
		if (response.status === 401 || response.status === 403) {
			setQaSession(null, 'expired');
			throw new Error('ログイン状態を確認できません。再ログインしてください。');
		}
		let result;
		if (response.ok && binary) result = await response.blob();
		else {
			if (!response.headers.get('Content-Type')?.startsWith('application/json')) throw new Error('クラウドの保存先に接続できません。');
			result = await response.json();
		}
		assertQaSession(session);
		signal.throwIfAborted();
		if (!response.ok) {
			const error = new Error(result.error || 'クラウドの操作に失敗しました。');
			error.status = response.status;
			throw error;
		}
		return result;
	}

	async function request(body) {
		const response = await fetch(endpoint, { method: body ? 'POST' : 'GET', body, credentials: 'same-origin', cache: 'no-store' });
		if (!response.headers.get('Content-Type')?.startsWith('application/json')) {
			throw new Error('クラウドのログイン状態を確認できません。');
		}
		const session = await response.json();
		if (!response.ok || session.error) {
			const error = new Error(session.error || 'クラウドの操作を完了できませんでした。');
			error.status = response.status;
			throw error;
		}
		return { name: session.displayName ?? '', csrf: session.csrf, accountId: session.accountId ?? null };
	}

	async function submit(action, fields) {
		// A QA logout must not use a refreshed token belonging to another login.
		const logoutSession = action === 'logout' && isQaPage ? qaSession : null;
		const csrf = action === 'logout' && isQaPage ? logoutSession?.csrf : (await request()).csrf;
		if (!csrf) throw new Error('ログイン状態が変わりました。');
		// A response from an old image/master request must not mark a successful explicit logout as expired.
		if (logoutSession) qaRequests.abort();
		try {
			return await request(new URLSearchParams({ ...fields, action, csrf }));
		} catch (error) {
			// An expired session can rotate its cookie while old requests finish. Retry only a rejected CSRF check.
			if (action === 'login' && isQaPage && error.status === 403 && !qaSession) {
				const fresh = await request();
				if (!fresh.name && fresh.csrf && !qaSession) {
					return request(new URLSearchParams({ ...fields, action, csrf: fresh.csrf }));
				}
			}
			if (action === 'logout' && isQaPage && qaSession?.csrf === csrf && (error.status === 401 || error.status === 403)) {
				setQaSession(null, 'expired');
			}
			throw error;
		} finally {
			if (logoutSession && qaSession === logoutSession) qaRequests = new AbortController();
		}
	}

	window.cloudAuthClient = {
		invoiceEndpoint: isQaPage ? authPath + '?mode=invoices' : null,
		imageEndpoint: isQaPage ? authPath + '?mode=images' : null,
		masterEndpoint: isQaPage ? authPath + '?mode=masters' : null,
		getQaSession: () => qaSession,
		getQaGeneration: () => qaGeneration,
		setQaSession,
		assertQaSession,
		qaRequest,
		registrationUrl: authPath + '#registration',
		getSession: () => request(),
		login: (email, password) => submit('login', { email, password }),
		logout: () => submit('logout')
	};
})();
