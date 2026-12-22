'use strict';
// Prove that a single copied HTML file runs with no sidecars or listening sockets.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {createRedactor} = require('../server/redact.cjs');

async function main() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(),'zc-copy-'));
  const target = path.join(folder,'脱敏工具 副本.html');
  let browser;
  try {
    fs.copyFileSync(path.resolve(__dirname,'../offline/ZeroClave.html'),target);
    const html = fs.readFileSync(target,'utf8');
    assert(html.includes("connect-src 'none'"));
    assert(!/redaction-endpoint|\/v1\/pii\/redact|启动本机联调\.command/.test(html));
    browser = await chromium.launch({channel:'chrome',headless:true});
    const page = await browser.newPage({offline:true,serviceWorkers:'block'});
    const issues = [];
    page.on('pageerror',err=>issues.push(err.message));
    page.on('request',request=>{
      if (/^https?:/.test(request.url())) issues.push(request.url());
    });
    page.setDefaultTimeout(6000);
    await page.goto(pathToFileURL(target).href);
    await page.click('#sample');
    const text = await page.inputValue('#source');
    const expected = await createRedactor()({text});
    await page.click('#mask');
    await page.waitForSelector('#masked:not([hidden])');
    const masked = await page.textContent('#masked');
    const normalized = str => str.replace(/_[A-Z2-9]{12}】/g,'】');
    assert.equal(normalized(masked),normalized(expected.masked_text));
    assert.equal(expected.mapping.length,6);
    assert.match(await page.textContent('#maskStatus'), /7 处/);
    await page.click('#toRestore');
    await page.fill('#reply',masked);
    await page.click('#restore');
    assert.equal(await page.textContent('#restored'),text);
    assert.deepEqual(issues,[]);
    console.log('PASS · 单独拷贝的 HTML 在断网 Chrome 中无需服务，示例与 Node 规则一致，回答原样还原');
  } finally {
    await browser?.close();
    fs.rmSync(folder,{recursive:true,force:true});
  }
}
main().catch(err=>{console.error(err);process.exitCode=1;});
