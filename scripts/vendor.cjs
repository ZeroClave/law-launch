// Regenerate with jszip@3.10.1 and pdfjs-dist@5.6.205 installed locally.
// When JSZip's distribution is packaged separately, pass its package directory as argv[2].
const fs = require('node:fs');
const path = require('node:path');
const { gzipSync } = require('node:zlib');

const zip = process.argv[2] ? path.resolve(process.argv[2]) : packageDir('jszip');
const pdf = packageDir('pdfjs-dist');
function packageDir(name, from = __dirname) {
  return path.dirname(require.resolve(name + '/package.json', {paths: [from]}));
}
function read(dir, name) {
  return fs.readFileSync(path.join(dir, name), 'utf8');
}
function base64(dir, name) {
  return fs.readFileSync(path.join(dir, name)).toString('base64');
}

const jszip = read(zip, 'dist/jszip.min.js');
if (!jszip.includes('JSZip v3.10.1') || JSON.parse(read(pdf, 'package.json')).version !== '5.6.205') {
  throw new Error('Please verify API compatibility and licenses before changing vendor versions.');
}
const zipLicense = read(zip, 'LICENSE.markdown').split('GPL version 3')[0].trim();
const notices = [
  'JSZip 3.10.1 · MIT\n' + zipLicense,
  'pako\n' + read(packageDir('pako', zip), 'LICENSE'),
  'setimmediate\n' + read(packageDir('setimmediate', zip), 'LICENSE.txt'),
  'lie\n' + read(packageDir('lie', zip), 'license.md'),
  'immediate\n' + read(packageDir('immediate', packageDir('lie', zip)), 'LICENSE.txt'),
  'PDF.js 5.6.205 · Copyright 2024 Mozilla Foundation\n' +
    'Modified for ZeroClave to run pdf.worker.min.mjs as a classic worker.\n' + read(pdf, 'LICENSE'),
  'core-js 3.48.0 (PDF.js legacy build) · MIT\n' +
    '© 2013–2025 Denis Pushkarev (zloirock.ru), 2025–2026 CoreJS Company (core-js.io). All rights reserved.\n\n' +
    zipLicense.slice(zipLicense.indexOf('Permission is hereby granted')),
  'Adobe CMaps\n' + read(pdf, 'cmaps/LICENSE'),
  'PDFium fonts\n' + read(pdf, 'standard_fonts/LICENSE_FOXIT')
].join('\n\n');

const maps = path.join(pdf, 'cmaps');
const assets = {
  cMapUrl: Object.fromEntries(fs.readdirSync(maps).sort().filter(f => f.endsWith('.bcmap'))
    .map(f => [f, base64(maps, f)])),
  standardFontDataUrl: Object.fromEntries(['FoxitSymbol.pfb', 'FoxitDingbats.pfb']
    .map(f => [f, base64(path.join(pdf, 'standard_fonts'), f)]))
};
for (const file of ['pdf', 'pdf.worker']) {
  let code = read(pdf, 'legacy/build/' + file + '.min.mjs');
  // file: does not reliably allow module Workers, even with a local blob URL.
  if (file === 'pdf.worker') {
    code = '/* Modified for ZeroClave: use a classic worker, no module exports. */\n"use strict";\n' +
      code.replaceAll('import.meta.url', 'self.location.href')
        .replace(/export\{WorkerMessageHandler\};\s*$/, '');
    new (require('node:vm').Script)(code); // Verify classic syntax without running it.
  }
  assets[file] = gzipSync(code, {level: 9}).toString('base64');
}
const vendor = '/*!\n' + notices + '\n*/\n' + jszip +
  '\n;window.localPdfAssets = ' + JSON.stringify(assets) + ';\n';
if (/<\/script|<!--/i.test(vendor)) throw new Error('Cannot embed vendor code in an inline script.');
fs.writeFileSync(path.join(__dirname, '../src/vendor.js'), vendor);
