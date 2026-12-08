/* Settings UI and in-memory settings data. Nothing here is persisted or applied to invoices. */
let settingsModalReturnFocus = null;
let companyIssuers = [];
let selectedIssuerId = null;
let issuerSequence = 1;
let bankSequence = 1;
let activeCropContext = null;

const issuerTextFields = [
	[`name`, `発行者名`], [`type`, `発行者の種類`], [`representative`, `代表者名`],
	[`postalCode`, `郵便番号`], [`address`, `住所`], [`phone`, `電話番号`],
	[`email`, `メールアドレス`], [`invoiceNumber`, `インボイス登録番号`]
];

function openSettingsModal() {
	const backdrop = document.getElementById(`settings-modal-backdrop`);
	if (!backdrop) return;
	settingsModalReturnFocus = document.activeElement;
	selectSettingsSection(`invoice`);
	backdrop.hidden = false;
	if (window.lucide && typeof window.lucide.createIcons === `function`) window.lucide.createIcons();
	const firstTab = document.querySelector(`[data-settings-section="invoice"]`);
	if (firstTab) firstTab.focus();
}

function closeSettingsModal() {
	const backdrop = document.getElementById(`settings-modal-backdrop`);
	if (!backdrop || backdrop.hidden) return;
	backdrop.hidden = true;
	if (settingsModalReturnFocus && typeof settingsModalReturnFocus.focus === `function`) settingsModalReturnFocus.focus();
	settingsModalReturnFocus = null;
}

function selectSettingsSection(sectionId) {
	const tabs = document.querySelectorAll(`[data-settings-section]`);
	for (const tab of tabs) {
		const isActive = tab.dataset.settingsSection === sectionId;
		tab.classList.toggle(`is-active`, isActive);
		tab.setAttribute(`aria-selected`, isActive ? `true` : `false`);
		tab.tabIndex = isActive ? 0 : -1;
	}
	for (const panel of document.querySelectorAll(`.settings-panel`)) panel.hidden = panel.id !== `settings-panel-${sectionId}`;
	if (sectionId === `company`) renderCompanySettings();
}

function createIssuerRecord() {
	return {
		id: issuerSequence++, name: ``, type: ``, representative: ``, postalCode: ``, address: ``, phone: ``, email: ``, invoiceNumber: ``,
		bankAccounts: [], logo: null, seal: null, sealDisplayWidth: 32
	};
}

function getSelectedIssuer() {
	return companyIssuers.find(issuer => issuer.id === selectedIssuerId) || null;
}

function renderCompanySettings() {
	const root = document.getElementById(`company-settings-root`);
	if (!root) return;
	const selected = getSelectedIssuer();
	const issuerList = companyIssuers.map(issuer => `
		<button type="button" class="issuer-list-item${issuer.id === selectedIssuerId ? ` is-active` : ``}" data-issuer-select="${issuer.id}" aria-pressed="${issuer.id === selectedIssuerId}">
			<span>${escapeHtml(issuer.name.trim() || `名称未設定`)}</span><small>${escapeHtml(issuer.type || `発行者`)}</small>
		</button>`).join(``);
	root.innerHTML = `
		<div class="company-settings-heading"><div><h3>自社情報</h3><p>発行者ごとに情報、振込先、ロゴ、印影を管理します。変更内容はこの画面を開いている間だけ保持されます。</p></div>
			<button type="button" class="btn btn-primary btn-sm" data-issuer-add>発行者を追加</button></div>
		<div class="company-settings-layout">
			<aside class="issuer-list" aria-label="発行者一覧">${issuerList || `<p class="settings-empty">発行者はまだ登録されていません。</p>`}</aside>
			<div class="issuer-editor">${selected ? renderIssuerEditor(selected) : `<div class="settings-empty issuer-empty">発行者を追加するか、一覧から選択してください。</div>`}</div>
		</div>`;
	if (window.lucide && typeof window.lucide.createIcons === `function`) window.lucide.createIcons();
}

function renderIssuerEditor(issuer) {
	const fields = issuerTextFields.map(([key, label]) => `
		<label class="company-field"><span>${label}</span><input class="carbon-input" type="${key === `email` ? `email` : `text`}" data-issuer-field="${key}" value="${escapeHtml(issuer[key])}" autocomplete="off"></label>`).join(``);
	const banks = issuer.bankAccounts.map(account => `
		<div class="bank-account-card" data-bank-card="${account.id}">
			<div class="bank-account-heading"><strong>${escapeHtml(account.name || account.bankName || `振込先`)}</strong><button type="button" class="btn btn-ghost btn-sm" data-bank-delete="${account.id}">削除</button></div>
			<div class="bank-fields">${[
				[`name`, `振込先名称`], [`bankName`, `金融機関名`], [`branchName`, `支店名`], [`accountType`, `口座種別`], [`accountNumber`, `口座番号`], [`accountHolder`, `口座名義`]
			].map(([key, label]) => `<label class="company-field"><span>${label}</span><input class="carbon-input" type="text" data-bank-field="${key}" data-bank-id="${account.id}" value="${escapeHtml(account[key])}" autocomplete="off"></label>`).join(``)}</div>
		</div>`).join(``);
	return `
		<div class="issuer-editor-heading"><h3>${escapeHtml(issuer.name || `新しい発行者`)}</h3><button type="button" class="btn btn-ghost btn-sm" data-issuer-delete>この発行者を削除</button></div>
		<section class="company-section"><h4>基本情報</h4><div class="company-fields">${fields}</div></section>
		<section class="company-section"><div class="company-section-heading"><h4>振込先</h4><button type="button" class="btn btn-secondary btn-sm" data-bank-add>振込先を追加</button></div>${banks || `<p class="settings-empty">振込先は登録されていません。</p>`}</section>
		<section class="company-section"><h4>ロゴ・印影</h4><div class="company-image-grid">${renderImageControl(issuer, `logo`, `ロゴ`)}${renderImageControl(issuer, `seal`, `印影`)}</div>
			<label class="company-field seal-size-field"><span>印影の表示幅（将来の請求書表示用）</span><span class="range-row"><input type="range" min="16" max="96" step="1" data-seal-width value="${issuer.sealDisplayWidth}"><output data-seal-width-output>${issuer.sealDisplayWidth}px</output></span></label>
		</section>`;
}

function renderImageControl(issuer, property, label) {
	const image = issuer[property];
	return `<div class="company-image-card"><div class="company-image-heading"><strong>${label}</strong>${image ? `<button type="button" class="btn btn-ghost btn-sm" data-image-remove="${property}">画像を削除</button>` : ``}</div>
		<div class="company-image-preview">${image ? `<img src="${image.dataUrl}" alt="${label}のプレビュー">` : `<span>画像は登録されていません</span>`}</div>
		<label class="btn btn-secondary btn-sm image-upload-button">${image ? `画像を差し替え` : `画像を登録`}<input type="file" accept="image/*" data-image-upload="${property}"></label>
		${image ? `<button type="button" class="btn btn-ghost btn-sm" data-image-recrop="${property}">切り抜き直す</button>` : ``}</div>`;
}

function handleCompanyClick(event) {
	const target = event.target.closest(`button`);
	if (!target) return;
	if (target.hasAttribute(`data-issuer-add`)) {
		const issuer = createIssuerRecord();
		companyIssuers.push(issuer);
		selectedIssuerId = issuer.id;
		renderCompanySettings();
		const firstField = document.querySelector(`[data-issuer-field="name"]`);
		if (firstField) firstField.focus();
	} else if (target.dataset.issuerSelect) {
		selectedIssuerId = Number(target.dataset.issuerSelect);
		renderCompanySettings();
	} else if (target.hasAttribute(`data-issuer-delete`)) {
		companyIssuers = companyIssuers.filter(issuer => issuer.id !== selectedIssuerId);
		selectedIssuerId = companyIssuers.length ? companyIssuers[0].id : null;
		renderCompanySettings();
	} else if (target.hasAttribute(`data-bank-add`)) {
		const issuer = getSelectedIssuer();
		if (!issuer) return;
		issuer.bankAccounts.push({ id: bankSequence++, name: ``, bankName: ``, branchName: ``, accountType: ``, accountNumber: ``, accountHolder: `` });
		renderCompanySettings();
		const field = document.querySelector(`[data-bank-id="${bankSequence - 1}"]`);
		if (field) field.focus();
	} else if (target.dataset.bankDelete) {
		const issuer = getSelectedIssuer();
		if (!issuer) return;
		issuer.bankAccounts = issuer.bankAccounts.filter(account => account.id !== Number(target.dataset.bankDelete));
		renderCompanySettings();
	} else if (target.dataset.imageRemove) {
		const issuer = getSelectedIssuer();
		if (!issuer) return;
		issuer[target.dataset.imageRemove] = null;
		renderCompanySettings();
	} else if (target.dataset.imageRecrop) {
		const issuer = getSelectedIssuer();
		const image = issuer && issuer[target.dataset.imageRecrop];
		if (image) openImageCropper(image.sourceDataUrl, target.dataset.imageRecrop, image.name);
	}
}

function handleCompanyInput(event) {
	const target = event.target;
	const issuer = getSelectedIssuer();
	if (!issuer) return;
	if (target.dataset.issuerField) {
		issuer[target.dataset.issuerField] = target.value;
		const heading = document.querySelector(`.issuer-editor-heading h3`);
		if (heading) heading.textContent = issuer.name || `新しい発行者`;
		const listItem = document.querySelector(`[data-issuer-select="${issuer.id}"] span`);
		if (listItem) listItem.textContent = issuer.name.trim() || `名称未設定`;
	} else if (target.dataset.bankField) {
		const account = issuer.bankAccounts.find(item => item.id === Number(target.dataset.bankId));
		if (account) account[target.dataset.bankField] = target.value;
		const card = target.closest(`[data-bank-card]`);
		const heading = card && card.querySelector(`.bank-account-heading strong`);
		if (heading && account) heading.textContent = account.name || account.bankName || `振込先`;
	} else if (target.hasAttribute(`data-seal-width`)) {
		issuer.sealDisplayWidth = Number(target.value);
		const output = document.querySelector(`[data-seal-width-output]`);
		if (output) output.value = `${issuer.sealDisplayWidth}px`;
	}
}

function handleCompanyChange(event) {
	const target = event.target;
	const property = target.dataset.imageUpload;
	if (!property || !target.files || !target.files[0]) return;
	const file = target.files[0];
	if (!file.type.startsWith(`image/`)) {
		target.value = ``;
		window.alert(`画像ファイルを選択してください。`);
		return;
	}
	const reader = new FileReader();
	reader.onload = () => openImageCropper(String(reader.result), property, file.name);
	reader.onerror = () => window.alert(`画像を読み込めませんでした。`);
	reader.readAsDataURL(file);
}

function openImageCropper(dataUrl, property, fileName) {
	const image = new Image();
	image.onload = () => createCropDialog(image, dataUrl, property, fileName);
	image.onerror = () => window.alert(`画像を開けませんでした。`);
	image.src = dataUrl;
}

function createCropDialog(image, sourceDataUrl, property, fileName) {
	closeCropDialog(false);
	const overlay = document.createElement(`div`);
	overlay.className = `crop-modal-backdrop no-print`;
	overlay.innerHTML = `
		<section class="crop-dialog" role="dialog" aria-modal="true" aria-labelledby="crop-dialog-title">
			<header class="crop-dialog-header"><div><h2 id="crop-dialog-title">${property === `logo` ? `ロゴ` : `印影`}を切り抜く</h2><p>${escapeHtml(fileName)} · 範囲をドラッグし、角を動かして調整できます。</p></div><button type="button" class="modal-close-btn" data-crop-cancel aria-label="切り抜きを閉じる">×</button></header>
			<div class="crop-dialog-content"><div class="crop-canvas-wrap"><canvas class="crop-canvas" width="900" height="540" aria-label="切り抜き範囲を調整する画像"></canvas></div>
				<div class="crop-preview-wrap"><h3>切り抜きプレビュー</h3><canvas class="crop-preview" width="360" height="240"></canvas><label>切り抜き範囲 <input type="range" min="10" max="100" value="70" data-crop-zoom></label><span>スライダーで範囲を拡大・縮小できます。</span></div></div>
			<footer class="crop-dialog-footer"><button type="button" class="btn btn-secondary" data-crop-cancel>キャンセル</button><div><button type="button" class="btn btn-ghost" data-crop-reset>切り抜き直す</button><button type="button" class="btn btn-primary" data-crop-confirm>切り抜きを確定</button></div></footer>
		</section>`;
	document.body.appendChild(overlay);
	const canvas = overlay.querySelector(`.crop-canvas`);
	const preview = overlay.querySelector(`.crop-preview`);
	const ctx = canvas.getContext(`2d`);
	const previewCtx = preview.getContext(`2d`);
	const fitScale = Math.min(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
	const imageRect = { x: (canvas.width - image.naturalWidth * fitScale) / 2, y: (canvas.height - image.naturalHeight * fitScale) / 2, width: image.naturalWidth * fitScale, height: image.naturalHeight * fitScale };
	let crop = { x: image.naturalWidth * 0.15, y: image.naturalHeight * 0.15, width: image.naturalWidth * 0.7, height: image.naturalHeight * 0.7 };
	let drag = null;
	activeCropContext = { overlay, sourceDataUrl, property, image, redraw: null };

	function clampCrop() {
		crop.width = Math.max(Math.min(8, image.naturalWidth), Math.min(crop.width, image.naturalWidth));
		crop.height = Math.max(Math.min(8, image.naturalHeight), Math.min(crop.height, image.naturalHeight));
		crop.x = Math.max(0, Math.min(crop.x, image.naturalWidth - crop.width));
		crop.y = Math.max(0, Math.min(crop.y, image.naturalHeight - crop.height));
	}
	function paint() {
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.fillStyle = `#f3f4f6`;
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		ctx.drawImage(image, imageRect.x, imageRect.y, imageRect.width, imageRect.height);
		const rect = { x: imageRect.x + crop.x * fitScale, y: imageRect.y + crop.y * fitScale, width: crop.width * fitScale, height: crop.height * fitScale };
		ctx.fillStyle = `rgba(12, 18, 28, .56)`;
		ctx.fillRect(imageRect.x, imageRect.y, imageRect.width, rect.y - imageRect.y);
		ctx.fillRect(imageRect.x, rect.y + rect.height, imageRect.width, imageRect.y + imageRect.height - rect.y - rect.height);
		ctx.fillRect(imageRect.x, rect.y, rect.x - imageRect.x, rect.height);
		ctx.fillRect(rect.x + rect.width, rect.y, imageRect.x + imageRect.width - rect.x - rect.width, rect.height);
		ctx.strokeStyle = `#fff`;
		ctx.lineWidth = 2;
		ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
		for (const [hx, hy] of [[rect.x, rect.y], [rect.x + rect.width, rect.y], [rect.x, rect.y + rect.height], [rect.x + rect.width, rect.y + rect.height]]) {
			ctx.fillStyle = `#fff`;
			ctx.fillRect(hx - 7, hy - 7, 14, 14);
			ctx.strokeStyle = `#1a5fb4`;
			ctx.strokeRect(hx - 7, hy - 7, 14, 14);
		}
		previewCtx.clearRect(0, 0, preview.width, preview.height);
		previewCtx.fillStyle = `#fff`;
		previewCtx.fillRect(0, 0, preview.width, preview.height);
		const previewScale = Math.min(preview.width / crop.width, preview.height / crop.height);
		const previewWidth = crop.width * previewScale;
		const previewHeight = crop.height * previewScale;
		previewCtx.drawImage(image, crop.x, crop.y, crop.width, crop.height, (preview.width - previewWidth) / 2, (preview.height - previewHeight) / 2, previewWidth, previewHeight);
	}
	activeCropContext.redraw = paint;
	function pointerPoint(event) {
		const bounds = canvas.getBoundingClientRect();
		return { x: (event.clientX - bounds.left) * canvas.width / bounds.width, y: (event.clientY - bounds.top) * canvas.height / bounds.height };
	}
	function onPointerDown(event) {
		const p = pointerPoint(event);
		const r = { x: imageRect.x + crop.x * fitScale, y: imageRect.y + crop.y * fitScale, width: crop.width * fitScale, height: crop.height * fitScale };
		const edge = 18;
		let handle = null;
		if (Math.abs(p.x - r.x) < edge && Math.abs(p.y - r.y) < edge) handle = `nw`;
		else if (Math.abs(p.x - r.x - r.width) < edge && Math.abs(p.y - r.y) < edge) handle = `ne`;
		else if (Math.abs(p.x - r.x) < edge && Math.abs(p.y - r.y - r.height) < edge) handle = `sw`;
		else if (Math.abs(p.x - r.x - r.width) < edge && Math.abs(p.y - r.y - r.height) < edge) handle = `se`;
		else if (p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height) handle = `move`;
		else if (p.x >= imageRect.x && p.x <= imageRect.x + imageRect.width && p.y >= imageRect.y && p.y <= imageRect.y + imageRect.height) {
			crop.x = (p.x - imageRect.x) / fitScale - crop.width / 2;
			crop.y = (p.y - imageRect.y) / fitScale - crop.height / 2;
			clampCrop();
			drag = { handle: `move`, start: p, initial: { ...crop } };
			canvas.setPointerCapture(event.pointerId);
			paint();
			return;
		}
		if (!handle) return;
		drag = { handle, start: p, initial: { ...crop } };
		canvas.setPointerCapture(event.pointerId);
	}
	function onPointerMove(event) {
		if (!drag) return;
		const p = pointerPoint(event);
		const dx = (p.x - drag.start.x) / fitScale;
		const dy = (p.y - drag.start.y) / fitScale;
		const start = drag.initial;
		if (drag.handle === `move`) {
			crop.x = start.x + dx;
			crop.y = start.y + dy;
		} else {
			const right = start.x + start.width;
			const bottom = start.y + start.height;
			if (drag.handle.includes(`w`)) { crop.x = Math.min(start.x + dx, right - 8); crop.width = right - crop.x; }
			if (drag.handle.includes(`e`)) crop.width = Math.max(8, start.width + dx);
			if (drag.handle.includes(`n`)) { crop.y = Math.min(start.y + dy, bottom - 8); crop.height = bottom - crop.y; }
			if (drag.handle.includes(`s`)) crop.height = Math.max(8, start.height + dy);
		}
		clampCrop();
		paint();
	}
	canvas.addEventListener(`pointerdown`, onPointerDown);
	canvas.addEventListener(`pointermove`, onPointerMove);
	canvas.addEventListener(`pointerup`, () => { drag = null; });
	canvas.addEventListener(`pointercancel`, () => { drag = null; });
	overlay.querySelector(`[data-crop-zoom]`).addEventListener(`input`, event => {
		const ratio = Number(event.target.value) / 100;
		const centerX = crop.x + crop.width / 2;
		const centerY = crop.y + crop.height / 2;
		crop.width = image.naturalWidth * ratio;
		crop.height = image.naturalHeight * ratio;
		crop.x = centerX - crop.width / 2;
		crop.y = centerY - crop.height / 2;
		clampCrop();
		paint();
	});
	overlay.querySelector(`[data-crop-reset]`).addEventListener(`click`, () => {
		crop = { x: image.naturalWidth * 0.15, y: image.naturalHeight * 0.15, width: image.naturalWidth * 0.7, height: image.naturalHeight * 0.7 };
		overlay.querySelector(`[data-crop-zoom]`).value = `70`;
		paint();
	});
	overlay.querySelectorAll(`[data-crop-cancel]`).forEach(button => button.addEventListener(`click`, () => closeCropDialog(false)));
	overlay.addEventListener(`click`, event => { if (event.target === overlay) closeCropDialog(false); });
	overlay.querySelector(`[data-crop-confirm]`).addEventListener(`click`, () => {
		const out = document.createElement(`canvas`);
		out.width = Math.max(1, Math.round(crop.width));
		out.height = Math.max(1, Math.round(crop.height));
		out.getContext(`2d`).drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, out.width, out.height);
		const issuer = getSelectedIssuer();
		if (issuer) issuer[property] = { dataUrl: out.toDataURL(`image/png`), sourceDataUrl, name: fileName };
		closeCropDialog(true);
		renderCompanySettings();
	});
	paint();
	overlay.querySelector(`[data-crop-cancel]`).focus();
}

function closeCropDialog(confirmed) {
	if (!activeCropContext) return;
	activeCropContext.overlay.remove();
	activeCropContext = null;
	if (!confirmed) {
		const input = document.querySelector(`[data-image-upload]`);
		if (input) input.value = ``;
	}
}

document.addEventListener(`DOMContentLoaded`, function () {
	const backdrop = document.getElementById(`settings-modal-backdrop`);
	const menu = document.querySelector(`.settings-menu`);
	const companyRoot = document.getElementById(`company-settings-root`);
	if (backdrop) backdrop.addEventListener(`click`, event => { if (event.target === backdrop) closeSettingsModal(); });
	if (menu) menu.addEventListener(`click`, event => {
		const tab = event.target.closest(`[data-settings-section]`);
		if (tab) selectSettingsSection(tab.dataset.settingsSection);
	});
	if (companyRoot) {
		companyRoot.addEventListener(`click`, handleCompanyClick);
		companyRoot.addEventListener(`input`, handleCompanyInput);
		companyRoot.addEventListener(`change`, handleCompanyChange);
	}
	document.addEventListener(`keydown`, event => {
		if (event.key !== `Escape`) return;
		if (activeCropContext) {
			event.preventDefault();
			closeCropDialog(false);
		} else if (backdrop && !backdrop.hidden) {
			event.preventDefault();
			closeSettingsModal();
		}
	});
});
