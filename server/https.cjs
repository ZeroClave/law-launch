'use strict';
const https = require('node:https');
const { BlockList, SocketAddress, isIP } = require('node:net');

const ROUTE = '/v1/pii/redact';
const MAX_BYTES = 512 * 1024;
const errors = new Map([
  [400, 'invalid_json'], [403, 'access_denied'], [404, 'not_found'],
  [405, 'method_not_allowed'], [413, 'payload_too_large'], [415, 'unsupported_media_type'],
  [422, 'invalid_request'], [429, 'rate_limited'], [500, 'internal_error'],
  [502, 'invalid_upstream_response'], [503, 'service_unavailable'], [504, 'timeout']
]);

// Keep the two address families separate. A dual-stack socket may report IPv4
// peers as ::ffff:x.y.z.w, including the equivalent hexadecimal spelling.
function parseAddress(ip) {
  if (typeof ip !== 'string' || ip.includes('%')) return;
  const version = isIP(ip);
  if (version === 4) return { family:'ipv4', address:ip, shift:0 };
  if (version !== 6) return;
  const { address } = new SocketAddress({address:ip, family:'ipv6'});
  if (address.startsWith('::ffff:')) return { family:'ipv4', address:address.slice(7), shift:96 };
  return { family:'ipv6', address, shift:0 };
}

function makeAllowlist(allowIPs = '') {
  const networks = {ipv4:new BlockList(), ipv6:new BlockList()};
  const invalid = () => { throw new Error('Expected a comma-separated list of IP addresses or non-global CIDRs.'); };
  if (typeof allowIPs !== 'string') invalid();
  if (!allowIPs.trim()) return () => false;
  for (const value of allowIPs.split(',')) {
    const [ip, prefix, ...extra] = value.trim().split('/');
    const entry = parseAddress(ip);
    if (!entry || extra.length) invalid();
    const { family, address, shift } = entry;
    if (prefix === undefined) {
      networks[family].addAddress(address, family);
    } else {
      const bits = Number(prefix) - shift;
      if (!/^[1-9]\d{0,2}$/.test(prefix) || bits < 1 || bits > (family === 'ipv4' ? 32 : 128)) invalid();
      networks[family].addSubnet(address, bits, family);
    }
  }
  return ip => {
    const peer = parseAddress(ip);
    return !!peer && networks[peer.family].check(peer.address, peer.family);
  };
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    size += chunk.length;
    if (size > MAX_BYTES) throw Object.assign(new Error(), {statusCode:413});
    chunks.push(chunk);
  }
  try {
    const raw = new TextDecoder('utf-8', {fatal:true}).decode(Buffer.concat(chunks, size));
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error(), {statusCode:400});
  }
}

function createServer({ key, cert, allowIPs, redact }) {
  const allowed = makeAllowlist(allowIPs);
  if (!key || !cert || typeof redact !== 'function') throw new Error('HTTPS key, certificate and redact callback required.');
  return https.createServer({
    key, cert, minVersion:'TLSv1.2', headersTimeout:10000, requestTimeout:30000
  }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Vary', 'Origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    function reject(status) {
      req.resume();
      if (res.destroyed || res.writableEnded) return;
      res.statusCode = errors.has(status) ? status : 500;
      res.end(JSON.stringify({error:{code:errors.get(res.statusCode)}}));
    }
    try {
      // file:// is an opaque origin. This CORS allowance is not authentication.
      if (req.headers.origin === 'null') res.setHeader('Access-Control-Allow-Origin', 'null');
      else if (req.headers.origin !== undefined) return reject(403);
      if (req.url !== ROUTE) return reject(404);
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'POST');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.statusCode = 204;
        return res.end();
      }
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST, OPTIONS');
        return reject(405);
      }
      // Direct TLS ingress only. Forwarded addresses never determine authorization.
      if (!allowed(req.socket.remoteAddress)) return reject(403);
      if (!/^application\/json(?:\s*;\s*charset\s*=\s*(?:"utf-8"|utf-8))?$/i.test(req.headers['content-type']) ||
          (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity')) return reject(415);
      if (Number(req.headers['content-length']) > MAX_BYTES) return reject(413);
      const body = await readBody(req);
      if (res.destroyed) return;
      const result = await redact(body);
      if (!res.destroyed) res.end(JSON.stringify(result));
    } catch (e) {
      reject(e?.statusCode);
    }
  });
}
module.exports = { createServer };
