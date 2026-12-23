'use strict';
// Only a draft can be changed. Resume missing uploads without replacing existing files.
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const assert = require('node:assert/strict');
const repo = 'ZeroClave/law-launch';
const version = 'v' + require('../electron/package.json').version;
const api = 'repos/' + repo + '/releases';
const releaseDir = path.join('release',version);
const files = [
  ...['ZeroClave-Windows-x64.zip','ZeroClave-macOS-arm64.zip','SHA256SUMS.txt']
    .map(name => path.join(releaseDir,name)),
  'docs/images/prompt.png','docs/images/redaction.png','docs/images/restore.png'
];
const digest = data => 'sha256:' + createHash('sha256').update(data).digest('hex');

function publish(target, gh) {
  assert.match(target, /^[0-9a-f]{40}$/);
  const expected = files.map(file => ({
    file, name:path.basename(file), size:fs.statSync(file).size, hash:digest(fs.readFileSync(file))
  }));
  const checksums = expected.slice(0,2).map(a => a.hash.slice(7)+'  '+a.name+'\n').join('');
  assert.equal(fs.readFileSync(files[2], 'utf8'), checksums, 'ZIP checksum mismatch');
  // A draft may have no Git tag yet. Keep its numeric ID through the whole run.
  const request = (...args) => JSON.parse(gh('api',...args));
  const matches = request(api+'?per_page=100','--paginate','--slurp')
    .flat().filter(item => item.tag_name===version);
  assert(matches.length<=1,'Multiple releases found for this version');
  let release = matches[0] || request(api,'--method','POST','-f','tag_name='+version,
    '-f','name=ZeroClave '+version,'-f','target_commitish='+target,
    '-F','draft=true','-F','body=@docs/release.md');
  const id = release.id;
  assert(Number.isSafeInteger(id) && id>0);
  const resource = api+'/'+id;
  function readRelease() {
    const item=request(resource);
    assert(item.id===id && item.tag_name===version && !item.prerelease, 'Unexpected release');
    return item;
  }
  function inspect(release, partial) {
    assert(release && !release.prerelease, 'Expected a stable release');
    const missing = [];
    for (const a of expected) {
      const asset = release.assets.find(item => item.name === a.name);
      if (partial && !asset) { missing.push(a); continue; }
      assert(asset && asset.state === 'uploaded' && asset.size === a.size, 'Missing or incomplete '+a.name);
      assert.equal(asset.digest,a.hash,'Digest mismatch for '+a.name);
    }
    return missing;
  }
  release=readRelease();
  if (release.draft) {
    for (const asset of inspect(release,true)) {
      const mime = asset.name.endsWith('.zip') ? 'application/zip' :
        asset.name.endsWith('.png') ? 'image/png' : 'text/plain';
      const url='https://uploads.github.com/'+resource+'/assets?name='+encodeURIComponent(asset.name);
      const saved=request(url,'--method','POST','-H','Content-Type: '+mime,'--input',asset.file);
      assert(saved.name===asset.name && saved.state==='uploaded' && saved.size===asset.size);
      assert.equal(saved.digest,asset.hash,'Upload digest mismatch for '+asset.name);
      console.log('Uploaded',asset.name);
    }
    const draft=readRelease();
    assert(draft.draft, 'Draft changed');
    inspect(draft,false);
    request(resource,'--method','PATCH','-f','target_commitish='+target,
      '-F','draft=false','-f','make_latest=true');
    release=readRelease();
  }
  assert(release?.published_at && !release.draft, 'Release is not published');
  inspect(release,false);
  console.log(release.html_url,release.published_at);
  for (const asset of expected) console.log(asset.name,asset.size,asset.hash);
}
if (require.main === module) {
  process.chdir(path.join(__dirname,'..'));
  const target = process.env.GITHUB_SHA || execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  publish(target,(...args) => execFileSync('gh',args,{encoding:'utf8',stdio:['ignore','pipe','inherit']}));
}
module.exports={publish};
