/* Only an explicit click on the mask action can submit the current editor text. */
const RedactionAPI = (() => {
  'use strict';
  const endpoint = new URL(document.querySelector('meta[name="redaction-endpoint"]').content);
  const consumed = new Set();
  const {limits, rules} = Redactor;
  const kinds = new Set([...rules.map(r => r[0]), '组合', '自定义', '其他']);
  const statusMessages = {
    400: '请求格式有误，请检查接口版本。',
    403: '当前网络未获授权。请核对律所出口 IP 是否在服务端白名单中。',
    404: '未找到脱敏接口，请核对服务地址。',
    413: '文字或替换项过多，请分段处理。',
    422: '原文、规则或自定义词不符合服务要求，请检查后再试。',
    429: '服务繁忙，请稍后重试。',
    502: '检测结果不完整或格式有误，已停止脱敏。请稍后重试。',
    503: '检测服务暂不可用，请稍后重试。',
    504: '检测服务超时，请稍后重试。'
  };
  function invalid() { throw new Error('服务返回的正文与映射不一致，结果未采用。请重新脱敏。'); }
  function decode(data, original) {
    const {masked_text: text, mapping} = data ?? {};
    if (typeof text !== 'string' || text.length > limits.reply ||
        !Array.isArray(mapping) || mapping.length > limits.matches) invalid();
    const indexed = new Map(), values = new Set();
    let id = '', totalLength = 0;
    for (const item of mapping) {
      const {token, value, kind} = item ?? {};
      if (!kinds.has(kind) || typeof token !== 'string' || typeof value !== 'string' ||
          !value.length || indexed.has(token) || values.has(value)) invalid();
      totalLength += value.length;
      const match = /^【([^_】]{1,6})_\d{2,4}_([A-HJ-NP-Z2-9]{12})】$/.exec(token);
      if (!match || match[1] !== kind || totalLength > original.length ||
          (id && id !== match[2])) invalid();
      id = match[2];
      indexed.set(token, {token, value, kind, count:0});
      values.add(value);
    }
    if (id && (consumed.has(id) || original.includes(id))) invalid();

    // Compare in one pass, so even a repeated long mapping cannot expand the answer.
    const parts = [];
    let cursor = 0, position = 0, hits = 0;
    function originalPart(raw) {
      if (!original.startsWith(raw, position)) invalid();
      position += raw.length;
    }
    for (const match of text.matchAll(/【[^【】\r\n]{1,40}】/g)) {
      const entry = indexed.get(match[0]);
      if (!entry) continue;
      if (++hits > limits.matches) invalid();
      const prefix = text.slice(cursor, match.index);
      originalPart(prefix);
      originalPart(entry.value);
      parts.push(prefix, entry);
      entry.count++;
      cursor = match.index + match[0].length;
    }
    const tail = text.slice(cursor);
    originalPart(tail);
    parts.push(tail);
    const entries = [...indexed.values()];
    if (position !== original.length || entries.some(e => !e.count)) invalid();
    if (id) consumed.add(id);
    return {text, hits, entries, parts};
  }
  async function mask(text, enabled, terms, signal) {
    const body = JSON.stringify({ text, rules: [...enabled], terms: terms.filter(t => text.includes(t)) });
    let response;
    try {
      response = await fetch(endpoint.href, {
        method:'POST', mode:'cors', credentials:'omit', redirect:'error', cache:'no-store',
        referrerPolicy:'no-referrer', headers:{'Content-Type':'application/json'}, body, signal
      });
    } catch {
      if (signal.aborted) throw signal.reason;
      throw new Error('无法连接脱敏服务，请检查网络、HTTPS 证书和服务地址。');
    }
    if (response.status !== 200) {
      throw new Error(statusMessages[response.status] || '脱敏服务异常，未生成结果。请稍后重试。');
    }
    if (!/^application\/json\b/i.test(response.headers.get('content-type') || '')) invalid();
    let payload;
    try {
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8', {fatal:true});
      let bytes = 0, raw = '';
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 2 * 1024 * 1024) { await reader.cancel(); invalid(); }
        raw += decoder.decode(value, {stream:true});
      }
      payload = JSON.parse(raw + decoder.decode());
    } catch { invalid(); }
    if (signal.aborted) throw signal.reason;
    return decode(payload, text);
  }
  return {mask, remote:true};
})();
