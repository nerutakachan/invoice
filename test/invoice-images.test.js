'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const project = path.resolve(__dirname, '..');

async function exerciseInvoiceImages(restart) {
	const check = (condition, message) => { if (!condition) throw new Error(message); };
	const wait = async (predicate, label) => {
		for (let i = 0; i < 300; i++) {
			if (predicate()) return;
			await new Promise(resolve => setTimeout(resolve, 25));
		}
		throw new Error('Timed out: ' + label);
	};
	const click = id => document.getElementById(id).click();
	const draft = () => getInvoiceEditMeta();
	const preview = async (kind, expected) => {
		const image = document.querySelector(`#invoice-${kind}-preview img`);
		if (expected) {
			await wait(() => image?.naturalWidth > 0, 'image card ' + kind);
			check(image.getBoundingClientRect().width > 0, 'Image card not visible: ' + kind);
		} else check(!image, 'Removed image remains visible: ' + kind);
	};
	async function upload(kind, color, master = false, invalid = false) {
		const canvas = document.createElement('canvas');
		canvas.width = 900;
		canvas.height = kind === 'logo' ? 450 : 900;
		const ctx = canvas.getContext('2d');
		ctx.fillStyle = color;
		ctx.fillRect(80, 80, 250, 250);
		const blob = invalid ? new Blob(['invalid'], { type: 'image/png' }) : await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
		const input = master ? document.querySelector(`[data-image-upload="${kind}"]`) : document.getElementById(`cloud-invoice-${kind}`);
		const transfer = new DataTransfer();
		transfer.items.add(new File([blob], kind + '.png', { type: 'image/png' }));
		input.files = transfer.files;
		input.dispatchEvent(new Event('change', { bubbles: true }));
	}
	async function confirmCrop() {
		await wait(() => activeCropContext, 'crop opens');
		document.querySelector('[data-crop-confirm]').click();
		await wait(() => !activeCropContext, 'crop completes');
	}
	async function openImages() {
		openMetaModal();
		click('meta-tab-issuer');
		check(!document.getElementById('cloud-invoice-images').hidden, 'Image controls hidden');
	}
	await wait(() => canUseSavedData() && storagePersistenceMode === 'ready', 'startup');
	window.confirm = () => true;
	window.alert = () => {};
	if (restart) {
		const restored = listActiveIssuers().find(item => item.name === '登録両方');
		check(restored?.type === '法人' && restored.email === 'test@example.invalid' && restored.sealDisplayWidthMm === 15, 'Issuer restart');
		check(restored.logo.imageRef && restored.seal.imageRef && restored.logo.dataUrl && restored.seal.dataUrl, 'Master images after restart');
		check(restored.bankAccounts.length === 1 && restored.bankAccounts[0].bankType === '銀行' &&
			restored.bankAccounts[0].accountNumber === '0001234', 'Bank restart');
		const invoices = listInvoiceRecords();
		const invoice = invoices.find(item => item.appState.meta.subject === '直接画像');
		const historical = invoices.find(item => item.appState.meta.subject === '過去画像');
		check(invoice && historical, 'Saved invoices missing');
		check(invoice.appState.meta.issuerLogo.imageRef && invoice.appState.meta.issuerSeal.imageRef, 'Saved references missing');
		check(invoice.appState.meta.issuerLogo.dataUrl !== historical.appState.meta.issuerLogo.dataUrl, 'Historical logo changed');
		check(historical.appState.meta.issuerSeal.dataUrl === listActiveIssuers()[0].seal.dataUrl, 'Historical seal or master changed');
		openInvoiceRecord(invoice.id);
		await openImages();
		await preview('logo', true); await preview('seal', true);
		check(document.getElementById('cloud-invoice-seal-width').value === '15', 'Restored width missing');
		check(!document.getElementById('cloud-invoice-logo-recrop').disabled, 'Restored original unavailable');
		closeMetaModal();
		return;
	}
	openSettingsModal(); selectSettingsSection('company');
	document.querySelector('[data-issuer-add]').click();
	await upload('logo', '#005599', true); await confirmCrop();
	await upload('seal', '#a02020', true); await confirmCrop();
	await saveIssuerStorageChanges();
	const issuer = getSelectedIssuer();
	const master = JSON.stringify(issuer);
	closeSettingsModal();
	await openImages(); applyInvoiceIssuerSelection(issuer.id);
	await preview('logo', true); await preview('seal', true);
	check(!appState.meta.issuerLogo, 'Master selection changed invoice before apply');
	saveAndCloseMetaModal(); appState.meta.subject = '過去画像';
	check(await saveCurrentInvoice(), 'Historical save failed');
	const historical = JSON.stringify(listInvoiceRecords()[0].appState.meta);
	createNewInvoice();
	const initial = JSON.stringify(appState.meta);
	await saveMetaPreviewMode('confirmed');
	await openImages();
	await upload('logo', '#008800'); await confirmCrop();
	await upload('seal', '#ff4400'); await confirmCrop();
	await preview('logo', true); await preview('seal', true);
	check(JSON.stringify(appState.meta) === initial, 'Registration changed invoice before apply');
	check(!document.querySelector('#paper-frame .doc-issuer-logo'), 'Confirmed preview changed early');
	const firstLogo = draft().issuerLogo;
	const firstSeal = draft().issuerSeal;
	check(firstLogo.imageRef !== firstSeal.imageRef, 'Images confused');
	const register = async (name, value = 'new') => {
		updateMeta('issuerName', name);
		const dialog = document.getElementById('issuer-registration-dialog');
		const pending = registerInvoiceIssuer();
		await registerInvoiceIssuer();
		check(dialog.open, 'Missing confirmation ' + name + ' ' + document.getElementById('invoice-issuer-register-status').textContent);
		const select = document.getElementById('issuer-registration-choice');
		select.value = value;
		check(select.value === value, 'Missing choice ' + name);
		if (name === '登録両方') {
			document.getElementById('issuer-registration-type').value = '法人';
			document.getElementById('issuer-registration-email').value = 'test@example.invalid';
		}
		click('issuer-registration-submit');
		await pending;
		check(findInvoiceIssuer(draft().issuerSourceId)?.name === name, 'Missing saved ID ' + document.getElementById('invoice-issuer-register-status').textContent);
	};
	const originalArea = activeManagementAreaId;
	const otherArea = { id: createManagementId('area'), ownerId: sessionOwner.id };
	managementAreas.push(otherArea);
	activeManagementAreaId = otherArea.id;
	const separate = createIssuerRecord();
	separate.name = '登録ロゴ印影';
	companyIssuers.push(separate);
	activeManagementAreaId = originalArea;
	await register('登録ロゴ印影');
	check(!findInvoiceIssuer(separate.id), 'Other area visible');
	const saved = findInvoiceIssuer(draft().issuerSourceId);
	check(saved.logo.imageRef === firstLogo.imageRef && saved.seal.imageRef === firstSeal.imageRef, 'Image references changed');
	const before = listActiveIssuers().length;
	const originalId = draft().issuerSourceId;
	updateMeta('address', '別住所');
	const cancelled = registerInvoiceIssuer();
	check(document.getElementById('issuer-registration-candidates').childElementCount === 1, 'Same-name candidate missing or another area visible');
	document.getElementById('issuer-registration-dialog').close();
	await cancelled;
	check(draft().issuerSourceId === originalId && listActiveIssuers().length === before, 'Candidate cancel edited master');
	updateMeta('address', saved.address);
	await register(saved.name, saved.id);
	check(listActiveIssuers().length === before && !saved.type && !saved.email, 'Duplicate or optional fields');
	click('meta-tab-bank'); click('meta-tab-issuer'); await preview('logo', true);
	click('cloud-invoice-logo-recrop');
	await wait(() => activeCropContext, 'recrop opens');
	const zoom = document.querySelector('[data-crop-zoom]'); zoom.value = '40'; zoom.dispatchEvent(new Event('input', { bubbles: true }));
	await confirmCrop();
	const newLogo = draft().issuerLogo;
	check(newLogo.imageRef !== firstLogo.imageRef, 'Recrop reference unchanged');
	const original = await window.electronAPI.images.get(activeManagementAreaId, firstLogo.imageRef, 'original');
	const recropped = await window.electronAPI.images.get(activeManagementAreaId, newLogo.imageRef, 'original');
	check(original.status === 'ok' && recropped.status === 'ok' && JSON.stringify(original.bytes) === JSON.stringify(recropped.bytes), 'Original bytes changed');
	await upload('logo', '#aaaa00', false, true);
	await wait(() => !isInvoiceImageOperationPending(), 'failed upload');
	check(draft().issuerLogo === newLogo, 'Failure replaced image');
	// A delayed original stage cannot apply after cancelling or switching issuer.
	await upload('logo', '#222222');
	check(isInvoiceImageOperationPending(), 'Stage not pending');
	check(document.getElementById('cloud-invoice-seal').disabled, 'Second registration not disabled');
	saveAndCloseMetaModal();check(isInvoiceMetaEditing(), 'Pending registration could be applied');
	check(!await saveCurrentInvoice(), 'Pending registration could be saved');
	let printWarning='';window.alert=message=>{printWarning=message};dispatchInvoicePrint();check(printWarning.includes('印刷'), 'Pending registration could be printed');
	applyInvoiceIssuerSelection(issuer.id);
	await wait(() => !isInvoiceImageOperationPending(), 'old response finished');
	check(draft().issuerLogo.dataUrl === issuer.logo.dataUrl && !activeCropContext, 'Old response mixed with issuer selection');
	await upload('logo', '#0000ff'); await confirmCrop();
	await upload('seal', '#f00000'); await confirmCrop();
	const width = document.getElementById('cloud-invoice-seal-width'); width.value = '15';
	const sealRef = draft().issuerSeal.imageRef;
	await confirmInvoiceSealWidth();
	check(draft().issuerSeal.imageRef === sealRef && draft().issuerSealDisplayWidthMm === 15, 'Width changed image');
	await upload('logo', '#111111'); closeMetaModal();
	await wait(() => !isInvoiceImageOperationPending(), 'cancelled stage finished');
	check(JSON.stringify(appState.meta) === initial && !activeCropContext, 'Cancel mutated invoice');
	await saveMetaPreviewMode('realtime');
	await openImages();
	await upload('logo', '#bbbb00'); await confirmCrop();
	await upload('seal', '#ee0099'); await confirmCrop();
	await waitForInvoicePagination(); await waitForRenderedInvoiceImages(5000);
	check(document.querySelector('#paper-frame .doc-issuer-logo')?.naturalWidth > 0, 'Real-time preview missing');
	click('cloud-invoice-logo-remove'); await preview('logo', false);
	await upload('logo', '#bb00bb'); await confirmCrop();
	width.value = '15'; await confirmInvoiceSealWidth();
	// Legacy cropped image alone remains visible but recrop is unavailable.
	const finalLogo = draft().issuerLogo;
	draft().issuerLogo = { dataUrl: finalLogo.dataUrl };
	await register('旧画像除外');
	check(!findInvoiceIssuer(draft().issuerSourceId).logo && draft().issuerLogo.dataUrl === finalLogo.dataUrl, 'Legacy exclusion');
	syncInvoiceImageControls(); await preview('logo', true);
	check(document.getElementById('cloud-invoice-logo-recrop').disabled && !document.getElementById('invoice-logo-original-note').hidden, 'Missing original not explained');
	draft().issuerLogo = finalLogo; syncInvoiceImageControls();
	Object.assign(draft(), { issuerBankAccountId:'old', bankInfo:'手入力', bankHolder:'名義' });
	await register('登録両方');
	check(!draft().issuerBankAccountId && draft().bankInfo==='手入力' && draft().bankHolder==='名義', 'Bank fields lost');
	check(JSON.stringify(appState.meta) === initial, 'Registration leaked into invoice');
	click('meta-tab-bank');
	document.getElementById('meta-bank-info').value = draft().bankInfo;
	document.getElementById('meta-bank-holder').value = draft().bankHolder;
	const direct = document.getElementById('register-invoice-bank-btn');
	check(!direct.disabled && direct.offsetWidth > 0, 'Bank registration unavailable after issuer create');
	const values = ['静岡','銀行','浜松支店','普通','0001234','試験名義'];
	directBankInputs().forEach((input, index) => { input.value = values[index]; input.dispatchEvent(new Event('input', { bubbles: true })); });
	const submitBank = async (existing = '') => {
		const saving = registerInvoiceBank();
		await registerInvoiceBank();
		check(document.getElementById('bank-registration-dialog').open, 'Bank confirmation missing');
		check(document.getElementById('bank-registration-summary').textContent.includes('静岡銀行'), 'Bank confirm label');
		if (existing) document.getElementById('bank-registration-choice').value = existing;
		click('bank-registration-submit');
		await saving;
	};
	await submitBank();
	const linkedIssuer = findInvoiceIssuer(draft().issuerSourceId);
	const account = linkedIssuer.bankAccounts[0];
	check(account && account.bankName === '静岡' && account.bankType === '銀行' && account.accountNumber === '0001234', 'Bank fields');
	check(draft().issuerBankAccountId === account.id && draft().bankInfo === '手入力' && draft().bankHolder === '名義', 'Bank link overwrote text');
	await submitBank(account.id);
	check(linkedIssuer.bankAccounts.length === 1, 'Duplicate account');
	check(document.getElementById('meta-issuer-bank-account').selectedOptions[0].textContent.includes('静岡銀行'), 'Selected label');
	check(JSON.stringify(appState.meta) === initial, 'Bank link escaped draft');
	saveAndCloseMetaModal(); appState.meta.subject = '直接画像';
	check(appState.meta.issuerBankAccountId === account.id && appState.meta.bankInfo === '手入力', 'Bank application');
	check(appState.meta.issuerSourceId === listActiveIssuers().find(item => item.name==='登録両方').id, 'Apply issuer id');
	check(await saveCurrentInvoice(), 'Invoice save failed');
	check(JSON.stringify(issuer) === master, 'Invoice changed issuer master');
	check(JSON.stringify(listInvoiceRecords().find(item => item.appState.meta.subject === '過去画像').appState.meta) === historical, 'Historical invoice changed');
}

test('Electron invoice image controls use real IPC, preserve snapshots and restore after restart', { timeout: 180000 }, t => {
	const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'invoice-image-controls-'));
	t.after(() => { assert.equal(fs.realpathSync(root), root); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
	const directory = path.join(root, 'storage'); fs.mkdirSync(directory);
	const fixture = path.join(root, 'app.cjs');
	const page = path.join(project, 'index.html');
	fs.writeFileSync(fixture, `
		const {app,BrowserWindow,ipcMain,nativeImage}=require('electron');
		const {pathToFileURL}=require('node:url');
		const {registerStorageIpc}=require(${JSON.stringify(path.join(project,'electron/storage/storage-ipc.js'))});
		const {createElectronImageDecoder}=require(${JSON.stringify(path.join(project,'electron/storage/image-ipc.js'))});
		const {inspectDatabaseFile}=require(${JSON.stringify(path.join(project,'electron/storage/storage-location.js'))});
		app.setPath('userData',${JSON.stringify(path.join(root,'profile'))});
		app.whenReady().then(async()=>{
			const win=new BrowserWindow({show:false,width:1440,height:900,webPreferences:{preload:${JSON.stringify(path.join(project,'preload.js'))}}});
			win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true}));
			ipcMain.handle('invoice-license:status',()=>true);
			const instrumented={handle(channel,fn){ipcMain.handle(channel,async(event,...args)=>{
				if(channel==='invoice-storage:image-stage')await new Promise(resolve=>setTimeout(resolve,180));
				if(channel==='invoice-storage:save'&&JSON.stringify(args[0]).includes('data:image/'))throw Error('Image sent in ordinary save');
				return fn(event,...args);
			})}};
			registerStorageIpc(instrumented,{getWindow:()=>win,pageUrl:pathToFileURL(${JSON.stringify(page)}).href,canUseSavedData:()=>true,startupLocation:{status:'ok',directory:${JSON.stringify(directory)}},inspectDatabaseFile,activity:{},decodeImage:createElectronImageDecoder(nativeImage,BrowserWindow,app.getPath('temp'))});
			await win.loadFile(${JSON.stringify(page)});
			await win.webContents.executeJavaScript(${JSON.stringify('(' + exerciseInvoiceImages.toString() + ')')}+'('+process.argv.includes('--restart')+')');
			app.exit(0);
		}).catch(error=>{console.error(error);app.exit(1)});
	`);
	for (const args of [[], ['--restart']]) {
		const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
		const run = spawnSync(require('electron'), [fixture, '--disable-background-networking', ...args], { env, encoding: 'utf8', timeout: 80000, windowsHide: true });
		assert.ifError(run.error); assert.equal(run.status, 0, run.stderr + run.stdout);
	}
});
