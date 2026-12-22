'use strict';

// Only the packaged main window can request detection. It never selects the host,
// credentials or headers, and cannot access the filesystem through this API.
function createRequests(detect, limit) {
  let active;
  const validId = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
  const fail = code => ({ok:false,code});
  function cancel(id) {
    if (!active || (id !== undefined && active.id !== id)) return;
    const request = active;
    active = null;
    request.controller.abort();
  }
  async function submit(id,text) {
    if (!validId(id) || typeof text !== 'string' || !text.trim() || text.length > limit ||
        !text.isWellFormed()) return fail('invalid');
    if (active) return fail('busy');
    const request = {id,controller:new AbortController()};
    active = request;
    try {
      let verification;
      const spans = await detect(text, {
        signal:request.controller.signal,
        onComplete: summary => { verification = summary; }
      });
      if (active !== request || request.controller.signal.aborted) return fail('cancelled');
      if (!verification?.requestId || !Array.isArray(spans)) return fail('incomplete');
      return {ok:true,spans,verification};
    } catch (error) {
      if (request.controller.signal.aborted || error?.cancelled) return fail('cancelled');
      if (error?.network) return fail('network');
      return fail(({429:'rate',502:'incomplete',503:'unavailable',504:'timeout'})[error?.statusCode] || 'failed');
    } finally {
      if (active === request) active = null;
    }
  }
  return {submit,cancel};
}
module.exports = {createRequests};
