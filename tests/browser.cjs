'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

// Explicit network tests get a separate HTML and a disposable loopback server.
async function launch(config) {
  const {localService} = require('../scripts/loopback.cjs');
  const service = await localService(config);
  try {
    const browser = await chromium.launch({channel:'chrome',headless:true,args:service.chromeArgs});
    return {browser, ...service, async close() {
      try { await browser.close(); } finally { service.close(); }
    }};
  } catch (error) {
    service.close();
    throw error;
  }
}

// The default path must work like double-clicking the shipped file with no server.
async function launchPage({https = false} = {}) {
  const session = https ? await launch() : {
    browser: await chromium.launch({channel:'chrome',headless:true}),
    entry: pathToFileURL(path.resolve(__dirname, '../offline/ZeroClave.html')).href,
    async close() { await this.browser.close(); }
  };
  const unexpected = [];
  return {
    endpoint:session.endpoint,
    entry:session.entry,
    async newContext(options = {}) {
      const context = await session.browser.newContext({...options, offline:!https, serviceWorkers:'block'});
      context.on('request', request => {
        if (/^https?:/i.test(request.url()) && request.url() !== session.endpoint) unexpected.push(request.url());
      });
      await context.route(/^https?:/i, route =>
        route.request().url() === session.endpoint ? route.continue() : route.abort());
      return context;
    },
    async close() {
      await session.close();
      assert.deepEqual(unexpected, [], https ? '检测到非测试接口请求' : '离线页面不应发出 HTTP(S) 请求');
    }
  };
}
module.exports = {launch, launchPage};
