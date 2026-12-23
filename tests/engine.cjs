'use strict';
const assert = require('node:assert/strict');
const { mask } = require('../server/engine.cjs');
const { restore, limits, rules } = require('../src/engine.js');

function roundTrip(source, enabled, terms) {
  const task = mask(source, enabled, terms);
  assert.equal(restore(task.text, task).text, source);
  return task;
}
function summary(text) {
  const task = roundTrip(text);
  return task.parts.map(p => typeof p === 'string' ? p : '【' + p.kind + '】').join('');
}
assert.equal(summary('张三（身份证号：11010519491231002X）与北京澄屿科技有限公司签订服务合同。'),
  '【姓名】（身份证号：【身份证】）与【机构】签订服务合同。');
assert.equal(summary('原告张三，住北京市朝阳区新华路1号。张三于2024年向该公司借款。'),
  '原告【姓名】，住【地址】。【姓名】于2024年向该公司借款。');
assert.equal(summary('被告：李 四；甲方(委托方)：欧阳明。项目：青藤计划，金额：200元。'),
  '被告：【姓名】；甲方(委托方)：【姓名】。项目：青藤计划，金额：200元。');
assert.equal(summary('邮箱：lin.a+law@example.org，电话：+86 138-0013-8000 或 010-12345678。'),
  '邮箱：【邮箱】，电话：【电话】 或 【电话】。');
assert.equal(summary('案号：（2024）粤0305民初12345号，银行账号：6222 0202 0202 0202。'),
  '案号：【案号】，银行账号：【银行卡】。');
const unicode = roundTrip('姓名：张\u200b三，手机：１３８００１３８０００。电话：13800\u200b138000。');
assert.equal(unicode.hits, 3);
const repeated = roundTrip('姓名：张三。张三收到了张三的材料。');
assert.equal(repeated.entries.length, 1);
assert.equal(repeated.entries[0].count, 3);
const token = repeated.entries[0].token;
const newer = roundTrip('姓名：李四。');
assert.notEqual(newer.entries[0].token, token);
const altered = token.replace('_01_', '_02_');
const mixed = '  <p>答复</p> \t\n' + token + '\n' + altered + ' ' + newer.entries[0].token + ' ';
const restored = restore(mixed, repeated);
assert.equal(restored.text, mixed.replace(token, '张三'));
assert.equal(restored.unknown, 2);
assert.equal(restored.hits, 1);
const hidden = roundTrip('项目：A.*+，编号：12345', new Set(), ['A.*+', '123', '345']);
assert.equal(hidden.hits, 2);
assert.equal(hidden.entries[1].value, '12345');
const phone = roundTrip('电话：13800138000', undefined, ['1380']);
assert.equal(phone.entries[0].value, '13800138000');
const noname = roundTrip('姓名：赵敏，电话：13800138000', new Set(rules.slice(1).map(r=>r[0])));
assert.ok(noname.text.includes('赵敏'));
assert.ok(!noname.text.includes('13800138000'));
assert.equal(roundTrip('这是一份普通材料。').hits, 0);
assert.throws(() => mask('   '), /原文/);
assert.throws(() => mask('字'.repeat(limits.source + 1)), /超过/);
assert.throws(() => restore('字'.repeat(limits.reply + 1), repeated), /超过/);
assert.throws(() => mask('甲'.repeat(limits.matches + 1), new Set(), ['甲']), /过多/);
assert.equal(roundTrip('字'.repeat(limits.source)).text.length, limits.source);
console.log('PASS · 规则、重叠与重复项、原样还原、隔离、字符上限');

// One task spans multiple materials and revisions. The server/worker outputs remain immutable.
const tasks = require('../src/engine.js');
const shared = tasks.createTask();
const originalPrompt = '委托人：张三，电话：13800138000。';
const originalDoc = '委托人：张三。被告：李四。';
const promptBatch = mask(originalPrompt);
const first = shared.accept(promptBatch);
const second = shared.accept(mask(originalDoc));
assert.equal(second.entries[0].token, first.entries[0].token);
assert.notEqual(second.entries[1].token, first.entries[0].token);
assert.match(second.entries[1].token, /姓名_02_/);
assert.equal(promptBatch.entries[0].count,1);
assert.equal(shared.entries.length,3);
assert.equal(shared.entries[0].count,2);
const other = shared.accept(mask('张三',new Set(),['张三']));
assert.equal(other.text, first.entries[0].token);
assert.equal(shared.accept(mask('普通文字')).hits,0);
const combined = first.text+'\n\n'+second.text;
assert.equal(restore(combined,shared).text,originalPrompt+'\n\n'+originalDoc);
assert.equal(restore(combined,tasks.createTask()).text,combined);
assert.equal(restore(combined,tasks.createTask()).unknown,4);
console.log('PASS · 任务内同值复用、不同材料混合还原、不改写原检测结果、新任务隔离');
