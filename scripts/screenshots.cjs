'use strict';
// The release app's own sample is the only input to a single detection request.
// No user documents, clipboard reads, clipboard writes, or existing sessions.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {_electron} = require('playwright');
const executablePath = path.resolve(__dirname, '../release/ZeroClave.app/Contents/MacOS/ZeroClave');
const images = path.resolve(__dirname, '../docs/images');

async function capture(page, session, name, height) {
  await session.send('Emulation.setDeviceMetricsOverride', {
    width:1328, height, deviceScaleFactor:1.5, mobile:false
  });
  await page.mouse.move(4, 130);
  await page.evaluate(async () => {
    await document.fonts.ready;
    document.activeElement?.blur();
    window.scrollTo(0, 0);
    for (const el of document.querySelectorAll('.output,textarea')) el.scrollTop = 0;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await page.waitForTimeout(220);
  const overflow = await page.evaluate(() => [...document.querySelectorAll('.workspace textarea,.output')]
    .filter(e => e.clientHeight && e.scrollHeight > e.clientHeight + 1)
    .map(e => [e.id, e.scrollHeight - e.clientHeight]));
  console.log(name, 'content overflow', JSON.stringify(overflow));
  await page.screenshot({path:path.join(images,name + '.png'), caret:'hide', animations:'disabled',fullPage:true});
}

function reply(text) {
  const lines = text.split('\n');
  const field = key => lines.find(line => line.startsWith(key + '：'));
  const parties = ['委托人','被告','案号'].map(field);
  assert(parties.every(Boolean), 'The built-in example changed. Check its fields before capturing.');
  return [
    '起诉前证据清单（示例）',
    '',
    '一、核对当事人信息',
    ...parties,
    '',
    '二、整理借款凭证',
    '将借款协议与银行回单逐笔对应，标注转账日期、金额及收款账户。附上对方确认收款的聊天记录。',
    '',
    '三、梳理催收经过',
    '按时间顺序列出约定还款日、每次催款及对方回复，保留可核对日期的原始记录。'
  ].join('\n');
}

async function main() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(),'zc-readme-'));
  let app;
  try {
    app = await _electron.launch({executablePath, args:['--user-data-dir=' + profile],timeout:30000});
    const page = await app.firstWindow({timeout:25000});
    const cdp = await page.context().newCDPSession(page);
    await page.locator('#sample').click();
    const original = await page.inputValue('#source');
    assert(original.startsWith('民间借贷纠纷 · 案情摘要（示例）') && original.includes('ruoning@example.com'));
    await page.click('#mask');
    await page.waitForFunction(() => document.getElementById('maskView').getAttribute('aria-busy') === 'false',
      null,{timeout:45000});
    if (!await page.isVisible('#verification')) throw Error('No verified result: ' + await page.textContent('#alertText'));
    const masked = await page.textContent('#masked');
    assert.match(masked,/【[^】]+】/);
    console.log('Verified',await page.textContent('#verification'));
    fs.mkdirSync(images,{recursive:true});
    await capture(page, cdp, 'redaction', 1072);
    await page.click('#toRestore');
    await page.locator('#reply').fill(reply(masked));
    await page.click('#restore');
    await page.locator('#restored').waitFor({state:'visible'});
    assert.equal(await page.textContent('#restored'),reply(original));
    await capture(page, cdp, 'restore', 910);
  } finally {
    try { await app?.close(); }
    finally { fs.rmSync(profile,{recursive:true,force:true,maxRetries:3}); }
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
