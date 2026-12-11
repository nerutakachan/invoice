const { app, BrowserWindow, Menu, ipcMain, dialog } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const { registerStorageIpc } = require('./electron/storage/storage-ipc');
const { registerStorageLocationIpc, getStartupStorageLocation, inspectDatabaseFile, createRestoreLocationSettings } = require('./electron/storage/storage-location');
const { createRestoreJournal } = require('./electron/storage/storage-restore');

const invoicePage = path.join(__dirname, 'index.html');
let mainWindow;

function createWindow(resetStorageStartup) {
	const win = new BrowserWindow({
		width: 1400,
		height: 900,
		title: "請求書自動計算・発行ツール",
		webPreferences: {
			preload: path.join(__dirname, 'preload.js'),
			nodeIntegration: false,
			contextIsolation: true
		}
	});
	mainWindow = win;
	win.webContents.on('will-prevent-unload', () => {
		dialog.showMessageBoxSync(win, {
			type: 'info',
			message: '保存中、または発行者情報に未保存の変更があります。保存・破棄を完了してから再読み込み・終了してください。',
			buttons: ['OK']
		});
	});
	win.webContents.on('did-start-navigation', details => {
		if (details.isMainFrame && !details.isSameDocument) resetStorageStartup();
	});
	// 上部のアプリケーションメニュー
	const template = [
		{
			label: '表示',
			submenu: [
				{ role: 'reload', label: '再読み込み (Ctrl+R)' },
				{ role: 'toggleDevTools', label: '検証モード (Ctrl+Shift+I)' }
			]
		},
		{
			label: 'ツール',
			submenu: [
				{
					label: '環境設定…',
					click: () => {
						if (!win.isDestroyed()) win.webContents.send('open-environment-settings');
					}
				}
			]
		}
	];
	Menu.setApplicationMenu(Menu.buildFromTemplate(template));

	// 💡 右クリックメニュー（コンテキストメニュー）の設定
	win.webContents.on('context-menu', (e, props) => {
		Menu.buildFromTemplate([
			{ role: 'cut', label: '切り取り' },
			{ role: 'copy', label: 'コピー' },
			{ role: 'paste', label: '貼り付け' },
			{ type: 'separator' },
			{
				label: '検証',
				click: () => {
					win.webContents.inspectElement(props.x, props.y);
				}
			}
		]).popup(win);
	});

	win.loadFile(invoicePage);
}

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(async () => {
	const storageSender = {
		getWindow: () => mainWindow,
		pageUrl: pathToFileURL(invoicePage).href
	};
	const userData = app.getPath('userData');
	const testDirectory = process.env.INVOICE_STORAGE_TEST_DIRECTORY;
	const activity = { choosingLocation: false, restoring: false };
	const restoreLocations = createRestoreLocationSettings(userData, __dirname);
	const restoreJournal = createRestoreJournal(userData, restoreLocations, inspectDatabaseFile);
	let recoveryPending = false;
	let recoveryFailure;
	if (!testDirectory) {
		try { recoveryPending = await restoreJournal.recoverAtStartup(); }
		catch (error) {
			recoveryFailure = { status: 'error', code: error.code, message: error.message };
			console.error(error);
		}
	}
	const resetStorageStartup = registerStorageIpc(ipcMain, {
		...storageSender,
		testDirectory,
		tempDirectory: app.getPath('temp'),
		startupLocation: testDirectory ? null : getStartupStorageLocation(userData, __dirname),
		inspectDatabaseFile,
		dialog,
		restoreLocations, restoreJournal, activity, recoveryPending, recoveryFailure
	});
	registerStorageLocationIpc(ipcMain, {
		...storageSender,
		dialog,
		userData,
		applicationRoot: __dirname,
		activity,
		isRestorePending: () => {
			if (testDirectory) return false;
			try { return restoreJournal.blocksLocationChange(); } catch { return true; }
		}
	});
	createWindow(resetStorageStartup);

	app.on('activate', () => {
		if (BrowserWindow.getAllWindows().length === 0) createWindow(resetStorageStartup);
	});
});

app.on('window-all-closed', () => {
	if (process.platform !== 'darwin') app.quit();
});

ipcMain.on('print-invoice', (event) => {
	const targetWin = BrowserWindow.fromWebContents(event.sender) || win;
	if (targetWin) {
		targetWin.webContents.print({
			silent: false,
			printBackground: true
		});
	}
});
