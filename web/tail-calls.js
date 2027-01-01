// Safari 27.2 turns the numbers 0 and 1 into NaN when optimised JavaScript ends with a call into WebAssembly
// (WebKit 329421, CMP-10986): blank pages, everything drawn in one corner. A call inside `try` is never such a call.
// Can go once iPhones are on a version of Safari with the fix.
const safe = (params, call) => `(${params}) => { try { return ${call} } catch (e) { throw e } }`;

module.exports = function (source) {
  let changed = 0;
  const out = source
    .replace(/\(\.\.\.a\) => (\(\w+ = loadedWasm\._\["\w+"\]\)\(\.\.\.a\))/g, (_, call) => (changed++, safe('...a', call)))
    .replace(/\(((?:p\d+(?:, )?)*)\) => (trampoline\(f, [^()]*\))/g, (_, params, call) => (changed++, safe(params, call)));
  if (!changed) throw new Error(`no calls into WebAssembly found in ${this.resourcePath}: the library has changed, look at tail-calls.js`);
  return out;
};
