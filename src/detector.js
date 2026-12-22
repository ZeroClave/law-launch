// Classic browser script and CommonJS share the same ZeroClave detection contract.
const createDetector = (() => {
  'use strict';
  const kinds = {
    NAME: '姓名', ORGANIZATION: '机构', LOCATION: '地址', PHONE: '电话',
    EMAIL: '邮箱', ID_CARD: '身份证', BANK_CARD: '银行卡'
  };
  const messages = {
    429: '检测服务请求过多，请稍后重试。',
    502: '检测结果无效或不完整，未生成脱敏正文。',
    503: '暂时无法连接检测服务，请稍后重试。',
    504: '检测超时，请稍后重试。'
  };
  class DetectionError extends Error {
    constructor(statusCode = 502, message = messages[statusCode]) {
      super(message);
      this.statusCode = statusCode;
    }
  }

  function endpoint(value) {
    const invalid = () => { throw new DetectionError(503); };
    if (typeof value !== 'string' || !/^https:\/\/[^/]+\//i.test(value)
        || /[?#\s\\]/u.test(value) || value.split('/')[2].includes('@')) invalid();
    let url;
    try { url = new URL(value); } catch { invalid(); }
    if (!url.hostname || url.username || url.password || url.pathname === '/') invalid();
    return url.href;
  }

  // The gateway counts original Unicode codepoints. JS String.slice counts UTF-16 units.
  function boundaries(text) {
    if (typeof text !== 'string' || text.length > 200000) throw new DetectionError();
    const positions = [0];
    for (const point of text) {
      const cp = point.codePointAt(0);
      if ((cp >= 0xd800 && cp <= 0xdfff) || positions.length > 100000) throw new DetectionError();
      positions.push(positions[positions.length - 1] + point.length);
    }
    return positions;
  }

  function networkError() {
    return Object.assign(new DetectionError(503), { network: true });
  }
  function cancelled() {
    return Object.assign(new DetectionError(504, '已取消检测。'), { name: 'AbortError', cancelled: true });
  }
  function randomId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  }

  async function readJson(response) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let size = 0, raw = '';
    try {
      while (true) {
        const { done, value } = await reader.read().catch(() => { throw networkError(); });
        if (done) break;
        size += value.byteLength;
        if (size > 1024 * 1024) throw new DetectionError();
        raw += decoder.decode(value, { stream: true });
      }
      return JSON.parse(raw + decoder.decode());
    } catch (error) {
      reader.cancel().catch(() => {});
      throw error;
    } finally {
      reader.releaseLock();
    }
  }

  function parseResult(data, id, revision, requestId, offsets) {
    if (data?.request_id !== requestId || typeof data.model_version !== 'string'
        || !Array.isArray(data.results) || data.results.length !== 1 || 'error' in data) {
      throw new DetectionError();
    }
    const result = data.results[0];
    if (result?.id !== id || result.revision !== revision || result.status !== 'complete'
        || !Array.isArray(result.entities) || result.entities.length > 5000) throw new DetectionError();
    return result.entities.map(({ start, end, type }) => {
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)
          || start < 0 || end <= start || end >= offsets.length
          || typeof type !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(type)) throw new DetectionError();
      return { start: offsets[start], end: offsets[end], kind: kinds[type] ?? '其他' };
    });
  }

  return function createDetector(url, { fetchImpl = fetch } = {}) {
    const target = endpoint(url);
    return async function detect(text, { signal, onComplete } = {}) {
      if (signal?.aborted) throw cancelled();
      const offsets = boundaries(text);
      const id = 'doc-1', revision = randomId(), requestId = randomId();
      const controller = new AbortController();
      const abort = () => controller.abort();
      signal?.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(abort, 25000);
      let response;
      try {
        response = await fetchImpl(target, {
          method: 'POST', mode: 'cors', redirect: 'error', credentials: 'omit', cache: 'no-store',
          referrerPolicy: 'no-referrer', signal: controller.signal,
          headers: { 'content-type': 'application/json', 'x-request-id': requestId },
          body: JSON.stringify({ texts: [{ id, revision, text }] })
        });
        if (response.status !== 200) {
          response.body?.cancel().catch(() => {});
          throw new DetectionError([429, 503, 504].includes(response.status) ? response.status : 502);
        }
        // A browser may hide the response header under CORS. The JSON ID is mandatory.
        const header = response.headers.get('x-request-id');
        if (response.redirected || (header !== null && header !== requestId)) {
          response.body?.cancel().catch(() => {});
          throw new DetectionError();
        }
        const data = await readJson(response);
        if (controller.signal.aborted) throw new DetectionError(504);
        const spans = parseResult(data, id, revision, requestId, offsets);
        onComplete?.({ requestId, modelVersion: data.model_version });
        return spans;
      } catch (error) {
        if (signal?.aborted) throw cancelled();
        if (controller.signal.aborted || error?.name === 'TimeoutError' || error?.name === 'AbortError') {
          throw new DetectionError(504);
        }
        if (error instanceof DetectionError) throw error;
        // Drop any sensitive upstream output, URL, abort reason, or transport diagnostic.
        throw response ? new DetectionError() : networkError();
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      }
    };
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = { createDetector };
