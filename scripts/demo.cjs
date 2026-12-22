'use strict';
const {spawn} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {once} = require('node:events');
const {localService} = require('./loopback.cjs');

async function run() {
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (!fs.existsSync(chrome)) throw new Error('本机联调需要 Google Chrome。');
  const local = await localService();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(),'zc-demo-'));
  try {
    const check = process.argv.includes('--check');
    if (!check) console.log('本机 HTTPS 服务已启动。请在新开的联调窗口使用示例，关闭窗口后服务将停止。');
    const args = [
      '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check',
      '--disable-background-networking', '--disable-background-mode', '--disable-sync',
      '--disable-extensions', '--disable-component-update', '--disable-default-apps',
      '--disable-breakpad', '--disable-search-engine-choice-screen', '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      ...local.chromeArgs
    ];
    if (check) {
      const {chromium} = require('playwright');
      const context = await chromium.launchPersistentContext(profile, {
        executablePath:chrome, headless:true, args:args.slice(1)
      });
      try {
        const page = context.pages()[0] || await context.newPage();
        await page.goto(local.entry);
        await page.click('#sample');
        await page.click('#mask');
        await page.waitForSelector('#masked:not([hidden])', {timeout:7500});
        await page.click('#toRestore');
        await page.fill('#reply',await page.textContent('#masked'));
        await page.click('#restore');
        if (await page.textContent('#restored') !== await page.inputValue('#source')) throw new Error('还原内容不一致');
        console.log('PASS · 启动本机联调、HTTPS 脱敏、回答往返一致');
      } finally { await context.close(); }
      return;
    }
    const child = spawn(chrome, [...args, '--app=' + local.entry], {stdio:'ignore'});
    process.once('SIGINT', () => child.kill('SIGTERM'));
    process.once('SIGTERM', () => child.kill('SIGTERM'));
    const [code] = await once(child,'exit');
    if (code) throw new Error('Chrome 联调窗口已异常退出。');
  } finally {
    local.close();
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:3,retryDelay:150});
  }
}
run().catch(error=>{
  console.error(error.code === 'EADDRINUSE' ? '临时联调端口不可用，请重试。' : error.message);
  process.exitCode=1;
});
