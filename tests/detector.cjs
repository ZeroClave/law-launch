'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createDetector } = require('../server/detector.cjs');

// All requests use injected, in-process responses.
const endpoint = 'https://detector.example.invalid/v1/pii/detect';
const text = '😀王明🔷深圳';
const fault = status => error => error instanceof Error && error.statusCode === status
  && !error.message.includes('王明') && !error.message.includes('example.invalid') && !error.cause;
const fake = fetchImpl => createDetector(endpoint, { fetchImpl });

function detector(change = () => {}, factory = createDetector) {
  return factory(endpoint, { fetchImpl: async (url, init) => {
    assert.equal(url, endpoint);
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.equal(init.mode, 'cors');
    assert.equal(init.referrerPolicy, 'no-referrer');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.cache, 'no-store');
    assert.ok(init.signal instanceof AbortSignal);
    const headers = new Headers(init.headers);
    assert.equal(headers.get('authorization'), null);
    assert.equal(headers.get('content-type'), 'application/json');
    const requestId = headers.get('x-request-id');
    assert.match(requestId, /^[A-Za-z0-9_.-]{1,64}$/);
    const payload = JSON.parse(init.body);
    const [{ id, revision }] = payload.texts;
    assert.deepEqual(payload, { texts: [{ id, revision, text }] });
    const result = { id, revision, status: 'complete', entities: [
      { start: 1, end: 3, type: 'NAME' }, { start: 4, end: 6, type: 'LOCATION' }
    ] };
    const data = { request_id: requestId, model_version: 'fixture', results: [result] };
    const options = { headers: { 'x-request-id': requestId } };
    change(result, data, options);
    return Response.json(data, options);
  } });
}

async function run() {
  assert.equal(createDetector, require('../src/detector.js').createDetector);
  const browser = vm.createContext({ crypto, URL, TextDecoder, AbortController, setTimeout, clearTimeout });
  vm.runInContext(fs.readFileSync(require.resolve('../src/detector.js'), 'utf8'), browser);
  const browserFactory = vm.runInContext('createDetector', browser);
  let completed = 0;
  let expectedId;
  let metadata;
  const browserDetect = detector((result, data, options) => {
    expectedId = data.request_id;
    options.headers = {}; // X-Request-Id may not be exposed under CORS.
  }, browserFactory);
  const spans = await browserDetect(text, { onComplete(info) { completed++; metadata = { ...info }; } });
  assert.deepEqual(metadata, { requestId: expectedId, modelVersion: 'fixture' });
  assert.deepEqual(Array.from(spans, s => text.slice(s.start, s.end)), ['王明', '深圳']);
  await assert.rejects(detector(r => { r.status = 'partial'; })(text, { onComplete() { completed++; } }), fault(502));
  assert.equal(completed, 1);
  const cancelled = error => fault(504)(error) && error.name === 'AbortError' && error.cancelled && !error.network;
  const already = new AbortController();
  already.abort(text);
  await assert.rejects(fake(assert.fail)(text, { signal: already.signal }), cancelled);
  const active = new AbortController();
  const pending = fake((url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  }))(text, { signal: active.signal });
  active.abort(new Error(text));
  await assert.rejects(pending, cancelled);
  for (const url of [undefined, '', '/v1/pii/detect', 'http://example.invalid/detect',
    'https://user@example.invalid/detect', endpoint + '?x', endpoint + '#', 'https://:bad/detect']) {
    assert.throws(() => createDetector(url, {fetchImpl: assert.fail}), fault(503));
  }
  assert.deepEqual(await detector()(text), [
    { start: 2, end: 4, kind: '姓名' }, { start: 6, end: 8, kind: '地址' }
  ]);
  assert.deepEqual(await detector(r => { r.entities = []; })(text), []);
  const labels = ['ORGANIZATION', 'PHONE', 'EMAIL', 'ID_CARD', 'BANK_CARD', 'AGE', 'NEW_KIND'];
  const all = await detector(r => {
    r.entities = labels.map(type => ({ type, start: 0, end: 1 }));
  })(text);
  assert.deepEqual(all.map(item => item.kind), ['机构', '电话', '邮箱', '身份证', '银行卡', '其他', '其他']);
  for (const change of [
    r => { r.status = 'partial'; }, r => { r.status = 'partial'; r.entities = []; },
    r => { r.id = 'old'; }, r => { r.revision = 'old'; },
    (_, data) => { data.request_id = 'old'; }, (_, data) => { data.results = []; },
    (_, data) => { data.results.push(data.results[0]); }, (_, data) => { delete data.model_version; },
    (_, data, options) => { options.headers['x-request-id'] = 'old'; },
    r => { r.entities[0].start = -1; }, r => { r.entities[0].end = 7; },
    r => { r.entities[0].end = 1; }, r => { r.entities[0].end = 1.5; },
    r => { r.entities[0].type = 'bad label'; }, r => { r.entities = [null]; },
    r => { r.entities = Array(5001).fill(r.entities[0]); }
  ]) await assert.rejects(detector(change)(text), fault(502));

  for (const status of [301, 400, 429, 500, 503, 504]) {
    await assert.rejects(fake(async () => new Response(text, { status }))(text),
      fault([429, 503, 504].includes(status) ? status : 502));
  }
  await assert.rejects(fake(async () => { throw new TypeError(text); })(text),
    error => fault(503)(error) && error.network === true);
  await assert.rejects(fake(async () => new Response(text, { status: 503 }))(text),
    error => fault(503)(error) && !error.network);
  const broken = new ReadableStream({ start(controller) { controller.error(new Error(text)); } });
  await assert.rejects(fake(async () => new Response(broken))(text),
    error => fault(503)(error) && error.network === true);
  await assert.rejects(fake(async () => { throw new DOMException(text, 'TimeoutError'); })(text), fault(504));
  await assert.rejects(fake(async () => new Response(text))(text), fault(502));
  await assert.rejects(fake(async () => new Response(new Uint8Array(1048577)))(text), fault(502));
  await assert.rejects(fake(assert.fail)('\ud800'), fault(502));
  await assert.rejects(fake(assert.fail)('王'.repeat(100001)), fault(502));
  console.log('PASS · ZeroClave 检测请求、码点换算、未知类型、结果关联、超时及异常处理（合成数据）');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
