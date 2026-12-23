'use strict';
const fs = require('node:fs');
const path = require('node:path');
const src = file => path.resolve(__dirname, '../src/', file);
const read = file => fs.readFileSync(src(file), 'utf8');
const png = file => 'data:image/png;base64,' + fs.readFileSync(src(file)).toString('base64');
function script(file) {
  const js = read(file);
  if (/<\/script/i.test(js)) throw Error('Unexpected script end in ' + file);
  return js;
}
function backend(origin, desktop = false) {
  if (origin === undefined) {
    const endpoint = 'https://zeroclave.com/v1/pii/detect';
    return {
      mode:'ZeroClave 直连', connect:desktop ? "'none'" : endpoint,
      endpointMeta:'<meta name="redaction-endpoint" content="' + endpoint + '">',
      transfer:'点击「开始脱敏」会将当前页完整原文通过 HTTPS 发送至 <b>zeroclave.com/v1/pii/detect</b>。文件解析、替换和还原在本机完成。',
      help:'点击「开始脱敏」后，当前材料的完整原文会发送给 ZeroClave 公开检测接口。收到敏感信息的位置和类型后，在本机按所选类型和自定义词生成映射。当前模式不经过律所专用 IP 白名单服务。检测失败或不完整时停止处理。',
      ruleTitle:'替换类型',
      ruleHint:'只替换勾选的 ZeroClave 检测类型。取消勾选不改变送检的完整原文。自定义词仅在本机匹配。',
      worker:'', client:[desktop ? '../electron/transport.js' : 'detector.js','spans.js','direct.js'].map(script).join('\n')
    };
  }
  if (origin === 'offline') {
    return {
      mode:'本机离线', connect:"'none'", endpointMeta:'',
      transfer:'文件解析、脱敏和还原都在当前浏览器完成，原文和映射不会上传。',
      help:'点击「开始脱敏」，浏览器会在本机按选中的规则替换敏感内容并生成映射。',
      ruleHint:'所选规则将在下次脱敏时生效。人名、地名和机构简称请人工复核。',
      worker:'<script id="local-rules" type="text/plain">' + script('spans.js') + '\n' + script('mask.js') + '\n' + script('worker.js') + '</script>',
      client:script('offline.js')
    };
  }
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.href !== url.origin + '/' || url.username || url.password ||
      !/^https:\/\/[a-z0-9.:\[\]-]+$/i.test(url.origin)) throw Error('请指定仅含 HTTPS 主机和端口的 ZC_API_ORIGIN。');
  const endpoint = url.origin + '/v1/pii/redact';
  return {
    mode:'服务端脱敏', connect:endpoint,
    endpointMeta:'<meta name="redaction-endpoint" content="' + endpoint + '">',
    transfer:'文件在本机解析。点击「开始脱敏」后，当前材料的原文和脱敏设置将通过 HTTPS 发送至 <b>' + url.host + '</b>。',
    help:'点击「开始脱敏」后，本页会将预览中的文字、已选规则及在原文中出现的自定义词通过 HTTPS 发给 ' + url.host + '。服务端校验出口 IP 后执行脱敏并返回正文和映射。',
    ruleHint:'服务端将在下次脱敏时使用所选规则。如已接入额外检测服务，其他类型的命中也会被替换。',
    worker:'', client:script('client.js')
  };
}
function build(origin, {desktop = false} = {}) {
  const chunks = {
    mark: png('zeroclave-mark.png'), word: png('zeroclave-wordmark.png'),
    ruleTitle:'识别规则', art: read('empty.svg'), css: read('style.css') + (desktop ? read('../electron/desktop.css') : ''), ...backend(origin, desktop)
  };
  for (const name of ['engine','ui','import','vendor']) chunks[name] = script(name + '.js');
  return read('index.html')
    .replace(/@icon\((\w+)\)/g, (_, icon) => '<svg class="icon" aria-hidden="true"><use href="#i-' + icon + '"/></svg>')
    .replace(/@@(\w+)@@/g, (_, key) => {
      if (!Object.hasOwn(chunks,key)) throw Error('Missing part: ' + key);
      return chunks[key];
    });
}
if (require.main === module) {
  const origin = process.env.ZC_API_ORIGIN;
  const outputs = origin === undefined
    ? [['ZeroClave.html',undefined], ['offline/ZeroClave.html','offline']]
    : [['dist/ZeroClave.html', origin]];
  if (origin === 'offline') throw Error('请使用 HTTPS 服务地址。');
  for (const [output,mode] of outputs) {
    const page = build(mode);
    const dest = path.resolve(__dirname, '..', output);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest, page);
    console.log('Built ' + output + ' · ' + (Buffer.byteLength(page)/1024/1024).toFixed(2) + ' MiB · ' + (mode ?? 'ZeroClave direct'));
  }
}
module.exports = {build};
