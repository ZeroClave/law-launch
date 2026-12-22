'use strict';

// Run from local-redactor with node tests/flow.cjs after building ZeroClave.html.
const assert = require('node:assert/strict');
const {launchPage} = require('./browser.cjs');

async function exercise(session, width) {
  const {entry, endpoint} = session;
  const context = await session.newContext({
    viewport: { width, height: 844 },
  });
  try {
    const requests = [];
    const errors = [];
    context.on('request', request => {
      if (/^https?:/i.test(request.url()) && request.method() !== 'OPTIONS') requests.push(request.url());
    });
    const page = await context.newPage();
    // Capture exactly what the page exports, without touching the system clipboard.
    await page.addInitScript(() => {
      window.testCopies = [];
      Object.defineProperty(navigator, 'clipboard', {
        value: { async writeText(text) { window.testCopies.push(text); } },
      });
    });
    page.setDefaultTimeout(6000);
    page.on('pageerror', error => errors.push(error.message));
    const el = id => page.locator('#' + id);
    const click = id => el(id).click();
    const checkCopy = async (id, expected) => {
      await click(id);
      const copies = await page.evaluate(() => window.testCopies.splice(0));
      assert.deepEqual(copies, [expected], `${id} 应且仅应复制一次正文`);
    };
    const fits = async step => {
      const overflow = await page.evaluate(() =>
        document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      assert.ok(overflow <= 1, `${step} 在 ${width}px 屏幕上横向溢出 ${overflow}px`);
    };
    const restore = async (answer, expected) => {
      await el('reply').fill(answer);
      await click('restore');
      await el('restored').waitFor({ state: 'visible' });
      assert.equal(await el('restored').textContent(), expected, '仅精确替换本次占位符，保留其他字符');
    };

    await page.goto(entry);
    await el('source').waitFor({ state: 'visible' });
    await fits('初始页面');
    const original = '委托人：张三，联系电话：13800138000。张三的邮箱是 zhang@example.com。\n项目：青藤计划。';
    await el('source').fill(original);
    await click('addTerm');
    await el('term').fill('青藤计划');
    await fits('添加自定义词');
    await click('saveTerm');
    await click('mask');
    await el('masked').waitFor({ state: 'visible' });
    const masked = await el('masked').textContent();
    for (const value of ['张三', '13800138000', 'zhang@example.com', '青藤计划']) {
      assert.ok(!masked.includes(value), `脱敏遗漏 ${value}`);
    }
    const match = masked.match(/^委托人：(.+?)，联系电话：(.+?)。(.+?)的邮箱是 (.+?)。\n项目：(.+?)。$/u);
    assert.ok(match, `脱敏后应保留正文与换行，得到 ${masked}`);
    const [, name, phone, sameName, email, term] = match;
    assert.equal(name, sameName, '重复姓名使用相同占位符');
    assert.equal(new Set([name, phone, email, term]).size, 4, '不同内容使用不同占位符');
    await fits('脱敏结果');
    await checkCopy('copyMasked', masked);
    await click('toRestore');
    const edited = name.slice(0, -1) + 'X' + name.slice(-1);
    const prefix = '  答复\t<核对> & 记录\n\n';
    const suffix = `\n  待核对 ${edited}  \n`;
    await restore(prefix + masked + suffix, prefix + original + suffix);
    await checkCopy('copyRestored', prefix + original + suffix);
    await fits('还原结果');

    await click('toMask');
    assert.equal(await el('source').inputValue(), original, '切换视图应保留原文');
    await click('newTask');
    await click('confirmClear');
    await el('source').waitFor({ state: 'visible' });
    assert.equal(await el('source').inputValue(), '', '新任务清空原文');
    assert.equal(await el('reply').inputValue(), '', '新任务清空回答');
    assert.ok(!(await el('masked').textContent()).includes(name), '新任务清空脱敏结果');
    assert.ok(!(await el('restored').textContent()).includes('张三'), '新任务清空还原结果');

    await el('source').fill('委托人：李四。');
    await click('mask');
    await el('masked').waitFor({ state: 'visible' });
    const current = (await el('masked').textContent()).match(/^委托人：(.+?)。$/u)?.[1];
    assert.ok(current && !current.includes('李四'), '新姓名应被替换');
    assert.notEqual(current, name, '新旧任务同类型首个占位符不能冲突');
    await click('toRestore');
    await restore(`旧 ${name}\n新 ${current}`, `旧 ${name}\n新 李四`);
    await fits('跨任务还原');
    assert.deepEqual(errors, [], '页面运行错误');
    assert.deepEqual(requests, endpoint ? [endpoint, endpoint] : [], '脱敏请求数量不符合运行方式');
    console.log(`PASS ${width}px · ${endpoint ? 'HTTPS' : '离线'}脱敏、精确还原、任务隔离与布局`);
  } finally {
    await context.close();
  }
}

async function main() {
  const session = await launchPage({https:process.argv.includes('--https')});
  try {
    for (const width of [1280, 375]) await exercise(session, width);
  } finally {
    await session.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
