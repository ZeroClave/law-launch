'use strict';
const assert = require('node:assert/strict');
const {build} = require('../scripts/build.cjs');
const {createRedactor} = require('../server/redact.cjs');
const {restore} = require('../src/engine.js');

async function main() {
  for (const value of ['http://demo.invalid', 'https://demo.invalid/foo', 'https://user@demo.invalid', 'https://demo.invalid?q=3']) {
    assert.throws(()=>build(value));
  }
  const html = build('https://demo.invalid:9443');
  assert(html.includes('connect-src https://demo.invalid:9443/v1/pii/redact;'));
  assert(!html.includes('function detect('));
  const call = createRedactor();
  for (const data of [{}, {text:''}, {text:'x', rules:['bad']}, {text:'x', terms:['y']}, {text:'x',file:'file.docx'}, {text:'x',rules:null}]) {
    await assert.rejects(call(data), {statusCode:422});
  }
  await assert.rejects(call({text:'A'.repeat(50001)}), {statusCode:413});
  const text = '😀A\u200blice，电话：１３８００１３８０００。';
  const upstream = createRedactor(async raw => {
    assert.equal(raw,text);
    return [{start:2,end:8,kind:'姓名'}];
  });
  const data = await upstream({text});
  assert.deepEqual(data.mapping.map(e=>e.value), ['A\u200blice','１３８００１３８０００']);
  assert.equal(restore(data.masked_text,{entries:data.mapping}).text,text);
  const fails = createRedactor(async()=>{throw Object.assign(new Error(),{statusCode:502});});
  await assert.rejects(fails({text}),{statusCode:502});
  console.log('PASS · 接口配置、正文校验、服务端规则与检测位置合并、上游异常阻断');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
