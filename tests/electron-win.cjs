'use strict';
// Read-only package checks. Neither the Windows executable nor any packaged JS is run.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createRequire} = require('node:module');
const {pathToFileURL} = require('node:url');

const meta = require('../electron/package.json');
const release = path.resolve(__dirname,'../release','v'+meta.version);
const win = path.join(release, 'ZeroClave-win32-x64');
const macAsar = path.join(release, 'ZeroClave.app/Contents/Resources/app.asar');
const electronRequire = createRequire(path.resolve(__dirname, '../electron/package.json'));

function requireFile(filename) {
  const stat = fs.statSync(filename);
  assert(stat.isFile() && stat.size > 0, '缺失或空文件 ' + filename);
  return stat.size;
}

function checkPE(name, isDll) {
  const file = path.join(win, name);
  const size = requireFile(file);
  const fd = fs.openSync(file, 'r');
  try {
    const dos = Buffer.alloc(64);
    assert.equal(fs.readSync(fd, dos, 0, dos.length, 0), dos.length, name + ' DOS 头不完整');
    assert.equal(dos.readUInt16LE(0), 0x5a4d, name + ' 缺少 MZ 签名');
    const offset = dos.readUInt32LE(0x3c);
    const pe = Buffer.alloc(26);
    assert(offset >= dos.length && offset + pe.length <= size, name + ' PE 头位置异常');
    assert.equal(fs.readSync(fd, pe, 0, pe.length, offset), pe.length);
    assert.equal(pe.readUInt32LE(0), 0x4550, name + ' 缺少 PE 签名');
    assert.equal(pe.readUInt16LE(4), 0x8664, name + ' 不是 AMD64');
    assert.equal(pe.readUInt16LE(24), 0x20b, name + ' 不是 PE32+');
    const characteristics = pe.readUInt16LE(22);
    assert((characteristics & 0x0002) !== 0, name + ' 未设置可执行标志');
    assert.equal(Boolean(characteristics & 0x2000), isDll, name + ' 的 EXE/DLL 类型不符');
  } finally {
    fs.closeSync(fd);
  }
}

function codeFiles(asar, archive) {
  requireFile(archive);
  const filenames = asar.listPackage(archive, {isPack:false})
    .map(file => file.replaceAll('\\','/').replace(/^\/+/, ''))
    .filter(file => !file.startsWith('node_modules/') &&
      (file === 'package.json' || /\.(?:[cm]?js|html|css)$/i.test(file)))
    .sort();
  for (const name of ['package.json','main.cjs','requests.cjs','preload.cjs','index.html',
    'detector.js','engine.js','client.js','ui.js','vendor.js','import.js']) {
    assert(filenames.includes(name), archive + ' 缺少 ' + name);
  }
  const files = new Map();
  for (const name of filenames) {
    const entry = asar.statFile(archive, name, false);
    assert(!entry.unpacked && entry.size > 0, name + ' 必须在归档内且非空');
    const content = asar.extractFile(archive, name, false);
    assert.equal(content.length, entry.size, name + ' 数据不完整');
    files.set(name,content);
  }
  const manifest = JSON.parse(files.get('package.json').toString('utf8'));
  assert.equal(manifest.main?.replace(/^\.\//,''), 'main.cjs', '程序入口不符');
  assert.equal(manifest.version,meta.version,'应用与源码版本不一致');
  assert.match(files.get('index.html').toString('utf8'), /<title>[^<]*ZeroClave/i);
  return files;
}

// Manifest from electron-v45.8.2-win32-x64.zip. The packager renames
// electron.exe and replaces resources/default_app.asar with our app.asar.
const version = '45.8.2';
const libraries = ['d3dcompiler_47.dll','dxcompiler.dll','electron_wer.dll',
  'ffmpeg.dll','vk_swiftshader.dll','vulkan-1.dll'];
const locales = ('af am ar bg bn ca cs da de el en-GB en-US es-419 es et fa fi fil fr gu ' +
  'he hi hr hu id it ja kn ko lt lv ml mr ms nb nl pl pt-BR pt-PT ro ru sk sl sr sv sw ' +
  'ta te th tr uk ur vi zh-CN zh-TW').split(' ').map(name => name + '.pak');

async function check() {
  assert.equal(fs.readFileSync(path.join(win, 'version'), 'utf8').trim(), version);
  checkPE('ZeroClave.exe', false);
  const dlls = fs.readdirSync(win).filter(file => /\.dll$/i.test(file));
  assert.deepEqual(dlls.sort(), [...libraries].sort(), 'DLL 清单与官方版本不一致');
  for (const dll of dlls) checkPE(dll, true);

  const folder = path.join(win, 'locales');
  const packs = fs.readdirSync(folder).filter(file => /\.pak$/i.test(file));
  assert.deepEqual(packs.sort(), [...locales].sort(), '语言包清单与官方版本不一致');
  for (const pack of packs) requireFile(path.join(folder, pack));
  for (const file of ['icudtl.dat','resources.pak','chrome_100_percent.pak','chrome_200_percent.pak',
    'snapshot_blob.bin','v8_context_snapshot.bin','vk_swiftshader_icd.json','LICENSE','LICENSES.chromium.html']) {
    requireFile(path.join(win, file));
  }
  const driver = JSON.parse(fs.readFileSync(path.join(win,'vk_swiftshader_icd.json'), 'utf8'));
  assert.equal(path.win32.normalize(driver.ICD.library_path), 'vk_swiftshader.dll');
  console.log('PASS · Electron ' + version + '，Windows x64 PE，' + dlls.length + ' 个 DLL，' +
    packs.length + ' 个语言包，V8 快照及 Chromium 运行资源');
  const asar = await import(pathToFileURL(electronRequire.resolve('@electron/asar')).href);
  const windows = codeFiles(asar, path.join(win, 'resources', 'app.asar'));
  console.log('PASS · ASAR 程序入口、预加载脚本、检测逻辑及页面文件');
  if (fs.existsSync(macAsar)) {
    const mac = codeFiles(asar, macAsar);
    assert.deepEqual([...windows.keys()], [...mac.keys()], 'Windows 与 macOS 应用代码文件列表不同');
    for (const [name, content] of windows) {
      assert(content.equals(mac.get(name)), 'Windows 与 macOS 文件内容不同 ' + name);
    }
    console.log('PASS · Windows 与 macOS 的 ' + windows.size + ' 个应用文件逐字节一致');
  } else {
    console.log('SKIP · 未找到 macOS app.asar，未进行跨平台比对');
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
