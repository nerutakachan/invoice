'use strict';

const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');
const { version } = require('../package.json');

const project = join(__dirname, '..');
const temp = fs.realpathSync(tmpdir());
const staging = fs.mkdtempSync(join(temp, 'invoice-win-build-'));
const destination = join(project, 'dist');
const artifact = `invoice-${version}-win-x64.zip`;

try {
  const result = spawnSync(process.execPath, [
    require.resolve('electron-builder/cli.js'), '--win', '--x64', '--publish', 'never',
    `--config.directories.output=${staging}`
  ], { cwd: project, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
  } else {
    fs.mkdirSync(destination, { recursive: true });
    fs.copyFileSync(join(staging, artifact), join(destination, artifact));
    console.log(join(destination, artifact));
  }
} finally {
  if (fs.realpathSync(staging) === staging) fs.rmSync(staging, { recursive: true, maxRetries: 5, retryDelay: 200 });
}
