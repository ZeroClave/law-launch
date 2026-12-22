'use strict';
// Both detection sources hand original UTF-16 ranges to the same exact replacement code.
function createReplacements(limits) {
  const tooMany = () => { throw Object.assign(new Error('匹配项过多，请将材料分段处理。'), {statusCode:413}); };
  function namespace(source) {
    const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    let id;
    do {
      const bytes = crypto.getRandomValues(new Uint8Array(12));
      id = Array.from(bytes, b => alphabet[b % alphabet.length]).join('');
    } while (source.includes(id));
    return id;
  }

  function merge(matches) {
    // Keep the whole protected span if a shorter manual term overlaps a larger hit.
    const spans = [];
    matches.sort((a, b) => a.start - b.start || b.end - a.end);
    for (const m of matches) {
      const last = spans[spans.length - 1];
      if (!last || m.start >= last.end) spans.push(m);
      else if (m.end > last.end) {
        last.end = m.end;
        last.kind = '组合';
      } else if (m.start === last.start && m.end === last.end &&
                 (m.kind === '自定义' || (m.kind === '身份证' && last.kind === '银行卡'))) last.kind = m.kind;
    }
    if (spans.length > limits.matches) tooMany();
    return spans;
  }

  function replace(source, matches) {
    const spans = merge(matches);
    const id = namespace(source);
    const entries = new Map();
    const counters = new Map();
    const parts = [];
    let cursor = 0;
    for (const span of spans) {
      const {start, end} = span;
      const value = source.slice(start, end);
      const kind = span.kind;
      if (!entries.has(value)) {
        const n = (counters.get(kind) ?? 0) + 1;
        counters.set(kind, n);
        const token = '【' + kind + '_' + String(n).padStart(2, '0') + '_' + id + '】';
        entries.set(value, {token, value, kind, count: 0});
      }
      const entry = entries.get(value);
      entry.count++;
      if (start > cursor) parts.push(source.slice(cursor, start));
      parts.push(entry);
      cursor = end;
    }
    parts.push(source.slice(cursor));
    return {id, entries: [...entries.values()], hits: spans.length, parts,
      text: parts.map(p => typeof p === 'string' ? p : p.token).join('')};
  }
  return replace;
}
if (typeof module !== 'undefined' && module.exports) module.exports = createReplacements;
