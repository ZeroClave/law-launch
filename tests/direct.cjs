'use strict';
// Contract fixture only. Nothing in this test can reach the live API.
const {chromium} = require('playwright');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const assert = require('node:assert/strict');
const url = 'https://zeroclave.com/v1/pii/detect';
const sample = '😀AzurePine 13800138000，云帆。AzurePine';
async function main() {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  try {
    const page = await browser.newPage({offline:true,serviceWorkers:'block'});
    page.setDefaultTimeout(6000);
    const errors=[], requests=[];
    let mode='success';
    page.on('pageerror',e=>errors.push(e.message));
    await page.route(/^https?:/i, async route=>{
      const request = route.request();
      if (request.url() !== url) { errors.push(request.url()); return route.abort(); }
      if (request.method() === 'OPTIONS') return route.fulfill({status:204,headers:{
        'access-control-allow-origin':'null','access-control-allow-methods':'POST',
        'access-control-allow-headers':'content-type,x-request-id'}});
      requests.push(request);
      const {id,text,revision} = request.postDataJSON().texts[0];
      if (mode==='network') return route.abort('failed');
      const entities = mode === 'empty' ? [] : [
        {start:1,end:10,type:'NAME'}, {start:Array.from(text).length - 9,end:Array.from(text).length,type:'NAME'}
      ];
      return route.fulfill({status:200,headers:{'access-control-allow-origin':'null'},json:{
        request_id:request.headers()['x-request-id'], model_version:'synthetic-1',
        results:[{id,revision,status:mode==='partial'?'partial':'complete',entities}]
      }});
    });
    await page.goto(pathToFileURL(path.resolve(__dirname,'../ZeroClave.html')).href);
    const fill = text=>page.fill('#source',text);
    const wait = () => page.waitForFunction(()=>document.getElementById('maskView').getAttribute('aria-busy')==='false');
    await fill(sample);
    await page.click('#addTerm');
    await page.fill('#term','云帆\n不在原文的词');
    await page.click('#saveTerm');
    assert.equal(requests.length,0);
    await page.click('#mask');
    await wait();
    assert.equal(requests.length,1);
    const req = requests[0];
    assert.equal(req.method(),'POST');
    const {id,revision} = req.postDataJSON().texts[0];
    assert.deepEqual(req.postDataJSON(),{texts:[{id,revision,text:sample}]});
    assert(!req.headers().authorization && !req.headers().cookie);
    assert((await page.textContent('#verification')).includes(req.headers()['x-request-id']));
    assert.match(await page.textContent('#verification'),/2 处.*synthetic-1/);
    const masked = await page.textContent('#masked');
    // The unmarked phone number must not be silently matched by an offline rule.
    assert.match(masked,/^😀(【姓名[^】]+】) 13800138000，【自定义[^】]+】。\1$/u);
    await page.click('#toRestore');
    await page.fill('#reply','\n'+masked+'\n');
    await page.click('#restore');
    assert.equal(await page.textContent('#restored'),'\n'+sample+'\n');
    assert.equal(requests.length,1);
    await page.click('#toMask');
    for (mode of ['partial','network','empty']) {
      await fill(sample + mode);
      await page.click('#mask');
      await page.click('#confirmClear');
      await wait();
      if (mode !== 'empty') {
        assert(await page.isDisabled('#copyMasked'));
        assert.equal(await page.textContent('#masked'),'');
        assert.equal(await page.textContent('#verification'),'');
        assert.match(await page.textContent('#alertText'),mode==='partial'?/不完整/:/跨域/);
      } else {
        const output = await page.textContent('#masked');
        assert(output.includes('AzurePine') && output.includes('13800138000') && !output.includes('云帆'));
        assert.match(await page.textContent('#verification'),/0 处/);
      }
    }
    assert.equal(requests.length,4);
    assert.deepEqual(errors,[]);
    console.log('PASS · 直连页模拟响应，精确使用返回位置与自定义词，显示请求 ID，失败无正则降级');
  } finally {await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
