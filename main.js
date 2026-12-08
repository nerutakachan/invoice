const { app, BrowserWindow, Menu } = require('electron');

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    title: "AE86修理費用 請求書自動計算・A4/B5発行ツール",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  // 上部のアプリケーションメニュー
  const template = [
    {
      label: '表示',
      submenu: [
        { role: 'reload', label: '再読み込み (Ctrl+R)' },
        { role: 'toggleDevTools', label: '検証モード (Ctrl+Shift+I)' }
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

  win.loadFile('index.html');
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

