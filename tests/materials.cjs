'use strict';
// Run against the standalone build, or pass --https for the loopback test service.
const assert = require('node:assert/strict');
const JSZip = require('jszip');
const {launchPage} = require('./browser.cjs');

const prompt = '请核对以下信息。\n委托人：张三，联系电话：13800138000。';
const documentText = '委托人：张三。\n代理人：李四。';
const revision = '委托人：张三。\n代理人：王五。';

async function syntheticDocx() {
  const zip = new JSZip();
  const body = documentText.split('\n').map(line =>
    '<w:p><w:r><w:t>' + line + '</w:t></w:r></w:p>').join('');
  zip.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:body>' + body + '</w:body></w:document>');
  return {
    name: '合成材料.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: await zip.generateAsync({type:'nodebuffer', compression:'DEFLATE'})
  };
}

async function exercise(session) {
  const context = await session.newContext({viewport:{width:1280, height:844}});
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(7000);
    await page.addInitScript(() => {
      window.testCopies = [];
      Object.defineProperty(navigator, 'clipboard', {
        value: {async writeText(text) { window.testCopies.push(text); }}
      });
      document.execCommand = () => false;
    });
    const el = id => page.locator('#' + id);
    const click = id => el(id).click();
    async function checkTab(tab, text, masked) {
      await click(tab);
      assert.equal(await el('source').inputValue(), text, tab + ' 原文应独立保存');
      assert.equal(await el('masked').textContent(), masked, tab + ' 结果应独立保存');
    }
    async function mask(text, originals) {
      assert.equal(await el('source').inputValue(), text);
      await click('mask');
      assert.equal(await page.locator('dialog[open]').count(), 0, '同一任务内脱敏无需覆盖确认');
      await el('masked').waitFor({state:'visible'});
      const masked = await el('masked').textContent();
      const tokens = masked.match(/【[^【】\n]+】/gu) || [];
      assert.equal(tokens.length, originals.length, '每个预期命中项都应生成占位符');
      let expected = text;
      for (const [i, value] of originals.entries()) {
        assert.ok(!masked.includes(value), '不应保留原始敏感值');
        expected = expected.replace(value, tokens[i]);
      }
      assert.equal(masked, expected, '其余正文与换行应保留');
      return {masked, tokens};
    }
    async function checkCopy(first, second) {
      await click('copyAll');
      assert.deepEqual(await page.evaluate(() => window.testCopies.splice(0)),
        [first + '\n\n' + second], '合并复制只包含提示词和文档的最新脱敏正文');
    }
    async function restore(text, expected) {
      await el('reply').fill(text);
      await click('restore');
      await el('restored').waitFor({state:'visible'});
      assert.equal(await el('restored').textContent(), expected, '仅还原当前任务中已知的完整标记');
    }

    await page.goto(session.entry);
    // Without selecting a tab first, type and mask the prompt, then import a document.
    await el('source').fill(prompt);
    const first = await mask(prompt, ['张三', '13800138000']);
    const [name, phone] = first.tokens;
    await el('file').setInputFiles(await syntheticDocx());
    await page.waitForFunction(expected => document.getElementById('source').value === expected, documentText);
    assert.equal(await el('masked').textContent(), '', '导入时自动切至文档，不能显示提示词结果');
    const second = await mask(documentText, ['张三', '李四']);
    const [sameName, oldAgent] = second.tokens;
    assert.equal(sameName, name, '两份材料中的同一姓名应共用占位符');
    assert.equal(new Set([name, phone, oldAgent]).size, 3);
    await checkTab('promptTab', prompt, first.masked);
    await checkTab('documentTab', documentText, second.masked);
    await checkCopy(first.masked, second.masked);

    const reply = '请 ' + oldAgent + ' 联系 ' + name + '。\n电话：' + phone;
    await click('toRestore');
    await restore(reply, '请 李四 联系 张三。\n电话：13800138000');
    await click('toMask');
    await click('documentTab');
    await el('source').fill(revision);
    assert(await el('copyAll').isDisabled(), '不能把改动后未脱敏的原文合并复制');
    const updated = await mask(revision, ['张三', '王五']);
    const [stillName, newAgent] = updated.tokens;
    assert.equal(stillName, name);
    assert.notEqual(newAgent, oldAgent, '修改后的姓名不能复用原代理人的标记');
    await checkTab('promptTab', prompt, first.masked);
    await checkCopy(first.masked, updated.masked);
    await checkTab('documentTab', revision, updated.masked);
    await click('toRestore');
    assert.equal(await el('reply').inputValue(), reply, '修改文档后保留已输入的回答');
    await restore(reply + '\n现代理人：' + newAgent, '请 李四 联系 张三。\n电话：13800138000\n现代理人：王五');

    await click('toMask');
    await click('addDocument');
    assert.equal(await el('source').inputValue(),'');
    await el('source').fill('委托人：赵六。');
    const extra = await mask('委托人：赵六。', ['赵六']);
    await click('copyAll');
    assert.deepEqual(await page.evaluate(() => window.testCopies.splice(0)),
      [[first.masked,updated.masked,extra.masked].join('\n\n')]);
    await click('removeDocument');
    await click('confirmClear');
    await checkCopy(first.masked,updated.masked);
    await click('toRestore');
    await restore(extra.masked+' '+first.masked, '委托人：赵六。 '+prompt);
    await click('toMask');
    await click('newTask');
    await click('confirmClear');
    await el('source').waitFor({state:'visible'});
    await checkTab('documentTab', '', '');
    await checkTab('promptTab', '', '');
    assert.equal(await el('reply').inputValue(), '');
    assert.equal(await el('restored').textContent(), '');
    await el('source').fill('委托人：张三。');
    const fresh = await mask('委托人：张三。', ['张三']);
    assert.notEqual(fresh.tokens[0], name, '跨任务即使同名也应隔离映射');
    const previous = [name, phone, oldAgent, newAgent].join(' ');
    await click('toRestore');
    await restore(previous + '\n' + fresh.masked, previous + '\n委托人：张三。');
    assert.deepEqual(errors, []);
    console.log('PASS · 提示词和 DOCX 分开编辑、共用映射、合并复制、历史还原与跨任务隔离');
  } finally {
    await context.close();
  }
}

async function main() {
  const session = await launchPage({https:process.argv.includes('--https')});
  try { await exercise(session); } finally { await session.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
