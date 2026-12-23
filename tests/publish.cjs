'use strict';
// Offline simulation using the exact files being published, never a GitHub session.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {publish} = require('../scripts/publish.cjs');
const tag = 'v'+require('../electron/package.json').version;
const target = '1'.repeat(40);
let current, edits=0, creates=0;
function fake(...args) {
  const [command,resource]=args;
  assert.equal(command,'api');
  const verb=args.includes('--method') ? args[args.indexOf('--method')+1] : 'GET';
  if(args.includes('--paginate')) return JSON.stringify([current?[current]:[]]);
  if (resource.startsWith('https://uploads.github.com/')) {
    const url=new URL(resource);
    assert.equal(url.pathname,'/repos/ZeroClave/law-launch/releases/42/assets');
    assert.equal(verb,'POST');
    assert(current.draft && args.includes('--input'));
    const name=args[args.indexOf('--input')+1],file=path.basename(name);
    assert.equal(url.searchParams.get('name'),file);
    assert(!current.assets.some(a=>a.name===file));
    const item={name:file,size:fs.statSync(name).size,state:'uploaded',
      digest:'sha256:'+createHash('sha256').update(fs.readFileSync(name)).digest('hex')};
    current.assets.push(item);
    return JSON.stringify(item);
  }
  if(verb==='POST') {
    assert(!current && args.includes('draft=true'));
    creates++;
    current={tag_name:tag,id:42,draft:true,prerelease:false,assets:[]};
  } else {
    assert.equal(resource,'repos/ZeroClave/law-launch/releases/42');
    if(verb==='PATCH') {
      assert(args.includes('draft=false') && current.draft && current.assets.length===6);
      assert.deepEqual(current.assets.map(a=>a.name).sort(), [
        'SHA256SUMS.txt','ZeroClave-Windows-x64.zip','ZeroClave-macOS-arm64.zip',
        'prompt.png','redaction.png','restore.png'
      ]);
      edits++;
      current.draft=false;
      current.published_at='test';
      current.html_url='offline-test';
    } else assert.equal(verb,'GET');
  }
  return JSON.stringify(current);
}
publish(target,fake);
publish(target,fake);
assert.equal(creates,1);
assert.equal(edits,1);
current.draft=true;
current.assets.pop();
publish(target,fake);
assert.equal(edits,2);
current.draft=true;
current.assets[0].digest='wrong';
assert.throws(()=>publish(target,fake),/Digest mismatch/);
assert.equal(edits,2);
console.log('PASS · 首次发布、重复运行、补传草稿及校验失败时停止（模拟 GitHub）');
