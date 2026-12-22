'use strict';
// Default is a live DOCX integration test. --offline stubs IPC before importing a PDF.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright');
const JSZip = require('jszip');

const offline = process.argv.includes('--offline');
const customPath = process.argv.slice(2).find(arg => !arg.startsWith('--'));
const executablePath = customPath ? path.resolve(customPath) : path.resolve(__dirname,
  process.platform === 'win32' ? '../release/ZeroClave-win32-x64/ZeroClave.exe' :
  '../release/ZeroClave.app/Contents/MacOS/ZeroClave');
const sample = '测试材料，联系人王小明，联系邮箱 test@example.org。';

async function syntheticDocx() {
  const zip = new JSZip();
  zip.file('[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:body><w:p><w:r><w:t>' + sample + '</w:t></w:r></w:p></w:body></w:document>');
  return {
    name:'合成示例.docx',
    mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer:await zip.generateAsync({type:'nodebuffer'})
  };
}

async function verify(app) {
  const page = await app.firstWindow({timeout:20000});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const el = id => page.locator('#' + id);
  const click = id => el(id).click();
  await el('source').waitFor({state:'visible'});
  assert.match(await page.title(), /ZeroClave/i);
  assert.deepEqual(await page.evaluate(() => ({
    detect:typeof window.zeroClave?.detect,
    require:typeof window.require,
    process:typeof window.process,
    module:typeof window.module
  })), {detect:'function', require:'undefined', process:'undefined', module:'undefined'});

  if (offline) {
    await app.evaluate(({ipcMain}) => {
      ipcMain.removeHandler('zc:detect');
      globalThis.zcTestCalls = 0;
      ipcMain.handle('zc:detect', () => {
        globalThis.zcTestCalls++;
        return {ok:false,code:'network'};
      });
    });
    const calls = () => app.evaluate(() => globalThis.zcTestCalls);
    const {pdf} = require('./import.cjs');
    const line = '张三委托李四';
    await el('file').setInputFiles({name:'虚构案例.pdf', mimeType:'application/pdf',buffer:await pdf(line,2)});
    await page.waitForFunction(() => document.querySelector('#source').value || document.querySelector('#alertText').textContent);
    assert.equal(await el('source').inputValue(),line+'\n\n'+line,await el('alertText').textContent());
    await click('clearSource');
    await click('sample');
    assert.match(await el('source').inputValue(),/13800138000/);
    assert.equal(await calls(),0);
    if (process.env.ZC_SCREENSHOT) await page.screenshot({path:process.env.ZC_SCREENSHOT, scale:'css'});
    await click('mask');
    await el('alertText').waitFor({state:'visible'});
    assert.match(await el('alertText').textContent(),/无法连接 ZeroClave/);
    assert.equal(await calls(),1);
    assert(await el('verification').isHidden());
    assert(await el('copyMasked').isDisabled());
    assert.equal(await el('masked').textContent(),'');
    assert.deepEqual(errors,[]);
    console.log('PASS · 本机两页中文 PDF 预览、填入示例、点击前无检测、网络错误时不生成本地结果');
    return;
  }
  await el('file').setInputFiles(await syntheticDocx());
  await page.waitForFunction(() => document.getElementById('source').value !== '');
  assert.equal(await el('source').inputValue(), sample);
  assert(await el('source').isEditable());
  assert(await el('mask').isEnabled());
  assert.equal(await el('maskView').getAttribute('aria-busy'), 'false');
  assert(await el('verification').isHidden());
  assert.equal(await el('masked').textContent(), '');
  assert(await el('copyMasked').isDisabled());

  await click('mask');
  await page.waitForFunction(() => document.getElementById('maskView').getAttribute('aria-busy') === 'false',
    null, {timeout:45000});
  assert(await el('verification').isVisible(), '未收到检测结果。' + await el('alertText').textContent());
  const proof = await el('verification').textContent();
  assert.match(proof, /ZeroClave.*[1-9]\d*\s*处检测结果/);
  assert.match(proof, /请求\s*ID\s+[\w.-]{1,64}\s*$/);
  assert.doesNotMatch(proof, /(?:undefined|null)\s*$/);
  assert(await el('copyMasked').isEnabled());
  const masked = await el('masked').textContent();
  assert.notEqual(masked, sample);
  assert.match(masked, /【[^】]+】/);
  console.log(proof);

  await click('toRestore');
  const before = '  摘要\n\n';
  const after = '\n\t复核  \n';
  await el('reply').fill(before + masked + after);
  await click('restore');
  await el('restored').waitFor({state:'visible'});
  assert.equal(await el('restored').textContent(), before + sample + after);
  await click('newTask');
  await click('confirmClear');
  await el('source').waitFor({state:'visible'});
  for (const id of ['source','reply']) assert.equal(await el(id).inputValue(), '');
  for (const id of ['masked','restored','verification']) assert.equal(await el(id).textContent(), '');
  for (const id of ['showMap','copyMasked','copyRestored']) assert(await el(id).isDisabled());
  assert.deepEqual(errors, []);
  console.log('PASS · Electron 渲染进程隔离、DOCX 预览、真实检测、精确还原与任务清理');
}

async function main() {
  fs.accessSync(executablePath, fs.constants.X_OK);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'zc-electron-'));
  let app;
  try {
    app = await _electron.launch({executablePath, args:['--user-data-dir=' + profile], timeout:30000});
    await verify(app);
  } finally {
    try { await app?.close(); }
    finally { fs.rmSync(profile, {recursive:true, force:true, maxRetries:3}); }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
