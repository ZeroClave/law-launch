'use strict';
const fs = require('node:fs');
const {createServer} = require('./https.cjs');
const {createRedactor} = require('./redact.cjs');
const {createDetector} = require('./detector.cjs');

function start(config) {
  const {
    ZC_TLS_CERT, ZC_TLS_KEY, ZC_ALLOW_IPS, ZC_DETECT_URL,
    ZC_BIND = '127.0.0.1', ZC_PORT = '9443'
  } = config;
  if (!ZC_TLS_CERT || !ZC_TLS_KEY || !ZC_ALLOW_IPS?.trim()) {
    throw Error('请提供 TLS 证书、私钥路径和 IP 白名单。');
  }
  if (!ZC_BIND.trim() || !/^\d{1,5}$/.test(ZC_PORT) || +ZC_PORT < 1 || +ZC_PORT > 65535) {
    throw Error('监听地址或端口无效。');
  }
  const detector = ZC_DETECT_URL ? createDetector(ZC_DETECT_URL) : null;
  const server = createServer({
    cert: fs.readFileSync(ZC_TLS_CERT), key: fs.readFileSync(ZC_TLS_KEY),
    allowIPs: ZC_ALLOW_IPS, redact: createRedactor(detector)
  });
  server.on('error', err => {
    console.error('HTTPS 服务启动失败，请检查证书、绑定地址和端口。', err.code || '');
    process.exitCode = 1;
  });
  server.listen(Number(ZC_PORT), ZC_BIND, () => {
    console.log('ZeroClave HTTPS · /v1/pii/redact · ' + (detector ? '服务端规则及检测接口' : '服务端规则'));
  });
  return server;
}
if (require.main === module) {
  try { start(process.env); }
  catch {
    console.error('无法启动，请检查 ZC_TLS_CERT、ZC_TLS_KEY、ZC_ALLOW_IPS、监听配置和检测接口地址。');
    process.exitCode = 1;
  }
}
module.exports = {start};
