(() => {
  'use strict';

  const view = document.querySelector('#literature');
  if (!view) return;
  const shell = document.querySelector('[data-window-shell]');
  const plan = document.querySelector('#weekly-plan');
  const nav = document.querySelector('[data-window-views]');
  const storageKey = 'career-window:literature:v1';
  const labels = { queued: '待读', reading: '在读', finished: '已读' };
  const limits = { title: 500, citation: 300, tags: 300, source: 2048, position: 200, summary: 12000, thoughts: 12000, next: 4000 };
  const form = view.querySelector('[data-literature-form]');
  const editor = view.querySelector('[data-literature-editor]');
  const list = view.querySelector('[data-literature-list]');
  const search = view.querySelector('#literature-search');
  const listMessage = view.querySelector('[data-literature-list-message]');
  const editorMessage = view.querySelector('[data-literature-editor-message]');
  const emptyMessage = view.querySelector('[data-literature-empty]');
  const storageMessage = '无法读取本地文献库。请检查浏览器存储设置，原有数据会保留。';
  const conflictMessage = '这篇文献已在其他窗口更改。请先复制当前修改，再重新打开该文献。';
  const fields = Object.keys(limits).concat('status');
  let papers = [];
  let selected = null;
  let baseline = null;
  let filter = 'all';
  let writing = false;
  let dirty = false;

  function parseSource(value) {
    if (!value) return null;
    let doi = value.replace(/^doi:\s*/i, '');
    if (/^10\.\d{4,9}\/\S+$/i.test(doi)) {
      return { href: 'https://doi.org/' + encodeURIComponent(doi).replaceAll('%2F', '/'), key: 'doi:' + doi.toLowerCase() };
    }
    try {
      const url = new URL(value);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
      if (['doi.org', 'dx.doi.org'].includes(url.hostname)) {
        doi = decodeURIComponent(url.pathname.slice(1));
        return /^10\.\d{4,9}\/\S+$/i.test(doi) ? parseSource(doi) : null;
      }
      const href = url.href;
      url.hash = '';
      return { href, key: url.href };
    } catch {
      return null;
    }
  }

  function parseLibrary(raw) {
    if (raw === null) return [];
    const data = JSON.parse(raw);
    if (data?.version !== 1 || !Array.isArray(data.papers)) throw new Error('Invalid library');
    const ids = new Set();
    for (const paper of data.papers) {
      if (!paper || typeof paper.id !== 'string' || !paper.id || paper.id.length > 80 || ids.has(paper.id) ||
          !Object.hasOwn(labels, paper.status) ||
          !Object.entries(limits).every(([name, max]) => typeof paper[name] === 'string' && paper[name].length <= max) ||
          !paper.title.trim() || (paper.source && !parseSource(paper.source)) ||
          typeof paper.updated !== 'string' || !Number.isFinite(Date.parse(paper.updated)) ||
          typeof paper.finished !== 'string' || (paper.finished && !/^\d{4}-\d{2}-\d{2}$/.test(paper.finished))) {
        throw new Error('Invalid paper');
      }
      ids.add(paper.id);
    }
    return data.papers;
  }

  function readLibrary() {
    return parseLibrary(localStorage.getItem(storageKey));
  }

  function writeLibrary(change) {
    const commit = () => {
      let latest;
      try {
        latest = readLibrary();
      } catch {
        throw new Error(storageMessage);
      }
      const next = change(latest);
      if (next !== latest) {
        try {
          localStorage.setItem(storageKey, JSON.stringify({ version: 1, papers: next }));
        } catch {
          throw new Error('浏览器未能保存。请检查可用空间和本地存储设置后重试。');
        }
      }
      papers = next;
    };
    return navigator.locks ? navigator.locks.request(storageKey, commit) : Promise.resolve().then(commit);
  }

  function readDraft() {
    return Object.fromEntries(fields.map(name => [name, form.elements.namedItem(name).value.trim()]));
  }

  function draftSignature(data) {
    return JSON.stringify(fields.map(name => data[name]));
  }

  function warnBeforeLeaving(event) {
    event.preventDefault();
    event.returnValue = true;
  }

  function updateDirty() {
    dirty = baseline !== null && draftSignature(readDraft()) !== baseline;
    if (dirty) window.addEventListener('beforeunload', warnBeforeLeaving);
    else window.removeEventListener('beforeunload', warnBeforeLeaving);
  }

  function renderList() {
    for (const button of view.querySelectorAll('[data-literature-filter]')) {
      const status = button.dataset.literatureFilter;
      button.setAttribute('aria-pressed', String(filter === status));
      button.querySelector('span').textContent = status === 'all' ? papers.length : papers.filter(paper => paper.status === status).length;
    }
    const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const results = papers.filter(paper => {
      if (filter !== 'all' && paper.status !== filter) return false;
      const haystack = fields.map(name => paper[name]).join('\n').toLowerCase();
      return terms.every(term => haystack.includes(term));
    }).sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.paperId : null;
    list.replaceChildren();
    for (const paper of results) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      const title = document.createElement('strong');
      const meta = document.createElement('span');
      button.type = 'button';
      button.dataset.paperId = paper.id;
      if (selected?.id === paper.id) button.setAttribute('aria-current', 'true');
      title.textContent = paper.title;
      meta.textContent = [labels[paper.status], paper.citation, paper.tags, paper.position].filter(Boolean).join(' · ');
      button.append(title, meta);
      item.append(button);
      list.append(item);
    }
    emptyMessage.hidden = results.length > 0;
    emptyMessage.textContent = papers.length
      ? '没有符合当前筛选条件的文献。'
      : '还没有文献。点「记一篇」添加第一篇。';
    if (focused) (Array.from(list.querySelectorAll('button')).find(button => button.dataset.paperId === focused) || search).focus();
  }

  function showSavedDetails() {
    const sourceRow = view.querySelector('[data-literature-source]');
    const sourceLink = sourceRow.querySelector('a');
    const source = parseSource(selected?.source);
    const finished = selected?.finished;
    sourceRow.hidden = !source && !finished;
    sourceLink.hidden = !source;
    if (source) sourceLink.href = source.href;
    else sourceLink.removeAttribute('href');
    sourceRow.querySelector('[data-literature-finished]').textContent = finished ? '读完于 ' + finished : '';
    view.querySelector('[data-literature-markdown]').hidden = !selected;
    view.querySelector('[data-literature-delete]').hidden = !selected;
  }

  function openEditor(paper, focus = true) {
    selected = paper;
    form.reset();
    form.elements.namedItem('title').setCustomValidity('');
    form.elements.namedItem('source').setCustomValidity('');
    if (paper) {
      for (const name of fields) form.elements.namedItem(name).value = paper[name];
    }
    baseline = draftSignature(readDraft());
    updateDirty();
    view.toggleAttribute('data-literature-editing', true);
    view.querySelector('[data-literature-prompt]').hidden = true;
    view.querySelector('[data-literature-editor-title]').textContent = paper ? '文献笔记' : '记录文献';
    editor.hidden = false;
    editorMessage.textContent = '';
    showSavedDetails();
    renderList();
    if (focus) {
      editor.scrollIntoView({ block: 'nearest' });
      form.elements.namedItem('title').focus({ preventScroll: true });
    }
  }

  function closeEditor() {
    const id = selected?.id;
    selected = null;
    baseline = null;
    updateDirty();
    view.removeAttribute('data-literature-editing');
    editor.hidden = true;
    view.querySelector('[data-literature-prompt]').hidden = false;
    renderList();
    const button = Array.from(list.querySelectorAll('button')).find(item => item.dataset.paperId === id);
    (button || view.querySelector('[data-literature-add]')).focus();
  }

  function canSwitchEditor() {
    return !writing && (!dirty || window.confirm('当前修改尚未保存。放弃这些修改吗？'));
  }

  function switchView() {
    const active = location.hash === '#literature';
    const changed = active !== !view.hidden;
    view.hidden = !active;
    plan.hidden = active;
    shell.toggleAttribute('data-literature-active', active);
    for (const link of nav.querySelectorAll('a')) {
      if (link.hash === (active ? '#literature' : '#weekly-plan')) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    if (changed) window.scrollTo(0, 0);
  }

  function refreshLibrary() {
    try {
      papers = readLibrary();
    } catch {
      listMessage.textContent = storageMessage;
    }
    renderList();
  }

  function download(name, body, type) {
    const url = URL.createObjectURL(new Blob([body], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function ensureCurrent(latest, paper) {
    if (!paper) return;
    const current = latest.find(entry => entry.id === paper.id);
    if (JSON.stringify(current) !== JSON.stringify(paper)) throw new Error(conflictMessage);
  }

  function sourceKey(paper) {
    return parseSource(paper.source)?.key;
  }

  view.querySelector('[data-literature-add]').addEventListener('click', () => {
    if (canSwitchEditor()) openEditor(null);
  });
  view.querySelector('[data-literature-close]').addEventListener('click', () => {
    if (canSwitchEditor()) closeEditor();
  });
  list.addEventListener('click', event => {
    const id = event.target.closest('button')?.dataset.paperId;
    if (id && id !== selected?.id && canSwitchEditor()) openEditor(papers.find(paper => paper.id === id));
  });
  search.addEventListener('input', renderList);
  for (const button of view.querySelectorAll('[data-literature-filter]')) {
    button.addEventListener('click', () => {
      filter = button.dataset.literatureFilter;
      renderList();
    });
  }

  form.addEventListener('input', () => {
    form.elements.namedItem('title').setCustomValidity('');
    form.elements.namedItem('source').setCustomValidity('');
    editorMessage.textContent = '';
    updateDirty();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (writing) return;
    const draft = readDraft();
    const invalidField = !draft.title ? 'title' : draft.source && !parseSource(draft.source) ? 'source' : null;
    if (invalidField) {
      const input = form.elements.namedItem(invalidField);
      input.setCustomValidity(invalidField === 'title' ? '请输入文献标题。' : '请输入 DOI 或完整的 HTTP(S) 链接。');
      input.reportValidity();
      return;
    }
    const id = selected?.id || (crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16)).join('-'));
    const finished = draft.status === 'finished' ? selected?.finished || window.careerCalendar.shanghaiDate() : '';
    const saved = { id, ...draft, finished, updated: new Date().toISOString() };
    const key = sourceKey(saved);
    writing = true;
    try {
      await writeLibrary(latest => {
        ensureCurrent(latest, selected);
        if (key && latest.some(paper => paper.id !== id && sourceKey(paper) === key)) {
          throw new Error('文献库中已有这个 DOI 或原文链接。');
        }
        return [...latest.filter(paper => paper.id !== id), saved];
      });
      selected = saved;
      baseline = draftSignature(saved);
      updateDirty();
      showSavedDetails();
      view.querySelector('[data-literature-editor-title]').textContent = '文献笔记';
      listMessage.textContent = '';
      editorMessage.textContent = '已保存到当前浏览器。';
      renderList();
    } catch (error) {
      editorMessage.textContent = error.message;
    } finally {
      writing = false;
    }
  });

  view.querySelector('[data-literature-delete]').addEventListener('click', async () => {
    if (!selected || writing || !window.confirm('删除《' + selected.title + '》及其笔记吗？')) return;
    writing = true;
    try {
      await writeLibrary(latest => {
        ensureCurrent(latest, selected);
        return latest.filter(paper => paper.id !== selected.id);
      });
      closeEditor();
      listMessage.textContent = '文献已删除。';
    } catch (error) {
      editorMessage.textContent = error.message;
    } finally {
      writing = false;
    }
  });

  view.querySelector('[data-literature-markdown]').addEventListener('click', () => {
    if (!selected) return;
    if (dirty) {
      editorMessage.textContent = '请保存修改后再导出。';
      return;
    }
    const { title, citation, tags, status, position, source, finished, summary, thoughts, next } = selected;
    const lines = ['# ' + title, '', '- 阅读状态：' + labels[status]];
    if (citation) lines.push('- 作者与年份：' + citation);
    if (tags) lines.push('- 标签：' + tags);
    if (source) lines.push('- 原文：<' + parseSource(source).href + '>');
    if (position) lines.push('- 上次读到：' + position);
    if (finished) lines.push('- 读完于：' + finished);
    for (const [heading, content] of [['内容总结', summary], ['我的思考', thoughts], ['下一步', next]]) {
      if (content) lines.push('', '## ' + heading, '', content);
    }
    download('文献笔记.md', lines.join('\n') + '\n', 'text/markdown;charset=utf-8');
    editorMessage.textContent = '已导出文献笔记。';
  });

  view.querySelector('[data-literature-backup]').addEventListener('click', () => {
    refreshLibrary();
    if (!papers.length) {
      if (listMessage.textContent !== storageMessage) listMessage.textContent = '文献库为空。';
      return;
    }
    const date = window.careerCalendar.shanghaiDate();
    download('文献备份-' + date + '.json', JSON.stringify({ version: 1, papers }), 'application/json');
    listMessage.textContent = '已下载 ' + papers.length + ' 篇文献的备份。';
  });
  const fileInput = view.querySelector('[data-literature-file]');
  view.querySelector('[data-literature-import]').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    let imported;
    try {
      if (file.size > 16 * 1024 * 1024) throw new Error('Backup too large');
      imported = parseLibrary(await file.text());
    } catch {
      listMessage.textContent = '无法导入。请选择由文献库下载的 JSON 备份。';
      return;
    }
    let added = 0;
    try {
      await writeLibrary(latest => {
        const ids = new Set(latest.map(paper => paper.id));
        const keys = new Set(latest.map(sourceKey).filter(Boolean));
        const next = [...latest];
        for (const paper of imported) {
          const key = sourceKey(paper);
          if (ids.has(paper.id) || (key && keys.has(key))) continue;
          next.push(paper);
          ids.add(paper.id);
          if (key) keys.add(key);
        }
        added = next.length - latest.length;
        return added ? next : latest;
      });
      listMessage.textContent = '已导入 ' + added + ' 篇，跳过 ' + (imported.length - added) + ' 篇重复文献。';
      if (added) {
        filter = 'all';
        search.value = '';
      }
      renderList();
    } catch (error) {
      listMessage.textContent = error.message;
    }
  });

  window.addEventListener('storage', event => {
    if (event.key !== storageKey && event.key !== null) return;
    refreshLibrary();
    if (!selected || dirty || writing) return;
    const latest = papers.find(paper => paper.id === selected.id);
    if (!latest) closeEditor();
    else if (JSON.stringify(latest) !== JSON.stringify(selected)) openEditor(latest, false);
  });
  window.addEventListener('hashchange', switchView);
  nav.hidden = false;
  refreshLibrary();
  switchView();
})();
