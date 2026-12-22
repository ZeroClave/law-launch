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
  if (args[0]==='api') return args.includes('--paginate') ? (current?'42':'') : JSON.stringify(current);
  const operation=args[1];
  if (operation==='create') {
    assert(!current && args.includes('--draft'));
    creates++;
    current={tag_name:tag,id:42,draft:true,prerelease:false,assets:[]};
  } else if (operation==='upload') {
    assert(current.draft);
    for(const name of args.slice(5)) {
      const file=path.basename(name);
      assert(!current.assets.some(a=>a.name===file));
      current.assets.push({name:file,size:fs.statSync(name).size,state:'uploaded',
        digest:'sha256:'+createHash('sha256').update(fs.readFileSync(name)).digest('hex')});
    }
  } else {
    assert.equal(operation,'edit');
    assert(args.includes('--draft=false') && current.draft && current.assets.length===5);
    edits++;
    current.draft=false;
    current.published_at='test';
    current.html_url='offline-test';
  }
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
