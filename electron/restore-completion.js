'use strict';

async function finishRestore(app, dialog, window, directory) {
  const options = {
    type: 'info',
    title: 'バックアップの復元が完了しました',
    message: '復元したデータを使うには、アプリの再起動が必要です。',
    detail: `復元先：${directory}`,
    buttons: ['今すぐ再起動', 'アプリを終了'],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  };
  try {
    const { response } = await (window.isDestroyed()
      ? dialog.showMessageBox(options)
      : dialog.showMessageBox(window, options));
    if (response === 0) app.relaunch();
  } catch (error) {
    console.error('復元後の再起動処理に失敗しました。', error);
  } finally {
    // The restore is already recorded on disk. A renderer unload handler must not reopen the old session.
    app.exit(0);
  }
}

module.exports = { finishRestore };
