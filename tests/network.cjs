'use strict';
const assert = require('node:assert/strict');
const {launch} = require('./browser.cjs');
const {createRedactor} = require('../server/redact.cjs');
const JSZip = require('jszip');

async function withPage(settings, check) {
  const session = await launch(settings);
  try {
    const page = await session.browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(6500);
    await page.goto(session.entry);
    await check(page, session);
    assert.deepEqual(errors,[]);
  } finally { await session.close(); }
}
async function main() {
  const text = '委托人：张三，项目：云帆。';
  const run = createRedactor();
  const calls = [];
  let release;
  const hold = new Promise(resolve => {release = resolve;});
  const redact = async data => {
    calls.push(data);
    if (data.text === '异常') throw Object.assign(new Error('服务内部消息'), {statusCode:502});
    if (data.text === '无效') return {masked_text:'其他材料',mapping:[]};
    if (data.text === '等待') await hold;
    return run(data);
  };
  await withPage({redact}, async (page, session) => {
    const zip = new JSZip();
    zip.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>' + text + '</w:t></w:r></w:p></w:body></w:document>');
    const input = page.locator('#source');
    const copy = page.locator('#copyMasked');
    await page.locator('#file').setInputFiles({
      name:'不要发送这个文件名.docx', mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer:await zip.generateAsync({type:'nodebuffer'})
    });
    await page.waitForFunction(() => document.getElementById('source').value.length > 0);
    assert.equal(await input.inputValue(), text);
    await page.click('#addTerm');
    await page.fill('#term','云帆\n不在文中的词');
    await page.click('#saveTerm');
    assert.equal(calls.length,0);
    await page.click('#mask');
    await page.locator('#masked').waitFor({state:'visible'});
    assert.equal(calls.length,1);
    assert.deepEqual(Object.keys(calls[0]).sort(),['rules','terms','text']);
    assert.equal(calls[0].text,text);
    assert.deepEqual(calls[0].terms,['云帆']);
    assert(await copy.isEnabled());
    const prior = await page.textContent('#masked');
    const name = await page.locator('#masked mark').first().textContent();
    await page.click('#toRestore');
    await page.fill('#reply',prior);
    await page.click('#restore');
    assert.equal(await page.textContent('#restored'),text);
    await page.click('#toMask');
    const prompt = '联系人：张三，电话：13900000000。';
    await input.fill(prompt);
    await page.click('#mask');
    assert(await page.isHidden('#warning'));
    await page.locator('#masked').waitFor({state:'visible'});
    assert.equal(calls.length,2);
    assert.deepEqual(calls[1],{text:prompt,rules:calls[0].rules,terms:[]});
    const next = await page.textContent('#masked');
    const tokens = await page.locator('#masked mark').allTextContents();
    assert.equal(tokens.length,2);
    assert.equal(tokens[0],name);
    assert(!prior.includes(tokens[1]));
    for (const [value, hint] of [['异常',/不完整/],['无效',/不一致/]]) {
      await input.fill(value);
      await page.click('#mask');
      assert(await page.isHidden('#warning'));
      await page.locator('#alert').waitFor({state:'visible'});
      assert.match(await page.textContent('#alertText'), hint);
      assert.equal(await page.textContent('#masked'),'');
      assert(await copy.isDisabled());
    }
    await input.fill('等待');
    const pending = page.waitForRequest(request => request.url() === session.endpoint && request.method()==='POST');
    await page.click('#mask');
    await pending;
    await page.click('#cancelMask');
    release();
    await page.click('#toRestore');
    assert.equal(await page.inputValue('#reply'),prior);
    assert.equal(await page.textContent('#restored'),text);
    await page.fill('#reply', prior+'\n'+next);
    await page.click('#restore');
    assert.equal(await page.textContent('#restored'),text+'\n'+prompt);
    await page.click('#newTask');
    assert(await page.isVisible('#warning'));
    await page.click('#confirmClear');
    assert.equal(await page.inputValue('#reply'),'');
    assert.equal(await page.textContent('#restored'),'');
    assert(await page.isDisabled('#showMap'));
    await page.context().setOffline(true);
    await input.fill(text);
    await page.click('#mask');
    await page.locator('#alert').waitFor({state:'visible'});
    assert.match(await page.textContent('#alertText'),/无法连接脱敏服务/);
    assert(await copy.isDisabled());
    assert.equal(await page.textContent('#masked'),'');
  });
  await withPage({allowIPs:'192.0.2.3'}, async page => {
    await page.fill('#source',text);
    await page.click('#mask');
    await page.locator('#alert').waitFor({state:'visible'});
    assert.match(await page.textContent('#alertText'), /IP.*白名单/);
    assert(await page.locator('#copyMasked').isDisabled());
    assert(await page.locator('#showMap').isDisabled());
  });
  console.log('PASS · 文件本机解析、仅发送本轮文字与选项、异常和取消保留多轮映射、断网与 403 阻断');
}
main().catch(error => { console.error(error); process.exitCode=1; });
