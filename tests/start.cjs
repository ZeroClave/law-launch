'use strict';
const {start} = require('../server/start.cjs');
const {makeCertificate} = require('./certificate.cjs');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const https = require('node:https');
const assert = require('node:assert/strict');
const {once} = require('node:events');

async function test() {
  const {key, cert} = makeCertificate();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'zc-start-'));
  let server;
  try {
    const ZC_TLS_KEY = path.join(temp,'test.key');
    const ZC_TLS_CERT = path.join(temp,'test.pem');
    fs.writeFileSync(ZC_TLS_KEY,key,{mode:0o600});
    fs.writeFileSync(ZC_TLS_CERT,cert,{mode:0o600});
    assert.throws(()=>start({ZC_TLS_KEY,ZC_TLS_CERT}));
    server = start({ZC_TLS_KEY,ZC_TLS_CERT,ZC_ALLOW_IPS:'127.0.0.1'});
    await once(server,'listening');
    const response = await new Promise((resolve,reject) => {
      const req = https.request('https://127.0.0.1:9443/v1/pii/redact', {
        method:'POST', headers:{'Content-Type':'application/json',Origin:'null'},ca:cert
      }, resolve);
      req.on('error',reject);
      req.end(JSON.stringify({text:'姓名：张三。'}));
    });
    assert.equal(response.statusCode,200);
    let raw = '';
    response.setEncoding('utf8');
    for await (const chunk of response) raw+=chunk;
    const data=JSON.parse(raw);
    assert.equal(data.mapping[0].value,'张三');
    assert.equal(data.masked_text,'姓名：'+data.mapping[0].token+'。');
    console.log('PASS · 服务器启动入口读取测试证书、白名单并返回正文和映射');
  } finally {
    server?.close();
    server?.closeAllConnections();
    fs.rmSync(temp,{recursive:true,force:true});
  }
}
test().catch(error=>{console.error(error); process.exitCode=1;});
