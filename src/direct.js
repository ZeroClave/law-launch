// File -> public ZeroClave detection API. Only a complete matching response
// permits substitution. Custom terms are never included in the request.
const RedactionAPI = (() => {
  'use strict';
  const endpoint = document.querySelector('meta[name="redaction-endpoint"]').content;
  const detect = createDetector(endpoint);
  const replace = createReplacements(Redactor.limits);
  const types = [
    ['姓名','ZeroClave 标记的人名'],
    ['机构','公司、组织等机构名'],
    ['地址','地点或位置'],
    ['电话','电话号码'],
    ['邮箱','电子邮箱地址'],
    ['身份证','身份证号码'],
    ['银行卡','银行卡号码'],
    ['其他','日期、金额、编号及接口返回的其他类别']
  ];
  async function mask(text, enabled, terms, signal) {
    let verification, hits;
    try {
      hits = await detect(text, {signal, onComplete: info => { verification = info; }});
    } catch (error) {
      if (error.network) throw new Error('未收到 ZeroClave 响应。请检查网络及网关是否允许本地文件跨域访问（Origin: null）。未生成脱敏结果。');
      throw error;
    }
    if (signal.aborted) throw signal.reason;
    const ranges = hits.filter(hit => enabled.has(hit.kind));
    for (const term of terms) {
      if (!term.length) continue;
      for (let i = text.indexOf(term); i !== -1; i = text.indexOf(term, i + term.length)) {
        if (ranges.length >= Redactor.limits.matches * 5) throw new Error('匹配项过多，请分段处理。');
        ranges.push({start:i, end:i + term.length, kind:'自定义'});
      }
    }
    const task = replace(text, ranges);
    task.verification = {...verification, count:hits.length};
    return task;
  }
  return {mask, remote:true, types};
})();
