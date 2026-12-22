'use strict';
const assert = require('node:assert/strict');
const https = require('node:https');
const { once } = require('node:events');
const { makeCertificate } = require('./certificate.cjs');
const { createServer } = require('../server/https.cjs');

const tls = makeCertificate();
const sample = {text:'测试文本', rules:['姓名'], terms:[]};
const result = {masked_text:'【姓名_01_TEST】', mapping:[{token:'【姓名_01_TEST】',value:sample.text,kind:'姓名'}]};
const json = JSON.stringify(sample);
const max = 512 * 1024;

async function useServer(allowIPs, test, hostname = '127.0.0.1') {
  const calls = [];
  const server = createServer({...tls, allowIPs, redact:async data => {
    calls.push(data);
    if (data.fail) throw Object.assign(new Error('private ' + sample.text), {statusCode:data.fail});
    return result;
  }});
  server.listen(0, hostname);
  await once(server, 'listening');
  const { port } = server.address();
  const request = ({path='/v1/pii/redact', method='POST', body=json, headers={}, noOrigin=false} = {}) =>
    new Promise((resolve,reject) => {
      const req = https.request({
        hostname, port, path, method, ca:tls.cert, agent:false,
        headers:{'Content-Type':'application/json', ...(!noOrigin ? {Origin:'null'} : {}), ...headers}
      }, res => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { data += chunk; });
        res.on('end', () => resolve({status:res.statusCode, headers:res.headers, data}));
        res.on('error', reject);
      });
      req.on('error', reject);
      req.end(body);
    });
  try {
    await test(request,calls);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

async function main() {
  for (const allowIPs of ['*','0.0.0.0/0','::/0','::ffff:0:0/96','::ffff:127.0.0.1/90','127.0.0.1/33','::1/129','127.0.0.1,','localhost']) {
    assert.throws(() => createServer({...tls, allowIPs, redact:async () => result}), /IP addresses/);
  }
  for (const allow of [undefined,'','192.0.2.4, 2001:db8::/32','::/1']) {
    await useServer(allow, async (request,calls) => {
      const response = await request({headers:{'X-Forwarded-For':'192.0.2.4'}});
      assert.equal(response.status,403);
      assert.equal(response.headers['access-control-allow-origin'],'null');
      assert.equal(response.headers['cache-control'],'no-store');
      assert.equal(calls.length,0);
      const options = await request({method:'OPTIONS',body:'',headers:{
        'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type'
      }});
      assert.equal(options.status,204);
      assert.equal(options.headers['access-control-allow-methods'],'POST');
      assert.equal(options.headers['access-control-allow-headers'],'Content-Type');
      assert.equal(options.data,'');
      assert.equal(calls.length,0);
    });
  }
  for (const allow of ['127.0.0.1','127.0.0.0/8','::ffff:7f00:1','::ffff:127.0.0.0/104']) {
    await useServer(allow, async (request,calls) => {
      const response = await request();
      assert.equal(response.status,200);
      assert.equal(response.headers['cache-control'],'no-store');
      assert.equal(response.headers['access-control-allow-origin'],'null');
      assert.equal(response.headers['access-control-allow-credentials'],undefined);
      assert.deepEqual(calls,[sample]);
      assert.deepEqual(JSON.parse(response.data),result);
    });
  }
  await useServer('::1/128', async request => {
    assert.equal((await request()).status,200);
  }, '::1');
  await useServer('127.0.0.1', async (request,calls) => {
    assert.equal((await request({method:'GET',body:''})).status,405);
    assert.equal((await request({path:'/unconfigured'})).status,404);
    const foreign = await request({headers:{Origin:'https://example.org'}});
    assert.equal(foreign.status,403);
    assert.equal(foreign.headers['access-control-allow-origin'],undefined);
    assert.equal((await request({body:'{'})).status,400);
    assert.equal((await request({body:Buffer.from([34,255,34])})).status,400);
    assert.equal((await request({headers:{'Content-Type':'text/plain'}})).status,415);
    assert.equal((await request({headers:{'Content-Encoding':'gzip'}})).status,415);
    assert.equal((await request({body:' '.repeat(max+1)})).status,413);
    assert.equal((await request({body:' '.repeat(max+1),headers:{'Transfer-Encoding':'chunked'}})).status,413);
    assert.equal(calls.length,0);
    const padded = json + ' '.repeat(max-Buffer.byteLength(json));
    assert.equal((await request({body:padded,noOrigin:true,headers:{'Content-Type':'application/json; charset=UTF-8'}})).status,200);
    assert.deepEqual(calls,[sample]);
    for (const fail of [400,413,422,429,502,503,504,'unexpected']) {
      const r = await request({body:JSON.stringify({fail})});
      assert.equal(r.status,typeof fail === 'string' ? 500 : fail);
      assert.ok(!r.data.includes(sample.text));
      assert.deepEqual(Object.keys(JSON.parse(r.data).error),['code']);
    }
  });
  console.log('PASS · HTTPS 回环测试、IP 白名单、预检、大小限制与错误处理');
}

main().catch(e => { console.error(e); process.exitCode = 1; });
