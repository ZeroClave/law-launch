// Adapt the isolated desktop bridge to the detection contract used by direct.js.
function createDetector() {
  const messages = {
    invalid:'原文无效，请检查字符或长度。',
    rate:'ZeroClave 请求过多，请稍后重试。',
    busy:'上一次检测仍在进行。',
    timeout:'ZeroClave 检测超时，请稍后重试。',
    incomplete:'ZeroClave 返回的检测结果不完整，未生成脱敏正文。',
    unavailable:'ZeroClave 暂时不可用，请稍后重试。',
    network:'无法连接 ZeroClave，请检查网络连接后重试。',
    cancelled:'已取消检测。'
  };
  return async (text,{signal,onComplete}) => {
    if (signal.aborted) throw signal.reason;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2,'0')).join('');
    const cancel = () => window.zeroClave.cancel(id);
    signal.addEventListener('abort',cancel,{once:true});
    let result;
    try { result = await window.zeroClave.detect(id,text); }
    catch { throw new Error('桌面检测组件连接失败，请重新打开应用。'); }
    finally { signal.removeEventListener('abort',cancel); }
    if (signal.aborted) throw signal.reason;
    if (!result?.ok) throw new Error(messages[result?.code] || 'ZeroClave 检测失败，未生成脱敏结果。');
    onComplete(result.verification);
    return result.spans;
  };
}
if (navigator.platform.startsWith('Mac')) document.documentElement.classList.add('mac-app');
