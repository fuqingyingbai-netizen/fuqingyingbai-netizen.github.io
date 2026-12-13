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
          typeof paper.finished !== 'string' || (paper.finished && !window.studyRecords.isDate(paper.finished))) {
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
        const raw = JSON.stringify({ version: 1, papers: next });
        // A malformed draft must never make the entire saved library unreadable.
        try {
          parseLibrary(raw);
        } catch {
          throw new Error('无法保存这篇文献，请检查日期和各项内容长度。原文献库已保留。');
        }
        try {
          localStorage.setItem(storageKey, raw);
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

  function markdown(paper) {
    const { title, citation, tags, status, position, source, finished, summary, thoughts } = paper;
    const lines = ['# ' + title, '', '- 阅读状态：' + labels[status]];
    if (citation) lines.push('- 作者与年份：' + citation);
    if (tags) lines.push('- 标签：' + tags);
    if (source) {
      const url = parseSource(source);
      lines.push('- 原文：' + (url ? '<' + url.href + '>' : source));
    }
    if (position) lines.push('- 上次读到：' + position);
    if (finished) lines.push('- 读完于：' + finished);
    for (const [label, content] of [['内容总结', summary], ['我的思考', thoughts]]) {
      if (content) lines.push('', '## ' + label, '', content);
    }
    return lines.join('\n') + '\n';
  }

  function tagsOf(paper) {
    return [...new Set(paper.tags.split(/[,，、;；\n]/).map(tag => tag.trim()).filter(Boolean))];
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
    const tag = view.querySelector('[data-tag-filter]');
    const order = view.querySelector('[data-paper-sort]');
    const more = view.querySelector('[data-paper-more]');
    const exportPapers = view.querySelector('[data-export-papers]');
    const comparison = window.studyComparison(view, addLink.href, render, markdown);
    const size = 24;
    let papers = [];
    let index = new Map();
    let results = [];
    let limit = size;
    let filter = 'all';

    function buildIndex() {
      const options = new Map();
      const selected = tag.value;
      index = new Map();
      for (const paper of papers) {
        const tags = tagsOf(paper);
        for (const label of tags) options.set(label.toLowerCase(), label);
        index.set(paper.id, {
          tags,
          text: [...fields.map(name => paper[name]), labels[paper.status], paper.finished].join('\n').toLowerCase()
        });
      }
      tag.replaceChildren(new Option('全部标签', ''));
      for (const [id, label] of [...options].sort((a, b) => a[1].localeCompare(b[1], 'zh-CN'))) {
        tag.add(new Option(label, id));
      }
      if (options.has(selected)) tag.value = selected;
      tag.hidden = !options.size;
    }

    function paperCard(paper) {
      const item = document.createElement('li');
      const link = comparison.cardFor(paper);
      link.dataset.paperId = paper.id;
      link.dataset.state = paper.status;
      function part(name, text, className) {
        const node = document.createElement(name);
        if (className) node.className = className;
        node.textContent = text;
        link.append(node);
      }
      const position = paper.status === 'finished' ? paper.finished : paper.position;
      part('span', [labels[paper.status], position].filter(Boolean).join(' · '), 'paper-state');
      part('strong', (paper.starred ? '★ ' : '') + paper.title);
      if (paper.citation) part('small', paper.citation);
      if (paper.thoughts || paper.summary) part('span', (paper.thoughts || paper.summary).slice(0, 180), 'paper-snippet');
      const tags = index.get(paper.id).tags;
      if (tags.length) {
        const row = document.createElement('span');
        row.className = 'paper-tags';
        for (const label of tags.slice(0, 4)) {
          const badge = document.createElement('span');
          badge.textContent = label;
          row.append(badge);
        }
        link.append(row);
      }
      item.append(link);
      return item;
    }

    function showPage() {
      const start = list.childElementCount;
      list.append(...results.slice(start, limit).map(paperCard));
      more.hidden = results.length <= limit;
      more.textContent = '显示更多 · 还有 ' + Math.max(0, results.length - limit) + ' 篇';
    }

    function render() {
      for (const button of filters) {
        const status = button.dataset.literatureFilter;
        button.setAttribute('aria-pressed', String(filter === status));
        button.querySelector('span').textContent = status === 'all' ? papers.length : papers.filter(paper => paper.status === status).length;
      }
      const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      results = papers.filter(paper => {
        if (stars.checked && !paper.starred) return false;
        if (filter !== 'all' && paper.status !== filter) return false;
        const item = index.get(paper.id);
        if (tag.value && !item.tags.some(label => label.toLowerCase() === tag.value)) return false;
        return terms.every(term => item.text.includes(term));
      }).sort((a, b) => {
        if (order.value === 'title') return a.title.localeCompare(b.title, 'zh-CN', { numeric: true });
        if (order.value === 'finished' && a.finished !== b.finished) return b.finished.localeCompare(a.finished);
        return Date.parse(b.updated) - Date.parse(a.updated);
      });
      const focused = list.contains(document.activeElement) ? document.activeElement.dataset.paperId : null;
      list.replaceChildren();
      comparison.sync(papers);
      showPage();
      comparison.showSelection();
      const filtered = filter !== 'all' || terms.length || stars.checked || tag.value;
      view.querySelector('.shelf-results').hidden = !filtered;
      view.querySelector('[data-result-count]').textContent = '符合条件的文献有 ' + results.length + ' 篇';
      exportPapers.hidden = !results.length;
      exportPapers.textContent = filtered ? '导出筛选结果（' + results.length + ' 篇）' : '导出笔记合集';
      emptyMessage.hidden = results.length > 0;
      emptyMessage.textContent = papers.length
        ? '没有符合当前筛选条件的文献。'
        : '还没有文献。点「记一篇」添加第一篇。';
      if (focused) {
        const match = [...list.querySelectorAll('[data-paper-id]')].find(link => link.dataset.paperId === focused);
        (match || search).focus({ preventScroll: true });
      }
    }

    function refresh() {
      window.studyRecords.showDrafts(view.querySelector('[data-drafts]'), addLink.href);
      try {
        papers = readLibrary();
        buildIndex();
        if (message.textContent === storageMessage) message.textContent = '';
      } catch (error) {
        message.textContent = error.message;
      }
      render();
    }

    function filterChanged() {
      limit = size;
      render();
    }
    function resetFilters() {
      filter = 'all';
      stars.checked = false;
      search.value = tag.value = '';
      filterChanged();
    }
    view.querySelector('[data-reset-filters]').addEventListener('click', () => { resetFilters(); search.focus(); });
    more.addEventListener('click', () => {
      const start = list.childElementCount;
      limit += size;
      showPage();
      comparison.showSelection();
      list.children[start]?.firstElementChild.focus();
    });
    exportPapers.addEventListener('click', () => {
      refresh();
      if (!results.length || message.textContent === storageMessage) return;
      window.studyRecords.download('文献笔记合集-' + window.careerCalendar.shanghaiDate() + '.md',
        results.map(markdown).join('\n---\n\n'));
      message.textContent = '已导出 ' + results.length + ' 篇已保存的笔记。';
    });
    for (const control of [stars, tag, order]) control.addEventListener('change', filterChanged);
    search.addEventListener('input', filterChanged);
    for (const button of filters) {
      button.addEventListener('click', () => {
        filter = button.dataset.literatureFilter;
        filterChanged();
      });
    }

    view.querySelector('[data-literature-backup]').addEventListener('click', () => {
      refresh();
      if (message.textContent === storageMessage) return;
      if (!papers.length) {
        if (message.textContent !== storageMessage) message.textContent = '文献库为空。';
        return;
      }
      const date = window.careerCalendar.shanghaiDate();
      window.studyRecords.download('文献备份-' + date + '.json', JSON.stringify({ version: 1, papers }));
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
          buildIndex();
          resetFilters();
          window.dispatchEvent(new Event('library-imported'));
        }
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
    const status = form.elements.namedItem('status');
    const finishDate = form.elements.namedItem('finished');
    const journal = view.querySelector('[data-paper-journal]');
    const newLog = view.querySelector('[data-new-linked-log]');
    const logPath = newLog.href;
    let id = window.studyRecords.editorId();
    let selected = null;
    let baseline;
    let writing = false;
    let dirty = false;

    function readDraft() {
      const draft = Object.fromEntries(fields.map(name => [name, form.elements.namedItem(name).value.trim()]));
      return { ...draft, starred: star.checked, finished: status.value === 'finished' ? finishDate.value : '' };
    }

    function signature(data) {
      return JSON.stringify([...fields.map(name => data[name]), data.starred, data.finished]);
    }

    function updateDirty() {
      dirty = signature(readDraft()) !== baseline;
    }

    function showProgress() {
      const done = status.value === 'finished';
      view.querySelector('[data-position]').hidden = done;
      view.querySelector('[data-finish-date]').hidden = !done;
      finishDate.disabled = !done;
      if (done && !finishDate.value) finishDate.value = window.careerCalendar.shanghaiDate();
    }

    function showLogs() {
      journal.hidden = !selected;
      if (!selected) return;
      newLog.href = logPath + '#paper=' + encodeURIComponent(selected.id);
      const list = journal.querySelector('[data-paper-logs]');
      list.replaceChildren();
      try {
        const entries = window.studyRecords.read().logs.filter(log => log.paperId === selected.id);
        for (const log of entries.sort((a, b) => b.date.localeCompare(a.date))) {
          const link = document.createElement('a');
          link.href = window.studyRecords.editorUrl(logPath, log.id);
          link.target = '_blank';
          link.rel = 'noopener';
          link.textContent = log.date + ' · ' + log.title;
          list.append(link);
        }
      } catch {
        list.textContent = '暂时无法读取关联日志，仍可编辑这篇笔记。';
      }
    }

    function showSavedDetails() {
      const row = view.querySelector('[data-literature-source]');
      const link = row.querySelector('a');
      const source = parseSource(selected?.source);
      row.hidden = !source;
      link.hidden = !source;
      if (source) link.href = source.href;
      else link.removeAttribute('href');
      heading.textContent = selected ? '文献笔记' : '记录文献';
      exportButton.hidden = false;
      deleteButton.hidden = !selected;
      showLogs();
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
        finishDate.value = paper?.finished || '';
        showProgress();
        baseline = signature(readDraft());
        showSavedDetails();
        form.hidden = false;
        save.hidden = false;
        message.textContent = '';
        if (drafts.restore(paper)) {
          showProgress();
          updateDirty();
        }
      } catch (error) {
        form.hidden = true;
        save.hidden = true;
        message.textContent = error.message;
      }
    }

    form.addEventListener('input', event => {
      if (event.target === status) showProgress();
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
      const finished = draft.status === 'finished' ? draft.finished || window.careerCalendar.shanghaiDate() : '';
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
        if (finished && !finishDate.value) finishDate.value = finished;
        baseline = signature(saved);
        updateDirty();
        drafts.saved(saved);
        if (id === null) {
          id = paperId;
          history.replaceState(history.state, '', window.studyRecords.editorUrl(location.pathname, id));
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
      const current = readDraft();
      const draft = dirty || !selected;
      current.title ||= '未命名文献';
      window.studyRecords.download(draft ? '文献笔记-草稿.md' : '文献笔记.md', markdown(current));
      message.textContent = draft ? '已导出当前草稿，文献库没有变动。' : '已导出文献笔记。';
    });
    window.addEventListener('storage', event => {
      if (event.key === window.studyRecords.key || event.key === null) showLogs();
    });
    window.addEventListener('pageshow', event => { if (event.persisted) showLogs(); });
    watchLibrary(refresh);
    refresh();
  }

  window.paperLibrary = { read: readLibrary, key: storageKey, parse: parseLibrary, sourceKey };
  const library = document.querySelector('#literature');
  const editor = document.querySelector('[data-literature-editor-page]');
  if (library) initLibrary(library);
  if (editor) initEditor(editor);
})();
