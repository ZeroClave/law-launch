'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {build} = require('../scripts/build.cjs');
const meta = require('./package.json');
const root = path.resolve(__dirname,'..');
const stage = path.join(__dirname,'.stage');
const release = path.join(root,'release','v'+meta.version);

function prepare() {
  // Package an explicit file list only, never the working tree or build toolchain.
  const tmp = fs.mkdtempSync(path.join(stage,'app-'));
  function write(name, content) {fs.writeFileSync(path.join(tmp,name),content);}
  const {name,productName,version,description,main} = meta;
  write('package.json',JSON.stringify({name,productName,version,description,main,private:true},null,2));
  for (const file of ['main.cjs','requests.cjs','preload.cjs']) write(file,fs.readFileSync(path.join(__dirname,file)));
  for (const file of ['engine.js','detector.js']) write(file,fs.readFileSync(path.join(root,'src',file)));
  const names = ['engine.js','client.js','ui.js','vendor.js','import.js'];
  let count = 0;
  const page = build(undefined,{desktop:true})
    .replace("script-src 'self' 'unsafe-inline' blob:","script-src 'self' blob:")
    .replace(/<script>([\s\S]*?)<\/script>/g,(_,js)=>{
      const file = names[count++];
      if (!file) throw Error('Unexpected desktop script');
      write(file, js);
      return '<script src="' + file + '"></script>';
    });
  if (count!==names.length || !page.includes("connect-src 'none'") ||
      !page.includes("script-src 'self' blob:") || page.includes('<script>')) throw Error('Check desktop CSP or template');
  write('index.html',page);
  return tmp;
}
function command(bin,args,wd) {
  execFileSync(bin,args,{cwd:wd,stdio:'inherit'});
}
async function packageTarget(tmp, platform) {
  const {packager} = await import('@electron/packager');
  const mac = platform === 'darwin';
  const arch = mac ? 'arm64' : 'x64';
  const output = fs.mkdtempSync(path.join(stage, 'out-'));
  try {
    const [folder] = await packager({
      dir:tmp, out:output, overwrite:false, prune:false, platform, arch,
      asar:true, name:'ZeroClave', executableName:'ZeroClave', electronVersion:meta.devDependencies.electron,
      appVersion:meta.version, appBundleId:'com.zeroclave.redactor',
      icon:path.join(__dirname,'assets',mac?'ZeroClave.icns':'ZeroClave.ico'),
      download:{checksums:require('electron/checksums.json')},
      appCategoryType:'public.app-category.productivity',
      extendInfo:{CFBundleDevelopmentRegion:'zh_CN',NSHighResolutionCapable:true},
      win32metadata:{CompanyName:'ZeroClave',FileDescription:'ZeroClave 文本脱敏与还原',ProductName:'ZeroClave'}
    });
    const dir = mac ? path.join(folder,'ZeroClave.app') : folder;
    const base = mac ? 'ZeroClave.app' : 'ZeroClave-win32-x64';
    const archive = mac ? 'ZeroClave-macOS-arm64.zip' : 'ZeroClave-Windows-x64.zip';
    if (mac) {
      command('/usr/bin/codesign',['--force','--deep','--sign','-','--timestamp=none',dir]);
      command('/usr/bin/codesign',['--verify','--strict','--deep',dir]);
    } else {
      fs.writeFileSync(path.join(dir,'README.txt'),'\ufeff'+[
        'ZeroClave · Windows x64 免安装版','',
        '请先将 ZIP 完整解压到同一文件夹，再双击 ZeroClave.exe。',
        '请保留 resources、locales、DLL 等随附文件。无需另行安装 Node.js 或启动服务。','',
        '在“提示词”中输入问题并脱敏。导入文档后再点击“开始脱敏”。可以分别复制，也可以合并复制。',
        '同一任务中已识别的相同原文共享占位符，历史占位符仍可还原。更换案件时请新建任务。','',
        '点击“开始脱敏”时，当前材料的完整原文将通过 HTTPS 发送到 zeroclave.com 的公开检测接口。',
        '请先使用虚构示例。文件解析、映射与回答还原均在本机完成。关闭应用会清除当前任务。'
      ].join('\r\n'));
    }
    const dst = path.join(release,base);
    const bundle = path.join(output,archive);
    if (mac) command('/usr/bin/ditto',['-c','-k','--keepParent','--norsrc',dir,bundle]);
    else command('/usr/bin/zip',['-q','-r',bundle,path.basename(dir)],path.dirname(dir));
    command('/usr/bin/unzip',['-tq',bundle]);
    // Rebuilds replace only these generated outputs, after packaging succeeds.
    const backup = path.join(output,'previous');
    if (fs.existsSync(dst)) fs.renameSync(dst,backup);
    try { fs.renameSync(dir,dst); }
    catch (err) { if(fs.existsSync(backup)) fs.renameSync(backup,dst); throw err; }
    fs.renameSync(bundle,path.join(release,archive));
    console.log('Packaged', dst, archive);
  } finally {fs.rmSync(output,{recursive:true,force:true});}
}
async function main() {
  fs.mkdirSync(stage,{recursive:true});
  fs.mkdirSync(release,{recursive:true});
  const tmp = prepare();
  if (process.argv.includes('--stage')) { console.log(tmp); return; }
  try {
    const args = process.argv.slice(2);
    const targets = args.length ? args : ['darwin','win32'];
    for (const target of targets) {
      if (!['darwin','win32'].includes(target)) throw Error('Unknown target');
      await packageTarget(tmp,target);
    }
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
}
main().catch(err=>{console.error(err);process.exitCode=1;});
