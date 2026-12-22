// Explicit integration check. Only sends the synthetic text below, never an existing document.
'use strict';
const {chromium} = require('playwright');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const assert = require('node:assert/strict');
const endpoint = 'https://zeroclave.com/v1/pii/detect';
const sample = '测试材料，联系人王小明，联系邮箱 test@example.org。';

async function verify() {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  try {
    const page = await browser.newPage({serviceWorkers:'block'});
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    cdp.on('Network.responseReceived', ({response}) => {
      if (response.url === endpoint) console.log('API status', response.status);
    });
    cdp.on('Network.loadingFailed', info => {
      if (info.corsErrorStatus) console.log('CORS:', info.corsErrorStatus.corsError);
    });
    page.on('pageerror', e=>console.error('Page error',e.message));
    page.on('console',msg=>{
      if (msg.text().includes('CORS policy')) console.log(msg.text().slice(0,340));
    });
    await page.goto(pathToFileURL(path.resolve(__dirname,'../ZeroClave.html')).href);
    await page.fill('#source',sample);
    await page.click('#mask');
    await page.waitForFunction(()=>document.getElementById('maskView').getAttribute('aria-busy')==='false',
      null,{timeout:40000});
    if (!await page.isVisible('#verification')) {
      console.log('BLOCKED:', await page.textContent('#alertText'));
      assert(await page.isDisabled('#copyMasked'));
      assert.equal(await page.textContent('#masked'),'');
      process.exitCode = 2;
      return;
    }
    console.log('PASS · 真实接口已返回，命中数量',await page.textContent('#maskStatus'));
    const masked = await page.textContent('#masked');
    if (masked) {
      await page.click('#toRestore');
      await page.fill('#reply',masked);
      await page.click('#restore');
      assert.equal(await page.textContent('#restored'),sample);
    }
  } finally { await browser.close(); }
}
verify().catch(e=>{console.error(e);process.exitCode=1;});
