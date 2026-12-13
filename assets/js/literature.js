(() => {
  'use strict';

  const storageKey = 'career-window:literature:v1';
  const labels = { queued: '待读', reading: '在读', finished: '已读' };
  const limits = { title: 500, citation: 300, tags: 300, source: 2048, position: 200, summary: 12000, thoughts: 12000 };
  const fields = Object.keys(limits).concat('status');
  const storageMessage = '无法读取本地文献库。请检查浏览器存储设置，原有数据会保留。';
  const conflictMessage = '这篇文献已在其他窗口更改。请先复制当前修改，再重新打开该文献。';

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
          !Object.hasOwn(labels, paper.status) || (paper.starred !== undefined && typeof paper.starred !== 'boolean') ||
          !Object.entries(limits).every(([name, max]) => typeof paper[name] === 'string' && paper[name].length <= max) ||
          typeof paper.next !== 'string' || paper.next.length > 4000 ||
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
    try {
      return parseLibrary(localStorage.getItem(storageKey));
    } catch {
      throw new Error(storageMessage);
    }
  }

  function writeLibrary(change) {
    const commit = () => {
      const latest = readLibrary();
      const next = change(latest);
      if (next !== latest) {
        try {
          localStorage.setItem(storageKey, JSON.stringify({ version: 1, papers: next }));
        } catch {
          throw new Error('浏览器未能保存。请检查可用空间和本地存储设置后重试。');
        }
      }
      return next;
    };
    return navigator.locks ? navigator.locks.request(storageKey, commit) : Promise.resolve().then(commit);
  }

  function sourceKey(paper) {
    return parseSource(paper.source)?.key;
  }

  function watchLibrary(refresh) {
    window.addEventListener('storage', event => {
      if (event.key === storageKey || event.key === null) refresh();
    });
    window.addEventListener('pageshow', event => {
      if (event.persisted) refresh();
    });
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

  function initLibrary(view) {
    const stars = view.querySelector('[data-only-stars]');
    const addLink = view.querySelector('[data-literature-add]');
    const list = view.querySelector('[data-literature-list]');
    const search = view.querySelector('#literature-search');
    const message = view.querySelector('[data-literature-list-message]');
    const emptyMessage = view.querySelector('[data-literature-empty]');
    const filters = view.querySelectorAll('[data-literature-filter]');
    const fileInput = view.querySelector('[data-literature-file]');
    let papers = [];
    let filter = 'all';

    function render() {
      for (const button of filters) {
        const status = button.dataset.literatureFilter;
        button.setAttribute('aria-pressed', String(filter === status));
        button.querySelector('span').textContent = status === 'all' ? papers.length : papers.filter(paper => paper.status === status).length;
      }
      const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const results = papers.filter(paper => {
        if (stars.checked && !paper.starred) return false;
        if (filter !== 'all' && paper.status !== filter) return false;
        const haystack = fields.map(name => paper[name]).join('\n').toLowerCase();
        return terms.every(term => haystack.includes(term));
      }).sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
      const focused = list.contains(document.activeElement) ? document.activeElement.dataset.paperId : null;
      let nextFocus;
      list.replaceChildren();
      for (const paper of results) {
        const item = document.createElement('li');
        const link = document.createElement('a');
        const title = document.createElement('strong');
        const meta = document.createElement('span');
        const url = new URL(addLink.href);
        url.searchParams.set('id', paper.id);
        link.href = url.href;
        link.target = addLink.target;
        link.rel = addLink.rel;
        link.dataset.paperId = paper.id;
        if (focused === paper.id) nextFocus = link;
        title.textContent = (paper.starred ? '★ ' : '') + paper.title;
        meta.textContent = [labels[paper.status], paper.citation, paper.tags, paper.position].filter(Boolean).join(' · ');
        link.append(title, meta);
        item.append(link);
        list.append(item);
      }
      emptyMessage.hidden = results.length > 0;
      emptyMessage.textContent = papers.length
        ? '没有符合当前筛选条件的文献。'
        : '还没有文献。点「记一篇」添加第一篇。';
      if (focused) (nextFocus || search).focus({ preventScroll: true });
    }

    function refresh() {
      window.studyRecords.showDrafts(view.querySelector('[data-drafts]'), addLink.href);
      try {
        papers = readLibrary();
        if (message.textContent === storageMessage) message.textContent = '';
      } catch (error) {
        message.textContent = error.message;
      }
      render();
    }

    stars.addEventListener('change', render);
    search.addEventListener('input', render);
    for (const button of filters) {
      button.addEventListener('click', () => {
        filter = button.dataset.literatureFilter;
        render();
      });
    }

    view.querySelector('[data-literature-backup]').addEventListener('click', () => {
      refresh();
      if (!papers.length) {
        if (message.textContent !== storageMessage) message.textContent = '文献库为空。';
        return;
      }
      const date = window.careerCalendar.shanghaiDate();
      download('文献备份-' + date + '.json', JSON.stringify({ version: 1, papers }), 'application/json');
      message.textContent = '已下载 ' + papers.length + ' 篇文献的备份。';
    });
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
        message.textContent = '无法导入。请选择由文献库下载的 JSON 备份。';
        return;
      }
      let added = 0;
      try {
        papers = await writeLibrary(latest => {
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
        message.textContent = '已导入 ' + added + ' 篇，跳过 ' + (imported.length - added) + ' 篇重复文献。';
        if (added) {
          filter = 'all';
          stars.checked = false;
          search.value = '';
          window.dispatchEvent(new Event('library-imported'));
        }
        render();
      } catch (error) {
        message.textContent = error.message;
      }
    });
    watchLibrary(refresh);
    window.addEventListener('storage', event => {
      if (event.key?.startsWith(window.studyRecords.draftPrefix + 'paper:')) {
        window.studyRecords.showDrafts(view.querySelector('[data-drafts]'), addLink.href);
      }
    });
    refresh();
  }

  function initEditor(view) {
    const form = view.querySelector('[data-literature-form]');
    const message = view.querySelector('[data-literature-editor-message]');
    const heading = view.querySelector('[data-literature-editor-title]');
    const save = view.querySelector('[data-literature-save]');
    const exportButton = view.querySelector('[data-literature-markdown]');
    const deleteButton = view.querySelector('[data-literature-delete]');
    const back = view.querySelector('[data-literature-close]');
    const drafts = window.studyRecords.draftSession('paper', form, message);
    const star = form.elements.namedItem('starred');
    let id = new URLSearchParams(location.search).get('id');
    let selected = null;
    let baseline;
    let writing = false;
    let dirty = false;

    function readDraft() {
      const draft = Object.fromEntries(fields.map(name => [name, form.elements.namedItem(name).value.trim()]));
      return { ...draft, starred: star.checked };
    }

    function signature(data) {
      return JSON.stringify([...fields.map(name => data[name]), data.starred]);
    }

    function updateDirty() {
      dirty = signature(readDraft()) !== baseline;
    }

    function showSavedDetails() {
      const row = view.querySelector('[data-literature-source]');
      const link = row.querySelector('a');
      const source = parseSource(selected?.source);
      row.hidden = !source && !selected?.finished;
      link.hidden = !source;
      if (source) link.href = source.href;
      else link.removeAttribute('href');
      row.querySelector('[data-literature-finished]').textContent = selected?.finished ? '读完于 ' + selected.finished : '';
      heading.textContent = selected ? '文献笔记' : '记录文献';
      exportButton.hidden = !selected;
      deleteButton.hidden = !selected;
    }

    function ensureCurrent(latest) {
      if (!selected) return;
      const current = latest.find(paper => paper.id === selected.id);
      if (JSON.stringify(current) !== JSON.stringify(selected)) throw new Error(conflictMessage);
    }

    function refresh() {
      if (dirty || writing) return;
      try {
        let paper = id === null ? null : readLibrary().find(entry => entry.id === id);
        if (id !== null && !paper) {
          if (!drafts.recoverDeleted(id)) throw new Error('当前浏览器里找不到这篇文献，请返回文献库。');
          id = null;
          paper = null;
        }
        if (!form.hidden && JSON.stringify(paper) === JSON.stringify(selected)) return;
        selected = paper;
        form.reset();
        for (const name of fields) {
          const input = form.elements.namedItem(name);
          input.setCustomValidity('');
          if (paper) input.value = paper[name];
        }
        star.checked = paper?.starred === true;
        baseline = signature(readDraft());
        showSavedDetails();
        form.hidden = false;
        save.hidden = false;
        message.textContent = '';
        if (drafts.restore(paper)) updateDirty();
      } catch (error) {
        form.hidden = true;
        save.hidden = true;
        message.textContent = error.message;
      }
    }

    form.addEventListener('input', () => {
      form.elements.namedItem('title').setCustomValidity('');
      form.elements.namedItem('source').setCustomValidity('');
      message.textContent = '';
      updateDirty();
      drafts.changed(dirty);
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (writing || !drafts.canSave()) return;
      drafts.flush();
      const draft = readDraft();
      const invalidField = !draft.title ? 'title' : draft.source && !parseSource(draft.source) ? 'source' : null;
      if (invalidField) {
        const input = form.elements.namedItem(invalidField);
        const details = input.closest('details');
        if (details) details.open = true;
        input.setCustomValidity(invalidField === 'title' ? '请输入文献标题。' : '请输入 DOI 或完整的 HTTP(S) 链接。');
        input.reportValidity();
        return;
      }
      const paperId = selected?.id || (crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16)).join('-'));
      const finished = draft.status === 'finished' ? selected?.finished || window.careerCalendar.shanghaiDate() : '';
      // Keep older notes and backups compatible after retiring the next-step field.
      const saved = { id: paperId, ...draft, next: selected?.next ?? '', finished, updated: new Date().toISOString() };
      const key = sourceKey(saved);
      writing = true;
      try {
        await writeLibrary(latest => {
          ensureCurrent(latest);
          if (key && latest.some(paper => paper.id !== paperId && sourceKey(paper) === key)) {
            throw new Error('文献库中已有这个 DOI 或原文链接。');
          }
          return [...latest.filter(paper => paper.id !== paperId), saved];
        });
        selected = saved;
        baseline = signature(saved);
        updateDirty();
        drafts.saved(saved);
        if (id === null) {
          id = paperId;
          const url = new URL(location.href);
          url.searchParams.set('id', id);
          history.replaceState(history.state, '', url.href);
        }
        showSavedDetails();
        if (dirty) drafts.changed(true);
        message.textContent = dirty ? '有新修改，正在保存草稿。' : '已保存到当前浏览器。';
      } catch (error) {
        message.textContent = error.message;
      } finally {
        writing = false;
      }
    });

    deleteButton.addEventListener('click', async () => {
      if (!selected || writing || !window.confirm('删除《' + selected.title + '》及其笔记吗？')) return;
      writing = true;
      try {
        await writeLibrary(latest => {
          ensureCurrent(latest);
          return latest.filter(paper => paper.id !== selected.id);
        });
        drafts.clear();
        location.replace(back.href);
      } catch (error) {
        message.textContent = error.message;
        writing = false;
      }
    });

    exportButton.addEventListener('click', () => {
      if (!selected) return;
      if (dirty) {
        message.textContent = '请保存修改后再导出。';
        return;
      }
      const { title, citation, tags, status, position, source, finished, summary, thoughts } = selected;
      const lines = ['# ' + title, '', '- 阅读状态：' + labels[status]];
      if (citation) lines.push('- 作者与年份：' + citation);
      if (tags) lines.push('- 标签：' + tags);
      if (source) lines.push('- 原文：<' + parseSource(source).href + '>');
      if (position) lines.push('- 上次读到：' + position);
      if (finished) lines.push('- 读完于：' + finished);
      for (const [label, content] of [['内容总结', summary], ['我的思考', thoughts]]) {
        if (content) lines.push('', '## ' + label, '', content);
      }
      download('文献笔记.md', lines.join('\n') + '\n', 'text/markdown;charset=utf-8');
      message.textContent = '已导出文献笔记。';
    });
    watchLibrary(refresh);
    refresh();
  }

  window.paperLibrary = { read: readLibrary, key: storageKey, parse: parseLibrary, sourceKey };
  const library = document.querySelector('#literature');
  const editor = document.querySelector('[data-literature-editor-page]');
  if (library) initLibrary(library);
  if (editor) initEditor(editor);
})();
