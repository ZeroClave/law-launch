'use strict';
// Test-only service. Both the certificate and the HTML belong to this run.
const { once } = require('node:events');
const { X509Certificate, createHash } = require('node:crypto');
const { createServer } = require('../server/https.cjs');
const { createRedactor } = require('../server/redact.cjs');
const { makeCertificate } = require('../tests/certificate.cjs');
const { build } = require('./build.cjs');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');

async function localService({allowIPs = '127.0.0.1', redact = createRedactor()} = {}) {
  const tls = makeCertificate();
  const publicKey = new X509Certificate(tls.cert).publicKey.export({type:'spki', format:'der'});
  const pin = createHash('sha256').update(publicKey).digest('base64');
  const server = createServer({...tls, allowIPs, redact});
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'zc-https-'));
  function close() {
    if (server.listening) server.close();
    server.closeAllConnections();
    fs.rmSync(folder, {recursive:true, force:true});
  }
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'https://127.0.0.1:' + server.address().port;
    const html = path.join(folder, 'ZeroClave.html');
    fs.writeFileSync(html, build(origin), {mode:0o600});
    return {
      entry:pathToFileURL(html).href,
      endpoint:origin + '/v1/pii/redact',
      server,
      // This applies only to the disposable Chrome profile and this run's local certificate.
      chromeArgs:['--ignore-certificate-errors-spki-list=' + pin],
      close
    };
  } catch (error) {
    close();
    throw error;
  }
}

module.exports = {localService};
