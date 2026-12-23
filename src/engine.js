/* The page shares protocol limits and labels with the API. Restoration stays in this tab. */
const Redactor = (() => {
  'use strict';
  const limits = {source: 50000, reply: 200000, bytes: 10 * 1024 * 1024, terms: 100, term: 120, matches: 5000};
  const rules = [
    ['姓名', '带有姓名、原告、委托人等称谓或符合常见上下文的中文姓名'],
    ['电话', '中国大陆手机号码、带区号的固定电话'],
    ['邮箱', '常用的电子邮箱地址'],
    ['身份证', '18 位居民身份证号码，含末尾 X'],
    ['银行卡', '16 至 19 位连续或分组数字，可能包含其他编号'],
    ['机构', '带公司、律师事务所等常见后缀的中文机构名'],
    ['地址', '带地址、住所地、住址等标签的地址'],
    ['案号', '带年份括号的常见法院案号']
  ];
  // A task lives only in this window. Never reassign a token already copied by the user.
  function createTask() {
    const byValue = new Map(), byToken = new Map(), counters = new Map();
    const task = {entries:[], hits:0, accept};
    function accept(batch) {
      if (!batch.hits) return batch;
      const incoming = new Map(), added = [], nextCounters = new Map(counters);
      for (const item of batch.entries) {
        const {kind, value} = item;
        let entry = byValue.get(value);
        if (!entry) {
          const index = (nextCounters.get(kind) ?? 0) + 1;
          nextCounters.set(kind,index);
          // Preserve the random suffix from this batch, but number entities across materials.
          const token = item.token.replace(/_\d+_/, '_' + String(index).padStart(2,'0') + '_');
          if (byToken.has(token)) throw new Error('占位符冲突，已保留原有映射，请重试。');
          entry = {token,value,kind,count:0};
          added.push(entry);
        }
        incoming.set(value,entry);
      }
      // Work with structured parts only. Never search and replace inside ordinary text.
      const parts = batch.parts.map(part => typeof part === 'string' ? part : incoming.get(part.value));
      const text = parts.map(part => typeof part === 'string' ? part : part.token).join('');
      for (const entry of added) {
        byToken.set(entry.token,entry);
        byValue.set(entry.value,entry);
        task.entries.push(entry);
      }
      for (const [kind,count] of nextCounters) counters.set(kind,count);
      for (const item of batch.entries) incoming.get(item.value).count += item.count;
      task.hits += batch.hits;
      return {...batch,parts,text,entries:[...incoming.values()]};
    }
    return task;
  }

  // The permissive scan is for warnings only. Never infer or repair a changed token.
  function restore(reply, task) {
    if (!task) throw new Error('请先脱敏原文，生成本次任务的映射。');
    if (!reply.trim()) throw new Error('请先粘贴回答。');
    if (reply.length > limits.reply) throw new Error('回答超过 20 万字符，请分段还原。');
    const lookup = new Map(task.entries.map(e => [e.token, e.value]));
    const parts = [];
    let cursor = 0, hits = 0, unknown = 0, size = 0;
    for (const m of reply.matchAll(/【[^【】\r\n]{1,80}】|\[[^\[\]【】\r\n]{1,80}\]/g)) {
      const token = m[0];
      const value = lookup.get(token);
      if (value === undefined && !/(?:[_＿-]\s*[\da-z]|[\d０-９]+[_＿-]|^(?:【|\[)(?:姓名|电话|邮箱|身份证|银行卡|机构|地址|案号|自定义|组合).*\d)/i.test(token)) continue;
      if (value === undefined) unknown++;
      else hits++;
      size += (value ?? token).length;
      if (size > 1000000 || hits + unknown > 15000) throw new Error('占位符或还原内容过多，请分段还原。');
      parts.push(reply.slice(cursor, m.index), {token, value: value ?? token, unknown: value === undefined});
      cursor = m.index + token.length;
    }
    parts.push(reply.slice(cursor));
    return {hits, unknown, parts, text: parts.map(p => typeof p === 'string' ? p : p.value).join('')};
  }
  return {limits, rules, restore, createTask};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Redactor;
