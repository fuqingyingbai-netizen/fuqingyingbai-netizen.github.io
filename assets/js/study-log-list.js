(() => {
  'use strict';

  const store = window.studyRecords;
  const view = document.getElementById('journal');
  const editor = view.querySelector('[data-add-log]').href;
  const list = view.querySelector('[data-logs]');
  const search = view.querySelector('[data-log-search]');
  const month = view.querySelector('[data-log-month]');
  const paper = view.querySelector('[data-log-paper]');
  const reset = view.querySelector('[data-log-reset]');
  const message = view.querySelector('[data-log-message]');
  const more = view.querySelector('[data-log-more]');
  const download = view.querySelector('[data-log-download]');
  const pageSize = 24;
  let entries = [];
  let results = [];
  let limit = pageSize;
  let pending;

  function addPage() {
    const start = list.childElementCount;
    for (const entry of results.slice(start, limit)) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = store.editorUrl(editor, entry.id);
      link.target = '_blank';
      link.rel = 'noopener';
      link.dataset.logId = entry.id;
      function part(tag, text) {
        const node = document.createElement(tag);
        node.textContent = text;
        link.append(node);
      }
      part('small', entry.date);
      part('strong', entry.title);
      if (entry.paperTitle) part('span', '关联文献 · ' + entry.paperTitle);
      const snippet = entry.results || entry.issues || entry.thoughts;
      if (snippet) part('p', snippet.slice(0, 160));
      item.append(link);
      list.append(item);
    }
    more.hidden = results.length <= limit;
    more.textContent = '显示更多 · 还有 ' + Math.max(0, results.length - limit) + ' 篇';
  }

  function render() {
    const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const filtered = !!(terms.length || month.value || paper.value);
    results = entries.filter(entry => {
      if (paper.value && paper.value !== entry.paperId) return false;
      if (month.value && !entry.date.startsWith(month.value)) return false;
      if (!terms.length) return true;
      const text = [entry.date, entry.title, entry.paperTitle, entry.objective, entry.setup, entry.results,
        entry.issues, entry.thoughts].join('\n').toLowerCase();
      return terms.every(term => text.includes(term));
    });
    reset.hidden = !filtered;
    const focused = document.activeElement?.dataset.logId;
    list.replaceChildren();
    addPage();
    download.hidden = !results.length;
    download.textContent = filtered ? '导出筛选结果（' + results.length + ' 篇）' : '导出日志合集（' + results.length + ' 篇）';
    message.textContent = results.length ? '' : filtered ? '没有匹配的日志。' : '还没有日志，可以先记录一次实验或一个想法。';
    if (focused) {
      const link = [...list.querySelectorAll('a')].find(link => link.dataset.logId === focused);
      (link || search).focus({ preventScroll: true });
    }
  }

  function updateSelect(select, options) {
    const last = select.value;
    select.length = 1;
    for (const [key, title] of options) select.add(new Option(title, key));
    if (options.has(last)) select.value = last;
    select.hidden = !options.size;
  }

  // Timer and daily task changes share the same storage key. Defer list work
  // while another view is open, especially for long experiment journals.
  function refresh() {
    if (view.hidden || !pending) return;
    const { logs, papers } = pending;
    pending = null;
    store.showDrafts(view.querySelector('[data-drafts]'), editor);
    const names = new Map(papers.map(item => [item.id, item.title]));
    const months = new Map();
    const titles = new Map();
    entries = logs.map(log => ({ ...log, paperTitle: names.get(log.paperId) || log.paperTitle }))
      .sort((a, b) => b.date.localeCompare(a.date) || b.updated.localeCompare(a.updated));
    for (const log of entries) {
      const period = log.date.slice(0, 7);
      months.set(period, period);
      if (log.paperId) titles.set(log.paperId, log.paperTitle || '原文献已移除');
    }
    view.querySelector('[data-log-filters]').hidden = !entries.length;
    updateSelect(month, months);
    updateSelect(paper, titles);
    render();
  }

  function changeFilter() {
    limit = pageSize;
    render();
  }
  reset.addEventListener('click', () => {
    search.value = paper.value = month.value = '';
    changeFilter();
    search.focus();
  });
  search.addEventListener('input', changeFilter);
  month.addEventListener('change', changeFilter);
  paper.addEventListener('change', changeFilter);
  more.addEventListener('click', () => {
    const start = list.childElementCount;
    limit += pageSize;
    addPage();
    list.children[start]?.firstElementChild.focus();
  });
  download.addEventListener('click', () => {
    store.download('科研日志合集-' + (month.value || window.careerCalendar.shanghaiDate()) + '.md',
      results.map(store.journalMarkdown).join('\n\n---\n\n'));
  });
  window.addEventListener('hashchange', refresh);
  window.addEventListener('storage', event => {
    if (event.key?.startsWith(store.draftPrefix + 'log:')) store.showDrafts(view.querySelector('[data-drafts]'), editor);
  });
  window.studyLogList = (logs, papers) => {
    pending = { logs, papers };
    refresh();
  };
})();
