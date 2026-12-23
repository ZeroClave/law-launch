'use strict';
// Two live detections on fictional data in an isolated copy of the release app.
// The answer is a local example. No clipboard, chat service or user files are used.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const JSZip = require('jszip');
const {_electron} = require('playwright');
const {version} = require('../electron/package.json');

const bundle = path.resolve(process.argv[2] || path.join(__dirname,'../release','v' + version,'ZeroClave.app'));
const executablePath = bundle.endsWith('.app') ? path.join(bundle,'Contents/MacOS/ZeroClave') : bundle;
const images = path.resolve(__dirname, '../docs/images');

const prompt = [
  '民间借贷纠纷 · 邮件起草（虚构示例）',
  '',
  '委托人：林若宁',
  '邮箱：ruoning@example.org',
  '',
  '请根据附后的案情摘要，给委托人写一封简短的核对邮件。',
  '请写明收件邮箱，并在正文中提到借款人姓名。',
  '',
  '一、概括借款经过，指出还款情况中的疑点。',
  '二、列出需要补充的材料，说明每项材料的用途。',
  '',
  '请原样保留文中的所有占位符。'
].join('\n');

const documentText = [
  '民间借贷纠纷 · 案情摘要（虚构示例）',
  '',
  '出借人：林若宁',
  '借款人：陈嘉言',
  '',
  '一、借款经过',
  '双方签署借条，约定借款期限为六个月。出借人当天转账支付了全部借款，借款人随后在微信上确认收款。',
  '',
  '二、还款情况',
  '借款到期后，出借人两次催款。借款人称已归还部分本金，但双方尚未核对金额。',
  '',
  '目前仅有借条扫描件和转账截图。'
].join('\n');

async function exampleDocx() {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  const body = documentText.split('\n').map(line => '<w:p><w:r><w:t>' + line + '</w:t></w:r></w:p>').join('');
  zip.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:body>' + body + '</w:body></w:document>');
  return {
    name:'借贷案情摘要.docx',
    mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer:await zip.generateAsync({type:'nodebuffer', compression:'DEFLATE'})
  };
}

function reply(person, email, borrower, term) {
  return [
    '收件人：' + email,
    '主题：请核对借款及还款情况',
    '',
    person + '，您好！',
    '',
    '按借条约定，借款期限为' + term + '。',
    '借款人' + borrower + '称已归还部分本金。',
    '请您核对是否收到还款，以及每笔还款的日期和金额。',
    '',
    '为核实尚欠本金，请您补充以下材料。',
    '一、银行流水，用于逐笔核对放款和还款金额。',
    '二、完整的微信记录，用于核对收款确认和催款经过。',
    '',
    '感谢您的配合！'
  ].join('\n');
}

async function mask(page, original) {
  assert.equal(await page.inputValue('#source'),original);
  await page.click('#mask');
  await page.waitForFunction(() => document.getElementById('maskView').getAttribute('aria-busy') === 'false',
    null,{timeout:45000});
  if (!await page.isVisible('#verification')) throw Error('No verified result: ' + await page.textContent('#alertText'));
  const verification = await page.textContent('#verification');
  assert.match(verification,/已返回 [1-9]\d* 处检测结果.+请求 ID \S+/u);
  console.log(verification);
  return page.textContent('#masked');
}

function field(text, label) {
  const prefix = label + '：';
  const value = text.split('\n').find(line => line.startsWith(prefix))?.slice(prefix.length);
  assert.match(value,/^【[^【】]+】$/u, label + '应完整脱敏');
  return value;
}

async function capture(page, session, height) {
  await session.send('Emulation.setDeviceMetricsOverride', {
    width:1328, height, deviceScaleFactor:1.5, mobile:false
  });
  await page.mouse.move(4,130);
  await page.locator('#toast').waitFor({state:'hidden'});
  assert(await page.isHidden('#alert'));
  await page.evaluate(async () => {
    await document.fonts.ready;
    document.activeElement?.blur();
    window.scrollTo(0,0);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const clipped = await page.evaluate(() => [...document.querySelectorAll('.workspace textarea,.output,#materialName')]
    .filter(el => el.clientHeight && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1))
    .map(el => el.id));
  assert.deepEqual(clipped,[], 'Visible content must fit in the screenshot');
  return page.screenshot({caret:'hide',animations:'disabled',fullPage:true});
}

async function main() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(),'zc-readme-'));
  let app;
  try {
    app = await _electron.launch({executablePath,args:['--user-data-dir=' + profile],timeout:30000});
    const page = await app.firstWindow({timeout:25000});
    assert.equal(await app.evaluate(({app}) => app.getVersion()),version,'Build this version first or supply its .app path');
    const cdp = await page.context().newCDPSession(page);
    await page.fill('#source',prompt);
    const first = await mask(page,prompt);
    const person = field(first,'委托人'), email = field(first,'邮箱');
    const pictures = {prompt:await capture(page,cdp,995)};

    await page.locator('#file').setInputFiles(await exampleDocx());
    await page.waitForFunction(expected => document.getElementById('source').value === expected,documentText);
    const second = await mask(page,documentText);
    assert.equal(field(second,'出借人'),person);
    const borrower = field(second,'借款人');
    const term = second.match(/约定借款期限为(【[^【】]+】)。/u)?.[1];
    assert(term,'借款期限应完整脱敏');
    assert.equal(new Set([person,email,borrower,term]).size,4);
    assert(!second.includes(email) && !first.includes(borrower));
    assert.equal(await page.textContent('#materialSummary'),'已脱敏 2 / 2 份');
    assert(await page.isEnabled('#copyAll'));
    pictures.redaction = await capture(page,cdp,1050);

    await page.click('#toRestore');
    await page.fill('#reply',reply(person,email,borrower,term));
    await page.click('#restore');
    assert.equal(await page.textContent('#restored'),reply('林若宁','ruoning@example.org','陈嘉言','六个月'));
    assert.equal(await page.locator('#restored mark.value').count(),4);
    pictures.restore = await capture(page,cdp,960);

    fs.mkdirSync(images,{recursive:true});
    for (const [name,png] of Object.entries(pictures)) fs.writeFileSync(path.join(images,name + '.png'),png);
    console.log('Verified shared token, separate fields and exact restoration in ZeroClave ' + version);
  } finally {
    try { await app?.close(); }
    finally { fs.rmSync(profile,{recursive:true,force:true,maxRetries:3}); }
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
