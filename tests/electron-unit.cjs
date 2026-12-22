'use strict';
const assert = require('node:assert/strict');
const {createRequests} = require('../electron/requests.cjs');
const {build} = require('../scripts/build.cjs');
const a='a'.repeat(32), b='b'.repeat(32);
const text = '示例文本';
async function main() {
  const desktop = build(undefined,{desktop:true});
  assert(desktop.includes("connect-src 'none'"));
  assert(!desktop.includes("fetch(endpoint.href"));
  assert(!desktop.includes("function createMasker("));
  assert(desktop.includes('window.zeroClave.detect('));
  let calls=0;
  const basic = createRequests(async (input,{onComplete})=>{
    calls++;
    assert.equal(input,text);
    onComplete({requestId:'req-1',modelVersion:'demo'});
    return [{start:0,end:2,kind:'姓名'}];
  },50000);
  for(const [id,invalid] of [[a,null],[a,' '],[a,'a'.repeat(50001)],[a,'\ud800'],[a,{}],['other',text]]) {
    assert.deepEqual(await basic.submit(id,invalid),{ok:false,code:'invalid'});
  }
  assert.equal(calls,0);
  const good = await basic.submit(a,text);
  assert(good.ok);
  assert.equal(calls,1);
  assert.equal(good.verification.requestId,'req-1');
  assert(!JSON.stringify(good).includes(text));
  let release;
  const slow = createRequests(async (_,{signal})=> {
    await new Promise(resolve=>{release=resolve;});
    assert(signal.aborted);
    return [];
  },100);
  const pending = slow.submit(a,text);
  slow.cancel(b);
  assert.equal((await slow.submit(b,text)).code,'busy');
  slow.cancel(a);
  release();
  assert.equal((await pending).code,'cancelled');
  for (const [statusCode,code] of [[429,'rate'],[502,'incomplete'],[504,'timeout'],[500,'failed']]) {
    const unavailable = createRequests(async()=>{throw Object.assign(new Error(text),{statusCode});},100);
    assert.deepEqual(await unavailable.submit(a,text),{ok:false,code});
  }
  console.log('PASS · 桌面请求输入检查、取消、超时、异常和返回内容');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
