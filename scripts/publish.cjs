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
const files = ['release/ZeroClave-Windows-x64.zip', 'release/ZeroClave-macOS-arm64.zip',
  'release/SHA256SUMS.txt', 'docs/images/redaction.png', 'docs/images/restore.png'];
const digest = data => 'sha256:' + createHash('sha256').update(data).digest('hex');

function publish(target, gh) {
  assert.match(target, /^[0-9a-f]{40}$/);
  const expected = files.map(file => ({
    file, name:path.basename(file), size:fs.statSync(file).size, hash:digest(fs.readFileSync(file))
  }));
  const checksums = expected.slice(0,2).map(a => a.hash.slice(7)+'  '+a.name+'\n').join('');
  assert.equal(fs.readFileSync(files[2], 'utf8'), checksums, 'ZIP checksum mismatch');
  function lookup() {
    const ids = gh('api', api, '--paginate', '--jq', '.[] | select(.tag_name=="'+version+'") | .id').trim();
    if (!ids) return null;
    assert.match(ids, /^\d+$/, 'Multiple releases found for this version');
    const release = JSON.parse(gh('api', api+'/'+ids));
    assert.equal(release.tag_name,version);
    return release;
  }
  function inspect(release, partial) {
    assert(release && !release.prerelease, 'Expected a stable release');
    const missing = [];
    for (const a of expected) {
      const asset = release.assets.find(item => item.name === a.name);
      if (partial && !asset) { missing.push(a.file); continue; }
      assert(asset && asset.state === 'uploaded' && asset.size === a.size, 'Missing or incomplete '+a.name);
      assert.equal(asset.digest,a.hash,'Digest mismatch for '+a.name);
    }
    return missing;
  }
  let release = lookup();
  if (!release) {
    gh('release','create',version,'--repo',repo,'--draft','--target',target,
      '--title','ZeroClave '+version,'--notes-file','docs/release.md');
    release = lookup();
  }
  assert(release,'Draft unavailable');
  if (release.draft) {
    const missing = inspect(release,true);
    if (missing.length) gh('release','upload',version,'--repo',repo,...missing);
    const draft = lookup();
    assert(draft?.draft && draft.id === release.id, 'Draft changed');
    inspect(draft,false);
    gh('release','edit',version,'--repo',repo,'--draft=false','--latest');
    release = lookup();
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
