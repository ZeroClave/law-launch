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
  let task, materials, active, result = null, restoring = false;
  let documentNumber = 1;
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
  function newMaterial(button) {
    const item = {button, text:'', filename:'', masked:null, dirty:false};
    button.onclick = () => selectMaterial(item);
    return item;
  }
  function selectMaterial(item) {
    if (reading || pending) return;
    active = item;
    source.value = item.text;
    source.scrollTop = 0;
    source.setSelectionRange(0,0);
    output('masked', item.masked?.hits ? item.masked : null);
    alertUser();
    sourceState();
    item.button.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function addDocument() {
    const button = document.createElement('button');
    button.textContent = '文档 ' + (++documentNumber);
    $('materialTabs').append(button);
    const item = newMaterial(button);
    materials.push(item);
    return item;
  }
  function emptyDocument() {
    if (active !== materials[0] && !active.text) return active;
    return materials.slice(1).find(item => !item.text) || addDocument();
  }
  $('addDocument').onclick = () => {
    selectMaterial(addDocument());
    source.focus();
  };
  $('removeDocument').onclick = () => {
    const item = active;
    const remove = () => {
      const at = materials.indexOf(item);
      if (at < 2) return;
      item.button.remove();
      materials.splice(at,1);
      selectMaterial(materials[at-1]);
    };
    if (!item.text) remove();
    else ask('移除这份文档？','将移除这个标签的原文和结果。已经复制的占位符仍可在当前任务内还原。','移除文档', remove);
  };
  function materialState() {
    const busy = reading || !!pending;
    const used = materials.filter(item => item.text.trim());
    const ready = used.filter(item => item.masked?.hits).length;
    for (const item of materials) {
      item.button.setAttribute('aria-pressed', String(item === active));
      item.button.disabled = busy;
      item.button.classList.toggle('done', !!item.masked?.hits);
      item.button.classList.toggle('waiting', !!item.text.trim() && !item.masked?.hits);
      const state = item.masked?.hits ? '已脱敏' : item.text ? '待处理' : '空白';
      item.button.title = (item.filename || item.button.textContent) + ' · ' + state;
      item.button.setAttribute('aria-label',item.button.title);
    }
    $('addDocument').disabled = $('removeDocument').disabled = busy;
    $('removeDocument').hidden = materials.indexOf(active) < 2;
    $('materialName').textContent = active.filename || '原文';
    $('materialName').title = active.filename;
    source.placeholder = active === materials[0] ? '输入提示词，或粘贴需要脱敏的文字…' : '粘贴文档正文，或选择本地文件…';
    $('materialSummary').textContent = used.length > 1
      ? '已脱敏 ' + ready + ' / ' + used.length + ' 份'
      : task.hits ? '共享 ' + task.entries.length + ' 条映射' : '同一任务共享映射';
    $('copyAll').disabled = busy || used.length < 2 || ready !== used.length;
    $('copyAll').title = $('copyAll').disabled ? '至少两份材料分别脱敏后可合并复制' : '按提示词、文档的顺序复制，中间空一行';
  }

  function note() {
    const hasMap = !!task?.hits;
    $('restoreMap').hidden = !restoring || !hasMap;
    $('next').hidden = !restoring && !hasMap;
    $('next').firstChild.textContent = restoring ? '返回原文脱敏' : '前往回答还原';
    let message = '提示词和文档分别脱敏，共用一张映射表。切换案件时请新建任务。';
    if (restoring) {
      if (!hasMap) message = '暂无可用映射。请先在「原文脱敏」中生成占位符。';
      else if (result) message = '请核对还原结果，其中可能含有敏感明文。';
      else message = '已保留 ' + task.entries.length + ' 条映射。请粘贴同一任务的回答，仅完整匹配的占位符会被还原。';
    } else if (hasMap) {
      message = active.masked?.hits ? '请复核后再复制。继续处理其他材料时，旧占位符仍可还原。' : '本任务的旧映射已保留。切换案件时请新建任务。';
    }
    $('noteText').textContent = message;
  }
  function switchTab(toRestore) {
    if (pending && toRestore) cancelRequest();
    if (reading && toRestore) { importVersion++; setReading(false); }
    restoring = toRestore;
    $('materials').hidden = $('transfer').hidden = restoring;
    $('verification').hidden = restoring || !active.masked?.verification;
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
    const {dirty, masked} = active;
    materialState();
    const proof = !restoring && !pending && masked?.verification;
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
    $('copyMasked').disabled = !masked?.hits || reading || !!pending;
    if (!restoring && tooLong) alertUser('原文超过 5 万字符，未截断。请将材料分段处理。');
    if (!restoring && masked && !masked.hits) alertUser(RedactionAPI.types ? '未生成替换项。请核对检测结果和替换类型，或选中原文中的漏项加入自定义词。' : '未命中已启用的规则。请检查原文，选中敏感内容加入自定义词后再脱敏。');
    $('emptyMasked').hidden = !!masked?.hits;
    $('emptyTitle').textContent = dirty ? '原文或设置已更改' : masked ? '没有生成占位符' : '脱敏结果将在这里显示';
    $('emptyHint').textContent = dirty
      ? (task.hits ? '请重新脱敏。此前的映射仍可用于回答还原。' : '请点击「开始脱敏」重新识别。')
      : masked ? '可选中原文中的敏感内容，加入自定义词' : '敏感信息将替换为可还原的占位符';
    $('mapCount').textContent = task?.hits ? ' (' + task.entries.length + ')' : '';
    const status = $('maskStatus');
    status.classList.toggle('caution', !!masked && !masked.hits);
    status.textContent = dirty ? '等待重新脱敏' : !masked ? '等待脱敏' : !masked.hits ? '未识别到敏感信息' : '已替换 ' + masked.hits + ' 处';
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
  function invalidate(items = [active]) {
    cancelRequest();
    active.text = source.value;
    if (!active.text) active.filename = '';
    for (const item of items) {
      item.dirty = !!item.text && !!(item.masked || item.dirty);
      item.masked = null;
    }
    if (items.includes(active)) output('masked', null);
    alertUser();
    sourceState();
  }
  source.oninput = () => invalidate();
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
    if (active.masked) {
      scrollResult('masked');
      notify('原文和设置未变，已保留本次结果');
      return;
    }
    const request = new AbortController();
    const item = active, original = source.value;
    pending = request;
    alertUser();
    sourceState();
    const timeout = setTimeout(() => request.abort(), 35000);
    let next;
    try {
      const batch = await RedactionAPI.mask(original, enabled, terms, request.signal);
      if (pending !== request) return;
      if (item !== active || source.value !== original) { invalidate(); return; }
      if (request.signal.aborted) throw request.signal.reason;
      next = task.accept(batch);
    } catch (e) {
      if (pending !== request) return;
      pending = null;
      sourceState();
      const reason = request.signal.aborted ? '处理超时，请稍后重试或分段处理。' : e.message;
      alertUser(reason + (task?.hits ? ' 已保留本任务的全部映射。' : ''));
      return;
    } finally {
      clearTimeout(timeout);
    }
    if (pending !== request) return;
    pending = null;
    item.masked = next;
    item.dirty = false;
    alertUser();
    output('masked', next.hits ? next : null);
    sourceState();
    if (next.hits) scrollResult('masked');
  }
  $('mask').onclick = runMask;
  $('restore').onclick = () => {
    try { result = Redactor.restore(reply.value, task); }
    catch (e) { alertUser(e.message); return; }
    output('restored', result);
    replyState();
    scrollResult('restored');
  };

  function viewMap() {
    if (!task?.hits) return;
    $('mapSummary').textContent = '本任务共 ' + task.entries.length + ' 条映射，累计替换 ' + task.hits + ' 处，包含此前版本。含有明文，请勿分享。';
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
      const changed = [...terms.filter(t => !values.includes(t)), ...values.filter(t => !terms.includes(t))];
      terms = values;
      settingsCount();
      invalidate(materials.filter(item => changed.some(term => item.text.includes(term))));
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
      invalidate(materials);
      notify('替换类型已更新，请重新脱敏各份材料。旧映射仍可还原。');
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
        if (id === 'copyAll') { alertUser('合并复制失败，请分别复制各份脱敏结果。'); return; }
        const range = document.createRange();
        range.selectNodeContents($(id));
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        alertUser('浏览器未允许自动复制，已选中结果。请按 ⌘C 或 Ctrl+C 复制。');
        return;
      }
    }
    notify(id === 'copyAll' ? '已合并复制各份脱敏结果' : id === 'masked' ? '已复制脱敏正文，请保留本页' : '已复制还原结果，请妥善保管');
  }
  $('copyMasked').onclick = () => { if (active.masked?.hits) copy(active.masked, 'masked'); };
  $('copyAll').onclick = () => {
    const used = materials.filter(item => item.text.trim());
    if (reading || pending || used.length < 2 || used.some(item => !item.masked?.hits)) return;
    copy({text:used.map(item => item.masked.text).join('\n\n')}, 'copyAll');
  };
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
      const item = emptyDocument();
      item.text = text;
      item.filename = file.name;
      setReading(false);
      selectMaterial(item);
      notify('已提取文字，请对照原件核对内容和顺序');
    } catch (e) {
      if (version === importVersion) alertUser(e.message);
    } finally {
      if (version === importVersion && reading) setReading(false);
    }
  }
  function importFiles(files) {
    if (files.length === 0 || reading || pending) return;
    if (files.length !== 1) return alertUser('一次只能导入一份文件。');
    const file = files[0];
    readFile(file);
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
    task = Redactor.createTask();
    result = null;
    documentNumber = 1;
    $('materialTabs').replaceChildren($('promptTab'), $('documentTab'));
    materials = [newMaterial($('promptTab')), newMaterial($('documentTab'))];
    active = materials[0];
    $('materialTabs').scrollLeft = 0;
    $('loading').textContent = '';
    $('mapSummary').textContent = '';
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
    if (!materials.some(item => item.text) && !reply.value && !terms.length && !task.hits && !reading) {
      clearAll(); source.focus(); return;
    }
    ask('新建任务？', '将清空提示词、所有文档、回答、自定义词和全部历史映射。旧任务的占位符将无法还原，剪贴板中的内容不受影响。', '确认新建', () => {
      clearAll(); source.focus(); notify('已新建任务');
    });
  };
  window.addEventListener('pagehide', clearAll);
  window.addEventListener('pageshow', e => { if (e.persisted) clearAll(); });
  clearAll();
})();
