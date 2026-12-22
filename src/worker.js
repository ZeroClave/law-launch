// This script is bundled with mask.js into one inline, single-use worker.
self.onmessage = ({data}) => {
  const {text, enabled, terms, limits, rules} = data;
  try {
    const engine = createMasker({limits, rules});
    self.postMessage({result: engine.mask(text, new Set(enabled), terms)});
  } catch (err) {
    self.postMessage({error: err?.statusCode === 413 ?
      '匹配项过多，请缩小自定义词范围或将材料分段处理。' : '本次脱敏未完成，请检查原文后重试。'});
  }
};
