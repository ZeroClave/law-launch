'use strict';
const { spawnSync } = require('node:child_process');

// Test-only. Keep both PEM blocks in memory and leave the system trust store alone.
function makeCertificate() {
  const result = spawnSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-days', '1', '-nodes',
    '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1',
    '-keyout', '-', '-out', '-'
  ], { encoding: 'ascii', stdio: ['ignore', 'pipe', 'pipe'] });
  const key = result.stdout?.match(/-----BEGIN (?:RSA )?PRIVATE KEY-----[\s\S]+?-----END (?:RSA )?PRIVATE KEY-----/);
  const cert = result.stdout?.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/);
  if (result.status !== 0 || !key || !cert) {
    throw new Error('Unable to generate a temporary test certificate with OpenSSL. Use OpenSSL 1.1.1 or later.');
  }
  return {key: Buffer.from(key[0]), cert: Buffer.from(cert[0])};
}
module.exports = { makeCertificate };
