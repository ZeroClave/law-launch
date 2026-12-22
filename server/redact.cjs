'use strict';
const {limits, rules} = require('../src/engine.js');
const {mask} = require('./engine.cjs');
const known = rules.map(([kind]) => kind);
const fields = new Set(['text','rules','terms']);

function reject(statusCode) {
  throw Object.assign(new Error('Request rejected'), {statusCode});
}
function checkRequest(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      Object.keys(data).some(k => !fields.has(k))) reject(422);
  const {text, rules: selected = known, terms = []} = data;
  if (typeof text !== 'string' || !text.trim() || !text.isWellFormed()) reject(422);
  if (text.length > limits.source) reject(413);
  if (!Array.isArray(selected) || selected.length > known.length ||
      new Set(selected).size !== selected.length || selected.some(x => !known.includes(x))) reject(422);
  if (!Array.isArray(terms) || terms.length > limits.terms ||
      terms.some(t => typeof t !== 'string' || !t.trim() || t.length > limits.term ||
                      !t.isWellFormed() || !text.includes(t))) reject(422);
  return {text, enabled: new Set(selected), terms};
}

function createRedactor(detector = null) {
  return async data => {
    const {text, enabled, terms} = checkRequest(data);
    // Once configured, an upstream error must abort the whole operation.
    const extra = detector ? await detector(text) : [];
    const spans = extra.filter(hit => hit.kind === '其他' || enabled.has(hit.kind));
    const {text: masked_text, entries} = mask(text, enabled, terms, spans);
    const mapping = entries.map(({token, value, kind}) => ({token, value, kind}));
    return {masked_text, mapping};
  };
}
module.exports = {createRedactor};
