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
    if (data?.version !== 1 || !Array.isArray(data.tasks) || !Array.isArray(data.logs) ||
        !data.tasks.every(task => validId(task) && typeof task.text === 'string' && task.text.trim() &&
          task.text.length <= 1000 && typeof task.done === 'boolean' &&
          typeof task.source === 'string' && task.source.length <= 160) ||
        !data.logs.every(log => validId(log) && Object.entries(logFields).every(([field, max]) =>
          typeof log[field] === 'string' && log[field].length <= max) && log.title.trim() &&
          typeof log.updated === 'string' && Number.isFinite(Date.parse(log.updated)))) {
      throw new Error('无法识别任务或日志数据，请检查备份。');
    }
    return data;
  }

  function read() {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? { version: 1, tasks: [], logs: [] } : validate(JSON.parse(raw));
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

  function editorUrl(path, id) {
    const url = new URL(path, location.href);
    if (id !== null) url.searchParams.set('id', id);
    return url;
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

    function changeFragment(fragment) {
      const url = new URL(location.href);
      url.hash = fragment;
      history.replaceState(history.state, '', url);
    }

    function warn(event) {
      event.preventDefault();
      event.returnValue = true;
    }

    function clear() {
      clearTimeout(timer);
      if (draftKey && lastWrite && localStorage.getItem(draftKey) === lastWrite) localStorage.removeItem(draftKey);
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
          changeFragment('draft=' + newToken);
        }
        const draft = { id: base?.id ?? null, revision: base?.updated ?? null, fields: values(), time: Date.now() };
        const raw = JSON.stringify(draft);
        localStorage.setItem(draftKey, raw);
        lastWrite = raw;
        unsaved = false;
        window.removeEventListener('beforeunload', warn);
        message.textContent = '草稿已自动保存';
      } catch {
        message.textContent = '草稿保存失败，请先复制内容或手动保存。';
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
      const url = new URL(location.href);
      url.searchParams.delete('id');
      history.replaceState(history.state, '', url);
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
        const draft = JSON.parse(localStorage.getItem(name));
        if (draft?.fields && typeof draft.fields.title === 'string') entries.push({ name, draft });
      }
    } catch { return; }
    container.hidden = !entries.length;
    container.replaceChildren();
    for (const { name, draft } of entries.sort((a, b) => b.draft.time - a.draft.time)) {
      const url = editorUrl(path, draft.id);
      url.hash = 'draft=' + name.slice(prefix.length);
      const link = document.createElement('a');
      link.href = url.href;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = '继续草稿 · ' + (draft.fields.title.trim() || '未命名') + ' · ' +
        new Date(draft.time).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      container.append(link);
    }
  }

  window.studyRecords = { key, draftPrefix, read, edit, locked, validate, download, editorUrl, draftSession, showDrafts };
})();
