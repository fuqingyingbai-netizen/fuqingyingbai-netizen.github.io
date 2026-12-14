(() => {
  'use strict';

  const key = 'career-window:study:v1';
  const draftPrefix = 'career-window:draft:v1:';
  const logFields = {
    title: 300, date: 10, objective: 4000, setup: 4000, results: 12000,
    issues: 12000, thoughts: 12000, paperId: 80, paperTitle: 500
  };

  function isDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function validate(data) {
    const ids = new Set();
    function validId(item) {
      if (!item || typeof item.id !== 'string' || !item.id || item.id.length > 80 ||
          ids.has(item.id) || !isDate(item.date)) return false;
      ids.add(item.id);
      return true;
    }
    function validFocus(item) {
      return validId(item) && typeof item.taskId === 'string' && item.taskId.length <= 80 &&
        typeof item.text === 'string' && item.text.length <= 1000;
    }
    const timer = data?.timer;
    if (data?.version !== 1 || !Array.isArray(data.tasks) || !Array.isArray(data.logs) ||
        !data.tasks.every(task => validId(task) && typeof task.text === 'string' && task.text.trim() &&
          task.text.length <= 1000 && typeof task.done === 'boolean' &&
          typeof task.source === 'string' && task.source.length <= 160) ||
        !data.logs.every(log => validId(log) && Object.entries(logFields).every(([field, max]) =>
          typeof log[field] === 'string' && log[field].length <= max) && log.title.trim() &&
          typeof log.updated === 'string' && Number.isFinite(Date.parse(log.updated)))) {
      throw new Error('无法识别任务或日志数据，请检查备份。');
    }
    // Earlier v1 records predate daily notes and focus tracking.
    if (data.notes === undefined) data.notes = [];
    if (!Array.isArray(data.notes) || !data.notes.every(note =>
      validId(note) && typeof note.text === 'string' && note.text.trim() && note.text.length <= 2000 &&
      typeof note.context === 'string' && note.context.length <= 1100 &&
      (note.minutes === null || (Number.isInteger(note.minutes) && note.minutes >= 1 && note.minutes <= 1440)) &&
      typeof note.created === 'string' && Number.isFinite(Date.parse(note.created)) &&
      typeof note.updated === 'string' && Number.isFinite(Date.parse(note.updated)))) {
      throw new Error('无法识别随记，请检查备份。');
    }
    if (data.sessions === undefined) data.sessions = [];
    if (!Array.isArray(data.sessions) || !data.sessions.every(item => validFocus(item) &&
          Number.isInteger(item.ms) && item.ms > 0 && item.ms <= 180 * 60000) ||
        (timer != null && !(validFocus(timer) &&
          Number.isInteger(timer.duration) && timer.duration >= 60000 && timer.duration <= 180 * 60000 &&
          Number.isInteger(timer.elapsed) && timer.elapsed >= 0 && timer.elapsed < timer.duration &&
          (timer.since === null || (Number.isSafeInteger(timer.since) && timer.since > 0))))) {
      throw new Error('无法识别专注记录，请检查备份。');
    }
    return data;
  }

  function read() {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? { version: 1, tasks: [], logs: [], sessions: [], notes: [] } : validate(JSON.parse(raw));
    } catch {
      throw new Error('读取失败，请检查当前浏览器的本地存储。');
    }
  }

  function locked(name, action) {
    return navigator.locks ? navigator.locks.request(name, action) : Promise.resolve().then(action);
  }

  function edit(change) {
    return locked(key, () => {
      const data = read();
      change(data);
      validate(data);
      try {
        localStorage.setItem(key, JSON.stringify(data));
      } catch {
        throw new Error('保存失败，请检查存储权限和剩余空间。');
      }
    });
  }

  function download(name, content) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([content], {
      type: name.endsWith('.json') ? 'application/json' : 'text/markdown;charset=utf-8'
    }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  function journalMarkdown(data) {
    const lines = ['# ' + (data.title || '科研日志'), '', data.date];
    for (const [field, label] of Object.entries({
      paperTitle: '关联文献', objective: '实验目的', setup: '环境与参数',
      results: '过程与结果', issues: '问题与排查', thoughts: '我的思考'
    })) {
      if (data[field]) lines.push('', '## ' + label, '', data[field]);
    }
    return lines.join('\n');
  }

  function setFragment(url, name, value) {
    const params = new URLSearchParams(url.hash.slice(1));
    if (value) params.set(name, value);
    else params.delete(name);
    url.hash = params.toString();
    return url;
  }

  // Keep record IDs out of HTTP requests so one cached page works for every note.
  function editorUrl(path, id, token) {
    const url = new URL(path, location.href);
    return setFragment(setFragment(url, 'id', id), 'draft', token);
  }

  function editorId() {
    const url = new URL(location.href);
    const params = new URLSearchParams(url.hash.slice(1));
    const id = params.get('id') ?? url.searchParams.get('id');
    if (url.searchParams.has('id')) {
      url.searchParams.delete('id');
      history.replaceState(history.state, '', setFragment(url, 'id', id));
    }
    return id;
  }

  // Each editing session owns a draft. The fragment survives reloads and stays local.
  function draftSession(kind, form, message) {
    const token = new URLSearchParams(location.hash.slice(1)).get('draft');
    const prefix = draftPrefix + kind + ':';
    let draftKey = token ? prefix + token : null;
    let lastWrite = null;
    let timer;
    let unsaved = false;
    let base = null;
    let stale = false;
    const discard = document.querySelector('[data-discard-draft]');
    const controls = [...form.elements].filter(input => input.name && input.type !== 'file');
    const values = () => Object.fromEntries(controls.map(input => [
      input.name, input.type === 'checkbox' ? input.checked : input.value
    ]));

    function changeFragment(token) {
      history.replaceState(history.state, '', setFragment(new URL(location.href), 'draft', token));
    }

    function warn(event) {
      event.preventDefault();
      event.returnValue = true;
    }

    function clear() {
      clearTimeout(timer);
      try {
        if (draftKey && lastWrite && localStorage.getItem(draftKey) === lastWrite) localStorage.removeItem(draftKey);
      } catch {
        // Storage access may have changed since the last autosave. Never erase
        // the contents of the editor just because an old draft could not be removed.
        message.textContent = '暂时无法移除本地草稿，请检查存储权限。';
      }
      if (draftKey) changeFragment('');
      draftKey = null;
      lastWrite = null;
      unsaved = false;
      stale = false;
      discard.hidden = true;
      window.removeEventListener('beforeunload', warn);
    }

    function flush() {
      clearTimeout(timer);
      if (!unsaved) return;
      try {
        if (!draftKey || localStorage.getItem(draftKey) !== lastWrite) {
          const newToken = crypto.randomUUID();
          draftKey = prefix + newToken;
          changeFragment(newToken);
        }
        const draft = { id: base?.id ?? null, revision: base?.updated ?? null, fields: values(), time: Date.now() };
        const raw = JSON.stringify(draft);
        localStorage.setItem(draftKey, raw);
        lastWrite = raw;
        unsaved = false;
        window.removeEventListener('beforeunload', warn);
        message.textContent = '草稿已自动保存';
      } catch {
        message.textContent = '草稿保存失败，请先在页底导出 Markdown 或复制内容。';
      }
    }

    function changed(dirty) {
      if (!dirty) {
        clear();
        return;
      }
      discard.hidden = false;
      unsaved = true;
      window.addEventListener('beforeunload', warn);
      clearTimeout(timer);
      timer = setTimeout(flush, 400);
    }

    function recoverDeleted(id) {
      if (!draftKey) return false;
      const draft = JSON.parse(localStorage.getItem(draftKey));
      if (!draft?.fields || draft.id !== id) return false;
      draft.id = null;
      draft.revision = null;
      draft.recovered = true;
      localStorage.setItem(draftKey, JSON.stringify(draft));
      history.replaceState(history.state, '', setFragment(new URL(location.href), 'id', null));
      return true;
    }

    function restore(record) {
      base = record;
      if (!draftKey) return false;
      try {
        lastWrite = localStorage.getItem(draftKey);
        const draft = JSON.parse(lastWrite);
        if (!draft || draft.id !== (record?.id ?? null)) {
          draftKey = lastWrite = null;
          return false;
        }
        for (const input of controls) {
          const value = draft.fields[input.name];
          if (input.type === 'checkbox') input.checked = value === true;
          else if (typeof value === 'string') input.value = value;
        }
        discard.hidden = false;
        if (draft.recovered) {
          message.textContent = '原记录已删除，草稿可另存为一条新记录。';
        } else if (draft.revision !== (record?.updated ?? null)) {
          stale = true;
          base = { id: record.id, updated: draft.revision };
          message.textContent = '原记录已更新。已恢复本地草稿，请先核对原记录再决定是否保存。';
        } else {
          message.textContent = '已恢复本地草稿';
        }
        return true;
      } catch {
        message.textContent = '草稿读取失败。';
        return false;
      }
    }
    discard.addEventListener('click', () => {
      if (!window.confirm('放弃这份草稿并重新载入已保存的内容吗？')) return;
      clear();
      location.reload();
    });
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
    function canSave() {
      return !stale || window.confirm('原记录在创建草稿后有过更新，确认用当前草稿替换它吗？');
    }
    return { restore, changed, clear, flush, canSave, recoverDeleted, saved(record) { clear(); base = record; } };
  }

  function showDrafts(container, path) {
    const prefix = draftPrefix + container.dataset.drafts + ':';
    const entries = [];
    try {
      for (const name of Object.keys(localStorage)) {
        if (!name.startsWith(prefix)) continue;
        try {
          const draft = JSON.parse(localStorage.getItem(name));
          if (draft?.fields && typeof draft.fields.title === 'string' && Number.isFinite(draft.time)) {
            entries.push({ name, draft });
          }
        } catch { /* One unreadable draft must not hide the others. */ }
      }
    } catch { return; }
    container.hidden = !entries.length;
    container.replaceChildren();
    for (const { name, draft } of entries.sort((a, b) => b.draft.time - a.draft.time)) {
      const url = editorUrl(path, draft.id, name.slice(prefix.length));
      const link = document.createElement('a');
      link.href = url.href;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = '继续草稿 · ' + (draft.fields.title.trim() || '未命名') + ' · ' +
        new Date(draft.time).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      container.append(link);
    }
  }

  window.studyRecords = {
    key, draftPrefix, isDate, read, edit, locked, validate, download, journalMarkdown,
    editorUrl, editorId, draftSession, showDrafts
  };
})();
