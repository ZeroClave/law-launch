(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const {limits} = Redactor;
  const rules = RedactionAPI.types ?? Redactor.rules;
  const source = $('source'), reply = $('reply');
  const enabledByDefault = rules.map(([name]) => name);
  const example = [
    '民间借贷纠纷 · 案情摘要（示例）',
    '',
    '委托人：林若宁',
    '联系电话：13800138000',
    '邮箱：ruoning@example.com',
    '住址：上海市浦东新区云杉路88号',
    '',
    '被告：上海澄屿科技有限公司',
    '案号：（2025）沪0115民初1234号',
    '',
    '林若宁于2025年3月向该公司出借人民币20万元，约定六个月后还款。借款到期后，对方尚未清偿。',
    '',
    '请根据以上事实，列出起诉前需要准备的证据。'
  ].join('\n');
  let enabled = new Set(enabledByDefault), terms = [];
  let task = null, result = null, dirty = false, restoring = false;
  let pending = null;
  let reading = false, importVersion = 0, timer, confirmAction;

  function notify(message) {
    clearTimeout(timer);
    $('toast').querySelector('span').textContent = message;
    $('toast').hidden = false;
    timer = setTimeout(() => { $('toast').hidden = true; }, 2800);
  }
  function alertUser(text = '') {
    $('alertText').textContent = text;
    $('alert').hidden = !text;
    if (text && $('alert').getBoundingClientRect().top < 0) $('alert').scrollIntoView({block:'start'});
  }
  function ask(title, message, action, onConfirm) {
    $('confirmTitle').textContent = title;
    $('confirmMessage').textContent = message;
    $('confirmClear').textContent = action;
    confirmAction = onConfirm;
    $('warning').showModal();
  }
  $('confirmClear').onclick = () => {
    const action = confirmAction;
    $('warning').close();
    action();
  };
  $('warning').onclose = () => { confirmAction = null; };
  for (const button of document.querySelectorAll('[data-close]')) {
    button.onclick = () => button.closest('dialog').close();
  }
  $('help').onclick = () => $('helpDialog').showModal();
  $('dismiss').onclick = () => alertUser();

  function output(id, data) {
    const box = $(id);
    box.hidden = !data;
    box.replaceChildren();
    if (!data) return;
    const fragment = document.createDocumentFragment();
    for (const part of data.parts) {
      if (typeof part === 'string') fragment.append(part);
      else {
        const tag = document.createElement('mark');
        if (id === 'masked') tag.textContent = part.token;
        else {
          tag.textContent = part.value;
          tag.className = part.unknown ? 'unknown' : 'value';
        }
        fragment.append(tag);
      }
    }
    box.append(fragment);
    box.scrollTop = 0;
  }
  function updateCount(box, max) {
    const counter = $(box.id + 'Count');
    const count = box.value.length;
    counter.textContent = count.toLocaleString('zh-CN') + ' / ' + max.toLocaleString('zh-CN') + ' 字符';
    counter.classList.toggle('over', count > max);
    box.setAttribute('aria-invalid', String(count > max));
  }
  function note() {
    const hasMap = !!task?.hits;
    $('restoreMap').hidden = !restoring || !hasMap;
    $('next').hidden = !restoring && (!hasMap || dirty);
    $('next').firstChild.textContent = restoring ? '返回原文脱敏' : '前往回答还原';
    let message = '回答在本机还原。请保持本页打开，刷新或关闭将清除本次映射。';
    if (restoring) {
      if (!hasMap) message = '暂无可用映射。请先在「原文脱敏」中生成占位符。';
      else if (dirty) message = '原文或设置已修改。这里仍使用上一次脱敏的映射。';
      else if (result) message = '请核对还原结果，其中可能含有敏感明文。';
      else message = '已保留 ' + task.entries.length + ' 条映射。请粘贴同一任务的回答，仅完整匹配的占位符会被还原。';
    } else if (hasMap && !dirty) {
      message = '请先检查有无漏脱。复制给 Codex 后保留本页，提醒它原样保留占位符。';
    }
    $('noteText').textContent = message;
  }
  function switchTab(toRestore) {
    if (pending && toRestore) cancelRequest();
    restoring = toRestore;
    $('transfer').hidden = restoring;
    $('verification').hidden = restoring || dirty || !task?.verification;
    $('toRestore').setAttribute('aria-pressed', String(restoring));
    $('toMask').setAttribute('aria-pressed', String(!restoring));
    $('settings').hidden = $('maskView').hidden = restoring;
    $('restoreView').hidden = !restoring;
    alertUser();
    if (restoring) replyState();
    else sourceState();
    note();
  }
  $('toRestore').onclick = () => switchTab(true);
  $('toMask').onclick = () => switchTab(false);
  $('next').onclick = () => {
    switchTab(!restoring);
    document.querySelector('.workbar').scrollIntoView({block:'start'});
  };
  function settingsCount() {
    $('ruleCount').textContent = enabled.size;
    $('ruleCount').classList.toggle('on', !!enabled.size);
    $('termCount').textContent = terms.length;
    $('termCount').classList.toggle('on', !!terms.length);
  }
  function sourceState() {
    updateCount(source, limits.source);
    const proof = !restoring && !dirty && !pending && task?.verification;
    $('verification').hidden = !proof;
    $('verification').textContent = proof ?
      'ZeroClave 已返回 ' + proof.count + ' 处检测结果 · 模型 ' + proof.modelVersion + ' · 请求 ID ' + proof.requestId : '';
    const empty = !source.value;
    const tooLong = source.value.length > limits.source;
    $('sample').hidden = $('dropZone').hidden = !empty || reading;
    $('clearSource').hidden = empty || reading;
    $('mask').disabled = !!pending || reading || tooLong || !source.value.trim();
    $('mask').hidden = !!pending;
    $('cancelMask').hidden = !pending;
    $('importDoc').disabled = !!pending || reading;
    $('maskView').setAttribute('aria-busy', String(!!pending));
    $('showMap').disabled = !task?.hits;
    $('copyMasked').disabled = !task?.hits || dirty || reading;
    if (!restoring && tooLong) alertUser('原文超过 5 万字符，未截断。请将材料分段处理。');
    if (!restoring && task && !dirty && !task.hits) alertUser(RedactionAPI.types ? '未生成替换项。请核对检测结果和替换类型，或选中原文中的漏项加入自定义词。' : '未命中已启用的规则。请检查原文，选中敏感内容加入自定义词后再脱敏。');
    $('emptyMasked').hidden = !!task?.hits && !dirty;
    $('emptyTitle').textContent = dirty ? '原文或设置已更改' : task ? '没有生成占位符' : '脱敏结果将在这里显示';
    $('emptyHint').textContent = dirty
      ? (task.hits ? '请重新脱敏。此前的映射仍可用于回答还原。' : '请点击「开始脱敏」重新识别。')
      : task ? '可选中原文中的敏感内容，加入自定义词' : '敏感信息将替换为可还原的占位符';
    $('mapCount').textContent = task?.hits ? ' (' + task.entries.length + ')' : '';
    const status = $('maskStatus');
    status.classList.toggle('caution', !!task && !dirty && !task.hits);
    status.textContent = dirty ? '等待重新脱敏' : !task ? '等待脱敏' : !task.hits ? '未识别到敏感信息' : '已替换 ' + task.hits + ' 处';
    if (pending) {
      $('emptyTitle').textContent = RedactionAPI.types ? '正在请求 ZeroClave 检测' : '正在脱敏';
      $('emptyHint').textContent = '正在识别敏感信息并生成映射…';
      status.textContent = '脱敏中…';
    }
    selectionState();
    note();
  }
  function cancelRequest() {
    pending?.abort();
    pending = null;
  }
  $('cancelMask').onclick = () => {
    cancelRequest();
    sourceState();
    alertUser(RedactionAPI.remote ? '已停止等待结果。已发出的请求可能仍在服务端处理。' : '已取消本次脱敏。');
  };
  function invalidate() {
    cancelRequest();
    if (task && !dirty) {
      dirty = true;
      output('masked', null);
    }
    alertUser();
    sourceState();
  }
  source.oninput = invalidate;
  function replyState() {
    updateCount(reply, limits.reply);
    $('clearReply').hidden = !reply.value;
    const tooLong = reply.value.length > limits.reply;
    $('restore').disabled = !task?.hits || !reply.value.trim() || tooLong;
    $('copyRestored').disabled = !result;
    $('emptyRestored').hidden = !!result;
    const status = $('restoreStatus');
    status.classList.toggle('caution', !!result && (result.unknown > 0 || !result.hits));
    status.textContent = result ? '已还原 ' + result.hits + ' 处' + (result.unknown ? '，待核对 ' + result.unknown + ' 处' : '') : '等待还原';
    if (restoring) {
      if (tooLong) alertUser('回答超过 20 万字符，未截断。请分段还原。');
      else if (result?.unknown) alertUser('有 ' + result.unknown + ' 处疑似占位符未匹配，已原样保留并用黄色标记。请确认任务是否对应、标记是否完整。');
      else if (result && !result.hits) alertUser('未找到本次任务的完整占位符，回答已保留原样。请检查是否粘贴了正确的回答。');
      else if (!task?.hits) alertUser('尚无映射。请先脱敏原文，或回到生成占位符时保留的页面。');
      else alertUser();
    }
    note();
  }
  function resetAnswer() {
    result = null;
    output('restored', null);
    replyState();
  }
  reply.oninput = resetAnswer;
  $('clearReply').onclick = () => { reply.value = ''; resetAnswer(); reply.focus(); };
  $('clearSource').onclick = () => { source.value = ''; invalidate(); source.focus(); };
  $('sample').onclick = () => { source.value = example; invalidate(); };
  function scrollResult(id) {
    if (matchMedia('(max-width:780px)').matches) $(id).closest('section').scrollIntoView({block:'nearest'});
  }
  async function runMask() {
    if (pending || reading || restoring) return;
    if (task && !dirty) {
      scrollResult('masked');
      notify('原文和设置未变，已保留本次结果');
      return;
    }
    const request = new AbortController();
    const original = source.value;
    pending = request;
    alertUser();
    sourceState();
    const timeout = setTimeout(() => request.abort(), 35000);
    let next;
    try {
      next = await RedactionAPI.mask(original, enabled, terms, request.signal);
    } catch (e) {
      if (pending !== request) return;
      pending = null;
      sourceState();
      const reason = request.signal.aborted ? '处理超时，请稍后重试或分段处理。' : e.message;
      alertUser(reason + (task?.hits ? ' 已保留上一次映射。' : ''));
      return;
    } finally {
      clearTimeout(timeout);
    }
    if (pending !== request) return;
    pending = null;
    if (source.value !== original) { invalidate(); return; }
    sourceState();
    if (!next.hits && task?.hits) {
      alertUser('未识别到敏感信息，已保留上一次映射。请补充自定义词或调整设置。');
      return;
    }
    task = next;
    dirty = false;
    reply.value = '';
    resetAnswer();
    alertUser();
    output('masked', task.hits ? task : null);
    sourceState();
    if (task.hits) scrollResult('masked');
  }
  $('mask').onclick = () => {
    if ((dirty && task?.hits) || (reply.value && !task)) {
      ask('生成新的脱敏结果？', '重新脱敏会替换原有映射并清空回答。此前复制的占位符将无法还原，请先完成旧回答的还原。', '重新脱敏', runMask);
    } else runMask();
  };
  $('restore').onclick = () => {
    try { result = Redactor.restore(reply.value, task); }
    catch (e) { alertUser(e.message); return; }
    output('restored', result);
    replyState();
    scrollResult('restored');
  };

  function viewMap() {
    if (!task?.hits) return;
    $('mapSummary').textContent = (dirty ? '上一次脱敏' : '本次脱敏') + '共 ' + task.entries.length + ' 条映射，替换 ' + task.hits + ' 处。含有明文，请勿分享。';
    const rows = document.createDocumentFragment();
    for (const {token, value, count} of task.entries) {
      const row = document.createElement('tr');
      for (const item of [token, value, count]) {
        const cell = document.createElement('td');
        cell.textContent = item;
        row.append(cell);
      }
      rows.append(row);
    }
    $('mapRows').replaceChildren(rows);
    $('mapDialog').showModal();
  }
  $('mapDialog').onclose = () => $('mapRows').replaceChildren();
  $('showMap').onclick = $('restoreMap').onclick = viewMap;

  function openTerms(selected = '') {
    $('term').value = [...new Set([...terms, selected].filter(Boolean))].join('\n');
    $('termError').textContent = '';
    $('termDialog').showModal();
    $('term').focus();
    $('term').selectionStart = $('term').selectionEnd = $('term').value.length;
  }
  function selectedText() { return source.value.slice(source.selectionStart, source.selectionEnd).trim(); }
  function selectionState() {
    const s = selectedText();
    $('fromSelection').hidden = !s || s.includes('\n') || s.length > limits.term || reading;
  }
  source.addEventListener('select', selectionState);
  source.addEventListener('selectionchange', selectionState);
  source.addEventListener('click', selectionState);
  $('fromSelection').onclick = () => openTerms(selectedText());
  $('addTerm').onclick = () => openTerms();
  $('termDialog').onclose = () => { $('term').value = ''; };
  $('saveTerm').onclick = () => {
    const values = [...new Set($('term').value.split('\n').map(t => t.trim()).filter(Boolean))];
    if (values.length > limits.terms || values.some(t => t.length > limits.term)) {
      $('termError').textContent = '请控制在 100 个词以内，每个最多 120 个字符。';
      return;
    }
    $('termDialog').close();
    if (JSON.stringify(values) !== JSON.stringify(terms)) {
      terms = values;
      settingsCount();
      invalidate();
      notify('已保存，点击「开始脱敏」后生效');
    }
  };
  $('openRules').onclick = () => {
    $('ruleList').replaceChildren();
    for (const [name, desc] of rules) {
      const line = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = name;
      checkbox.checked = enabled.has(name);
      const tip = document.createElement('small');
      tip.textContent = desc;
      line.append(checkbox, name, tip);
      $('ruleList').append(line);
    }
    $('rulesDialog').showModal();
  };
  $('selectAll').onclick = () => {
    for (const input of $('ruleList').querySelectorAll('input')) input.checked = true;
  };
  $('saveRules').onclick = () => {
    const values = Array.from($('ruleList').querySelectorAll(':checked'), c => c.value);
    $('rulesDialog').close();
    if (values.join() !== [...enabled].join()) {
      enabled = new Set(values);
      settingsCount();
      invalidate();
    }
  };

  async function copy(data, id) {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(data.text);
    } catch {
      const temp = document.createElement('textarea');
      temp.value = data.text;
      temp.readOnly = true;
      temp.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.append(temp);
      temp.select();
      let copied = false;
      try { copied = document.execCommand('copy'); } catch {}
      temp.remove();
      if (!copied) {
        const range = document.createRange();
        range.selectNodeContents($(id));
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        alertUser('浏览器未允许自动复制，已选中结果。请按 ⌘C 或 Ctrl+C 复制。');
        return;
      }
    }
    notify(id === 'masked' ? '已复制脱敏正文，请保留本页' : '已复制还原结果，请妥善保管');
  }
  $('copyMasked').onclick = () => { if (!dirty && task?.hits) copy(task, 'masked'); };
  $('copyRestored').onclick = () => copy(result, 'restored');

  function setReading(busy) {
    reading = busy;
    source.readOnly = busy;
    $('importDoc').disabled = busy;
    $('loading').hidden = !busy;
    sourceState();
  }
  async function readFile(file) {
    const version = ++importVersion;
    alertUser();
    setReading(true);
    try {
      const text = await window.readLocalDocument(file, {
        maxBytes: limits.bytes, maxChars: limits.source,
        onProgress(message) { if (version === importVersion) $('loading').textContent = message; }
      });
      if (version !== importVersion) return;
      source.value = text;
      source.scrollTop = 0;
      invalidate();
      notify('已提取文字，请对照原件核对内容和顺序');
    } catch (e) {
      if (version === importVersion) alertUser(e.message);
    } finally {
      if (version === importVersion) setReading(false);
    }
  }
  function importFiles(files) {
    if (files.length === 0 || reading || pending) return;
    if (files.length !== 1) return alertUser('一次只能导入一份文件。');
    const file = files[0];
    if (source.value) ask('替换当前原文？', '成功读取文件后将替换输入框中的文字，原有映射会保留到下一次脱敏。', '导入文件', () => readFile(file));
    else readFile(file);
  }
  $('dropZone').onclick = $('importDoc').onclick = () => $('file').click();
  $('file').onchange = () => { importFiles($('file').files); $('file').value = ''; };
  document.ondragover = event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    $('dropHint').hidden = restoring || reading || !!pending || !!document.querySelector('dialog[open]');
  };
  document.ondragleave = event => { if (!event.relatedTarget) $('dropHint').hidden = true; };
  document.ondrop = event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    $('dropHint').hidden = true;
    if (!restoring && !document.querySelector('dialog[open]')) importFiles(event.dataTransfer.files);
  };
  function clearAll() {
    cancelRequest();
    importVersion++;
    task = result = null;
    dirty = false;
    terms = [];
    enabled = new Set(enabledByDefault);
    source.value = reply.value = $('term').value = $('file').value = '';
    $('mapRows').replaceChildren();
    $('toast').hidden = true;
    output('masked', null);
    setReading(false);
    resetAnswer();
    switchTab(false);
    settingsCount();
  }
  $('newTask').onclick = () => {
    if (!source.value && !reply.value && !terms.length && !task && !reading) {
      clearAll(); source.focus(); return;
    }
    ask('新建任务？', '将清空原文、回答、自定义词和全部映射。旧任务的占位符将无法还原，剪贴板中的内容不受影响。', '确认新建', () => {
      clearAll(); source.focus(); notify('已新建任务');
    });
  };
  window.addEventListener('pagehide', clearAll);
  window.addEventListener('pageshow', e => { if (e.persisted) clearAll(); });
  clearAll();
})();
