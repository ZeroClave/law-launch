'use strict';

// Runs against the built file, or an isolated inline page before the first build.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const JSZip = require('jszip');
const { PDFDocument, PDFString, PDFName } = require('pdf-lib');
const { chromium } = require('playwright');

function fixturePage() {
  const built = path.resolve(__dirname, '../ZeroClave.html');
  if (fs.existsSync(built) && !process.env.ISOLATED) return {path: built, dispose() {}};
  const file = path.join(os.tmpdir(), 'zc-import-' + process.pid + '.html');
  const scripts = ['vendor', 'import'].map(name => '<script>' +
    fs.readFileSync(path.resolve(__dirname, '../src/' + name + '.js'), 'utf8') + '</script>');
  const csp = "default-src 'none'; script-src 'self' 'unsafe-inline' blob:; worker-src blob:; connect-src 'none'; style-src 'unsafe-inline'; img-src data: blob:";
  fs.writeFileSync(file, '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    csp + '">' + scripts.join('\n'));
  return {path: file, dispose() { fs.unlinkSync(file); }};
}

async function word(body) {
  const zip = new JSZip();
  zip.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    body + '</w:body></w:document>');
  zip.file('word/header1.xml', '<w:t>不应出现在正文</w:t>');
  return zip.generateAsync({type: 'nodebuffer', compression: 'DEFLATE'});
}

// Construct a digital PDF that needs a built-in Chinese CMap, without using system fonts.
async function pdf(text, count = 1) {
  const doc = await PDFDocument.create();
  const context = doc.context;
  const font = context.register(context.obj({
    Type: 'Font', Subtype: 'Type0', BaseFont: 'STSong-Light', Encoding: 'UniGB-UCS2-H',
    DescendantFonts: [context.register(context.obj({
      Type: 'Font', Subtype: 'CIDFontType0', BaseFont: 'STSong-Light',
      CIDSystemInfo: {Registry: PDFString.of('Adobe'), Ordering: PDFString.of('GB1'), Supplement: 0},
      FontDescriptor: {
        Type: 'FontDescriptor', FontName: 'STSong-Light', FontBBox: [-25, -254, 1000, 880],
        Ascent: 752, CapHeight: 737, Descent: -271, Flags: 6, ItalicAngle: 0, StemV: 58,
      },
    }))],
  }));
  for (let i = 0; i < count; i++) {
    const page = doc.addPage([600, 800]);
    if (text) {
      page.node.set(PDFName.of('Resources'), context.obj({Font: {F1: font}}));
      const hex = Buffer.from(text, 'utf16le').swap16().toString('hex');
      page.node.addContentStream(context.register(context.stream('BT /F1 12 Tf 50 700 Td <' + hex + '> Tj ET')));
    }
  }
  return Buffer.from(await doc.save());
}

async function run() {
  const fixture = fixturePage();
  const browser = await chromium.launch({channel: 'chrome', headless: true});
  try {
    const context = await browser.newContext({offline: true, serviceWorkers: 'block'});
    const page = await context.newPage();
    if (process.env.DEBUG_IMPORT) {
      page.on('console', msg => console.log(msg.type(), msg.text()));
      page.on('pageerror', error => console.error(error));
      page.on('requestfailed', request => console.error(request.url(), request.failure()));
    }
    const issues = [];
    context.on('request', request => {
      if (/^https?:/i.test(request.url())) issues.push(request.url());
    });
    page.on('pageerror', error => issues.push(error.message));
    page.on('console', msg => {
      if (msg.type() === 'error') issues.push(msg.text());
    });
    await page.goto(pathToFileURL(fixture.path).href);
    const read = (name, buffer, limits = {}) => page.evaluate(async ({name, encoded, limits}) => {
      const file = new File([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))], name);
      try {
        return {text: await window.readLocalDocument(file, {maxChars: 5000, maxBytes: 1048576, ...limits})};
      } catch (error) {
        return {error: error.message};
      }
    }, {name, encoded: buffer.toString('base64'), limits});

    const docx = await word('<w:p><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr>' +
      '<w:r><w:t>姓名：</w:t><w:t>王明</w:t><w:br/><w:t>委托</w:t></w:r></w:p>' +
      '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>甲</w:t></w:r></w:p></w:tc>' +
      '<w:tc><w:p><w:r><w:t>乙</w:t></w:r></w:p></w:tc></w:tr></w:tbl>');
    const expected = '姓名：王明\n委托\n甲\t乙';
    assert.deepEqual(await read('委托.DOCX', docx, {maxChars: expected.length}), {text: expected});
    assert.match((await read('超限.docx', docx, {maxChars: 4})).error, /超过 4 字/);
    assert.match((await read('过大.docx', docx, {maxBytes: 1})).error, /文件超过/);
    assert.match((await read('空.docx', await word(''))).error, /粘贴/);
    assert.match((await read('坏.docx', Buffer.from('bad'))).error, /粘贴/);
    assert.match((await read('旧版.doc', docx)).error, /仅支持/);
    const chinese = '张三委托李四';
    const sample = await pdf(chinese, 2);
    assert.deepEqual(await read('中文.pdf', sample), {text: chinese + '\n\n' + chinese});
    assert.match((await read('空白.pdf', await pdf(''))).error, /OCR/);
    assert.match((await read('超长.pdf', sample, {maxChars: 3})).error, /超过 3 字/);
    assert.match((await read('超页.pdf', await pdf('', 301))).error, /超过 300 页/);
    assert.match((await read('错误.pdf', Buffer.from('bad'))).error, /粘贴/);
    if (path.basename(fixture.path) === 'ZeroClave.html') {
      for (const [name, mimeType, buffer, text] of [
        ['材料.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', docx, expected],
        ['材料.pdf', 'application/pdf', sample, chinese + '\n\n' + chinese],
      ]) {
        const ui = await context.newPage();
        ui.on('pageerror', error => issues.push(error.message));
        await ui.goto(pathToFileURL(fixture.path).href);
        await ui.locator('#file').setInputFiles({name, mimeType, buffer});
        await ui.waitForFunction(() => document.querySelector('#source').value !== '', null, {timeout: 8000});
        assert.equal(await ui.locator('#source').inputValue(), text);
        assert.equal(await ui.locator('#source').isEditable(), true);
        assert.equal(await ui.locator('#masked').isVisible(), false);
        await ui.close();
      }
      console.log('PASS · 单文件网页可通过文件控件导入 Word 和 PDF，原文可编辑，尚未脱敏');
    }
    assert.deepEqual(issues, []);
    console.log('PASS · 离线 DOCX、中文 PDF 提取及超限、错误提示，无网络请求或脚本错误');
  } finally {
    await browser.close();
    fixture.dispose();
  }
}

module.exports = {pdf};
if (require.main === module) run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
