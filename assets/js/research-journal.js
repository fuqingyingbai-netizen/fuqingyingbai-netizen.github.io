(() => {
  'use strict';

  const store = window.studyRecords;
  const form = document.getElementById('log-form');
  const message = document.querySelector('[data-message]');
  const save = document.querySelector('[data-save-log]');
  const remove = form.querySelector('[data-delete-log]');
  const select = form.elements.namedItem('paperId');
  const link = form.querySelector('[data-linked-paper]');
  const paperPath = link.href;
  const drafts = store.draftSession('log', form, message);
  let id = new URLSearchParams(location.search).get('id');
  let selected = null;
  let baseline;
  let writing = false;

  function fields() {
    return Object.fromEntries(new FormData(form));
  }

  function dirty() {
    return baseline !== JSON.stringify(fields());
  }

  function updateLink() {
    link.hidden = !select.value || select.selectedOptions[0]?.dataset.missing === 'true';
    if (!link.hidden) link.href = store.editorUrl(paperPath, select.value).href;
  }

  function loadPapers(paperId, title) {
    const previous = select.selectedOptions[0]?.textContent;
    select.length = 1;
    let papers = [];
    try {
      papers = window.paperLibrary.read();
    } catch {
      message.textContent = '文献库暂时无法读取，仍可记录日志。';
    }
    for (const paper of papers) select.add(new Option(paper.title, paper.id));
    if (paperId && !papers.some(paper => paper.id === paperId)) {
      const option = new Option(title || previous || '原文献已移除', paperId);
      option.dataset.missing = 'true';
      select.add(option);
    }
    select.value = paperId;
    updateLink();
  }

  function refresh() {
    if (writing || (!form.hidden && dirty())) return;
    try {
      let entry = id === null ? null : store.read().logs.find(log => log.id === id);
      if (id !== null && !entry) {
        if (!drafts.recoverDeleted(id)) throw new Error('当前浏览器中找不到这篇日志。');
        id = null;
        entry = null;
      }
      if (!form.hidden && entry?.updated === selected?.updated) return;
      selected = entry;
      form.reset();
      message.textContent = '';
      loadPapers(entry?.paperId || '', entry?.paperTitle);
      for (const input of form.elements) {
        if (input.name && entry) input.value = entry[input.name];
      }
      if (!entry) form.elements.namedItem('date').value = window.careerCalendar.shanghaiDate();
      baseline = JSON.stringify(fields());
      drafts.restore(entry);
      updateLink();
      save.hidden = form.hidden = false;
      remove.hidden = !entry;
    } catch (error) {
      message.textContent = error.message;
      save.hidden = form.hidden = true;
    }
  }

  function checkRevision(data) {
    if (selected && data.logs.find(log => log.id === id)?.updated !== selected.updated) {
      throw new Error('另一窗口已修改这篇日志。草稿已保留，请核对后保存。');
    }
  }

  function entryData() {
    const data = fields();
    data.paperTitle = data.paperId ? select.selectedOptions[0].textContent : '';
    return data;
  }

  form.addEventListener('input', () => {
    message.textContent = '';
    updateLink();
    drafts.changed(dirty());
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (writing || !drafts.canSave()) return;
    const entry = entryData();
    entry.title = entry.title.trim();
    if (!entry.title) {
      message.textContent = '请填写研究主题。';
      return;
    }
    drafts.flush();
    writing = true;
    const snapshot = JSON.stringify(fields());
    const saved = { ...entry, id: id ?? crypto.randomUUID(), updated: new Date().toISOString() };
    try {
      await store.edit(data => {
        checkRevision(data);
        data.logs = [saved, ...data.logs.filter(log => log.id !== saved.id)];
      });
      selected = saved;
      id = saved.id;
      baseline = snapshot;
      drafts.saved(saved);
      history.replaceState(history.state, '', store.editorUrl(location.pathname, id));
      remove.hidden = false;
      message.textContent = '日志已保存在当前浏览器。';
      if (dirty()) drafts.changed(true);
    } catch (error) {
      message.textContent = error.message;
    } finally {
      writing = false;
    }
  });

  remove.addEventListener('click', async () => {
    if (writing || !selected || !window.confirm('删除《' + selected.title + '》及当前修改吗？')) return;
    writing = true;
    try {
      await store.edit(data => {
        checkRevision(data);
        data.logs = data.logs.filter(log => log.id !== id);
      });
      drafts.clear();
      location.replace(document.querySelector('[data-back]').href);
    } catch (error) {
      writing = false;
      message.textContent = error.message;
    }
  });

  form.querySelector('[data-export-log]').addEventListener('click', () => {
    const data = entryData();
    const lines = ['# ' + (data.title || '科研日志'), '', data.date];
    for (const [key, label] of Object.entries({
      paperTitle: '关联文献', objective: '实验目的', setup: '环境与参数',
      results: '过程与结果', issues: '问题与排查', thoughts: '我的思考'
    })) {
      if (data[key]) lines.push('', '## ' + label, '', data[key]);
    }
    store.download('科研日志-' + data.date + '.md', lines.join('\n'));
  });
  window.addEventListener('storage', event => {
    if (event.key === store.key || !event.key) refresh();
    if (event.key === window.paperLibrary.key || !event.key) loadPapers(select.value);
  });
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  refresh();
})();
