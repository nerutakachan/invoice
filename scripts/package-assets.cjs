'use strict';

const { copyFile, mkdir, readFile, writeFile } = require('node:fs/promises');
const { createPublicKey } = require('node:crypto');
const { basename, join } = require('node:path');

const dependencies = join(__dirname, '..', 'node_modules');
const weights = [300, 400, 500, 600, 700];
const fonts = [
  { package: '@fontsource/ibm-plex-mono', styles: weights.slice(0, 4).map(weight => `${weight}.css`) },
  { package: '@fontsource/ibm-plex-sans', styles: weights.map(weight => `${weight}.css`) },
  { package: '@fontsource-variable/noto-sans-jp', styles: ['index.css'] }
];

module.exports = async function packageAssets({ appOutDir }) {
  const app = join(appOutDir, 'resources', 'app');
  const licenseKeyFile = process.env.INVOICE_LICENSE_PUBLIC_KEY_FILE;
  if (licenseKeyFile) {
    const pem = (await readFile(licenseKeyFile, 'utf8')).trim();
    if (!pem.startsWith('-----BEGIN PUBLIC KEY-----')) throw new Error('Use an Ed25519 public key PEM for the license build.');
    const key = createPublicKey(pem);
    if (key.asymmetricKeyType !== 'ed25519') throw new Error('The license public key must be Ed25519.');
    if (key.equals(createPublicKey(require('./development-license-public-key.cjs')))) {
      throw new Error('The development license key cannot be embedded in a distribution build.');
    }
    const source = `'use strict';\nmodule.exports = ${JSON.stringify(key.export({ type: 'spki', format: 'pem' }))};\n`;
    await writeFile(join(app, 'electron', 'license', 'public-key.js'), source);
  }
  const styleLinks = [];
  for (const font of fonts) {
    const name = basename(font.package);
    const source = join(dependencies, font.package);
    const target = join(app, 'assets', name);
    await mkdir(join(target, 'files'), { recursive: true });
    const style = (await Promise.all(font.styles.map(file => readFile(join(source, file), 'utf8')))).join('\n');
    const files = new Set([...style.matchAll(/url\(\.\/files\/([\w.-]+)\)/g)].map(match => match[1]));
    await Promise.all([...files].map(file => copyFile(join(source, 'files', file), join(target, 'files', file))));
    await copyFile(join(source, 'LICENSE'), join(target, 'LICENSE'));
    await writeFile(join(target, 'font.css'), style.replaceAll("'Noto Sans JP Variable'", "'Noto Sans JP'"));
    styleLinks.push(`<link rel="stylesheet" href="assets/${name}/font.css">`);
  }

  const icons = join(app, 'assets', 'lucide');
  await mkdir(icons, { recursive: true });
  await copyFile(join(dependencies, 'lucide', 'dist', 'umd', 'lucide.min.js'), join(icons, 'lucide.min.js'));
  await copyFile(join(dependencies, 'lucide', 'LICENSE'), join(icons, 'LICENSE'));

  const index = join(app, 'index.html');
  const html = await readFile(index, 'utf8');
  // Keep the Web entry point as-is and use local assets in the Windows package.
  const packaged = html
    .replace(/^[ \t]*<link rel="preconnect" href="https:\/\/fonts\.(?:googleapis|gstatic)\.com"[^>]*>\r?\n/gm, '')
    .replace(/<link href="https:\/\/fonts\.googleapis\.com\/css2\?[^"]+" rel="stylesheet">/, styleLinks.join('\n  '))
    .replace(/<script src="https:\/\/unpkg\.com\/lucide@[^/]+\/dist\/umd\/lucide\.min\.js"><\/script>/,
      '<script src="assets/lucide/lucide.min.js"></script>');
  if (packaged.includes('https://fonts.') || !packaged.includes('assets/lucide/lucide.min.js')) {
    throw new Error('The packaged HTML did not switch to the local fonts and icons.');
  }
  await writeFile(index, packaged);
};
