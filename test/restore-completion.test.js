'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { finishRestore } = require('../electron/restore-completion');

function appActions() {
  const actions = [];
  return {
    actions,
    app: {
      relaunch: () => actions.push('relaunch'),
      exit: code => actions.push(['exit', code])
    }
  };
}

test('今すぐ再起動を選ぶと、確認後に再起動を予約して終了する', async () => {
  const { app, actions } = appActions();
  const window = { isDestroyed: () => false };
  let choose;
  const dialog = {
    showMessageBox(owner, options) {
      assert.equal(owner, window);
      assert.deepEqual(options.buttons, ['今すぐ再起動', 'アプリを終了']);
      assert.equal(options.defaultId, 0);
      assert.equal(options.cancelId, 1);
      assert.match(options.detail, /請求書/);
      return new Promise(resolve => { choose = resolve; });
    }
  };
  const finishing = finishRestore(app, dialog, window, '請求書');
  assert.deepEqual(actions, []);
  choose({ response: 0 });
  await finishing;
  assert.deepEqual(actions, ['relaunch', ['exit', 0]]);
});

for (const response of [1, -1]) {
  test(`終了またはダイアログが閉じられた場合はアプリを終了する (${response})`, async () => {
    const { app, actions } = appActions();
    await finishRestore(app, {
      showMessageBox: async () => ({ response })
    }, { isDestroyed: () => false }, '請求書');
    assert.deepEqual(actions, [['exit', 0]]);
  });
}

test('親ウィンドウが閉じられていても確認を表示する', async () => {
  const { app, actions } = appActions();
  await finishRestore(app, {
    showMessageBox: async (...args) => {
      assert.equal(args.length, 1);
      assert.equal(args[0].cancelId, 1);
      return { response: 1 };
    }
  }, { isDestroyed: () => true }, '請求書');
  assert.deepEqual(actions, [['exit', 0]]);
});

test('再起動リクエストに失敗しても編集画面に戻らず終了する', async t => {
  const { app, actions } = appActions();
  const log = t.mock.method(console, 'error', () => {});
  app.relaunch = () => { throw new Error('relaunch failed'); };
  await finishRestore(app, {
    showMessageBox: async () => ({ response: 0 })
  }, { isDestroyed: () => false }, '請求書');
  assert.equal(log.mock.callCount(), 1);
  assert.deepEqual(actions, [['exit', 0]]);
});
