const RedactionAPI = (() => {
  'use strict';
  const program = new Blob([document.getElementById('local-rules').textContent], {type:'text/javascript'});
  function mask(text, enabled, terms, signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(signal.reason);
      const url = URL.createObjectURL(program);
      let worker;
      function dispose() {
        signal.removeEventListener('abort', cancel);
        worker?.terminate();
        URL.revokeObjectURL(url);
      }
      function cancel() { dispose(); reject(signal.reason); }
      function fail() {
        dispose();
        reject(new Error('浏览器无法运行本机脱敏，请用近期版本的 Chrome 或 Edge 打开此 HTML 文件。'));
      }
      try {
        worker = new Worker(url);
        signal.addEventListener('abort', cancel, {once:true});
        worker.onerror = fail;
        worker.onmessageerror = fail;
        worker.onmessage = ({data}) => {
          dispose();
          if (data.error) reject(new Error(data.error));
          else resolve(data.result);
        };
        const {limits, rules} = Redactor;
        worker.postMessage({text, enabled:[...enabled], terms, limits, rules});
      } catch { fail(); }
    });
  }
  return {mask, remote:false};
})();
