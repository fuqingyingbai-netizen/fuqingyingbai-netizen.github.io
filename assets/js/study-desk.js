(() => {
  'use strict';

  const store = window.studyRecords;
  const library = window.paperLibrary;
  const { shanghaiDate } = window.careerCalendar;
  const plan = document.querySelector('[data-plan-window]');
  const weeks = [...plan.querySelectorAll('[data-week]')];
  const sourceId = box => plan.dataset.planId + ':' + box.dataset.task;
  const boxes = new Map([...plan.querySelectorAll('[data-task]')].map(box => [sourceId(box), box]));
  const day = document.querySelector('[data-day]');
  const dayList = document.querySelector('[data-day-list]');
  const choices = document.querySelector('[data-week-choices]');
  const picker = document.querySelector('[data-week-picker]');
  const taskMessage = document.querySelector('[data-task-message]');
  const addForm = document.querySelector('[data-add-task]');
  const search = document.querySelector('[data-log-search]');
  const logList = document.querySelector('[data-logs]');
  const addLog = document.querySelector('[data-add-log]');
  const addPaper = document.querySelector('[data-literature-add]');
  const summary = document.querySelector('[data-week-summary]');
  let today = shanghaiDate();
  day.value = today;
  let rangeStart;
  let recap;
  let lastDate;
  let data = { tasks: [], logs: [] };
  let papers = [];

  function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }

  function dayOffset(date, offset) {
    const value = new Date(date);
    value.setUTCDate(value.getUTCDate() + offset);
    return value.toISOString().slice(0, 10);
  }

  function renderLogs() {
    const drafts = document.querySelector('[data-drafts="log"]');
    store.showDrafts(drafts, addLog.href);
    logList.replaceChildren();
    const query = search.value.trim().toLowerCase();
    const sorted = [...data.logs].sort((a, b) => b.date.localeCompare(a.date) || b.updated.localeCompare(a.updated));
    for (const entry of sorted) {
      const paper = papers.find(paper => paper.id === entry.paperId);
      const title = paper?.title || entry.paperTitle;
      if (![...Object.values(entry), title].join('\n').toLowerCase().includes(query)) continue;
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = store.editorUrl(addLog.href, entry.id);
      link.target = '_blank';
      link.rel = 'noopener';
      link.append(element('small', entry.date), element('strong', entry.title));
      if (title) link.append(element('span', '关联文献 · ' + title));
      const snippet = entry.results || entry.issues || entry.thoughts;
      if (snippet) link.append(element('p', snippet.slice(0, 160)));
      item.append(link);
      logList.append(item);
    }
    const message = document.querySelector('[data-log-message]');
    message.textContent = logList.children.length ? '' : query ? '没有匹配的日志。' : '还没有日志，可以先记录一次实验或一个想法。';
  }

  function renderReading() {
    const paper = papers.filter(item => item.status === 'reading').sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))[0];
    document.querySelector('[data-resume]').hidden = !paper;
    if (!paper) return;
    const link = document.querySelector('[data-resume-link]');
    link.href = store.editorUrl(addPaper.href, paper.id);
    link.querySelector('strong').textContent = paper.title;
    link.querySelector('span').textContent = paper.position ? '上次读到 · ' + paper.position : paper.citation;
  }

  function renderSummary(week, end) {
    const duringWeek = date => date >= rangeStart && date <= end;
    const weekTasks = week ? [...week.querySelectorAll('[data-task]')] : [];
    const completed = weekTasks.filter(box => box.checked);
    const finished = papers.filter(paper => duringWeek(paper.finished));
    const logs = data.logs.filter(log => duringWeek(log.date));
    const extras = data.tasks.filter(task => !task.source && task.done && duringWeek(task.date));
    const period = rangeStart.slice(5).replace('-', '.') + ' – ' + end.slice(5).replace('-', '.');
    document.querySelector('[data-visit-week]').dataset.weekId = week?.id || '';
    document.querySelector('[data-week-range]').textContent = period;
    document.querySelector('[data-done-count]').textContent = week ? completed.length + ' / ' + weekTasks.length : '—';
    document.querySelector('[data-read-count]').textContent = finished.length;
    document.querySelector('[data-log-count]').textContent = logs.length;
    const groups = [
      ['已完成周任务', completed.map(box => box.labels[0].lastElementChild.textContent)],
      ['已完成临时任务', extras.map(task => task.text)],
      ['读完的文献', finished.map(paper => paper.title)],
      ['科研日志', logs.map(log => log.date.slice(5) + ' · ' + log.title)]
    ];
    recap = ['# 一周回顾', '', rangeStart + ' 至 ' + end];
    summary.replaceChildren();
    for (const [title, items] of groups) {
      if (!items.length) continue;
      const list = document.createElement('ul');
      summary.append(element('strong', title), list);
      recap.push('', '## ' + title, '');
      for (const text of items) {
        list.append(element('li', text));
        recap.push('- ' + text);
      }
    }
    const review = week?.querySelector('[data-review]').value.trim();
    if (review) {
      summary.append(element('strong', '本周复盘'), element('p', review));
      recap.push('', '## 本周复盘', '', review);
    }
    if (!summary.childElementCount) {
      summary.append(element('p', '这周还没有完成记录。'));
      recap.push('', '这周还没有完成记录。');
    }
  }

  async function changeTasks(change) {
    try {
      await store.edit(record => change(record.tasks));
      taskMessage.textContent = '';
      refresh();
      return true;
    } catch (error) {
      taskMessage.textContent = error.message;
      refresh();
      return false;
    }
  }

  function addChoice(box) {
    const label = box.labels[0];
    const source = sourceId(box);
    const existing = data.tasks.find(task => task.source === source);
    if (box.checked || existing?.date === day.value) return;
    const text = label.lastElementChild.textContent;
    const button = document.createElement('button');
    button.type = 'button';
    button.append(element('strong', '＋ ' + label.firstElementChild.textContent), element('span', text));
    if (existing) button.append(element('small', '已安排在 ' + existing.date + '，点击改期'));
    button.addEventListener('click', () => {
      const date = day.value;
      changeTasks(tasks => {
        const linked = tasks.find(task => task.source === source);
        if (linked) linked.date = date;
        else tasks.push({ id: crypto.randomUUID(), source, date, text, done: false });
      });
    });
    choices.append(button);
  }

  function taskRow(task) {
    const box = boxes.get(task.source);
    const item = document.createElement('li');
    const label = document.createElement('label');
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = box ? box.checked : task.done;
    check.addEventListener('change', () => {
      if (box) {
        box.checked = check.checked;
        box.dispatchEvent(new Event('change', { bubbles: true }));
        taskMessage.textContent = plan.querySelector('[data-save-status]').textContent;
        return;
      }
      changeTasks(tasks => {
        const match = tasks.find(entry => entry.id === task.id);
        if (match) match.done = check.checked;
      });
    });
    const copy = document.createElement('span');
    if (box) copy.append(element('small', '周计划 · ' + box.labels[0].firstElementChild.textContent));
    copy.append(document.createTextNode(task.text));
    label.append(check, copy);
    const remove = element('button', '×');
    remove.type = 'button';
    remove.title = box ? '移出当天安排' : '删除任务';
    remove.setAttribute('aria-label', remove.title + ' ' + task.text);
    remove.addEventListener('click', () => {
      if (!box && !window.confirm('删除这条临时任务吗？')) return;
      changeTasks(tasks => {
        const index = tasks.findIndex(entry => entry.id === task.id);
        if (index >= 0) tasks.splice(index, 1);
      });
    });
    item.append(label, remove);
    return item;
  }

  function renderDay() {
    const date = day.value;
    const weekday = new Date(date).getUTCDay();
    rangeStart = dayOffset(date, -((weekday + 6) % 7));
    const end = dayOffset(rangeStart, 6);
    const week = weeks.find(item => item.dataset.start === rangeStart);
    const scheduled = data.tasks.filter(task => task.date === date);
    const done = scheduled.filter(task => boxes.get(task.source)?.checked ?? task.done).length;
    const count = document.querySelector('[data-day-count]');
    count.textContent = done + ' / ' + scheduled.length;
    count.style.setProperty('--done', (scheduled.length ? done / scheduled.length : 0) * 100 + '%');
    document.querySelector('[data-day-label]').textContent = date.slice(5).replace('-', ' 月 ') + ' 日  周' + '日一二三四五六'[weekday];
    document.querySelector('[data-day-title]').textContent = date === today ? '今日任务' : '当日任务';
    document.querySelector('[data-go-today]').hidden = date === today;
    dayList.replaceChildren(...scheduled.map(taskRow));
    choices.replaceChildren();
    week?.querySelectorAll('[data-task]').forEach(addChoice);
    picker.hidden = !choices.children.length;
    document.querySelector('[data-pick-count]').textContent = choices.children.length + ' 项可选';
    if (date !== lastDate) picker.open = !scheduled.length;
    if (!scheduled.length && picker.hidden) dayList.append(element('li', '当天暂无任务，可以在上方添加。'));
    lastDate = date;
    renderSummary(week, end);
  }

  function refresh() {
    try {
      data = store.read();
    } catch (error) {
      taskMessage.textContent = error.message;
      document.querySelector('[data-log-message]').textContent = error.message;
      return;
    }
    try {
      papers = library.read();
    } catch (error) {
      taskMessage.textContent = error.message;
    }
    renderDay();
    renderReading();
    renderLogs();
  }

  addForm.addEventListener('submit', async event => {
    event.preventDefault();
    const input = addForm.elements.namedItem('task');
    const text = input.value.trim();
    if (!text || !day.validity.valid) return;
    const date = day.value;
    const button = addForm.querySelector('button');
    button.disabled = true;
    const saved = await changeTasks(tasks => tasks.push({ id: crypto.randomUUID(), text, date, source: '', done: false }));
    button.disabled = false;
    if (saved && input.value.trim() === text) input.value = '';
    input.focus();
  });
  day.addEventListener('change', () => {
    if (!day.value || !day.validity.valid) day.value = lastDate;
    renderDay();
  });
  document.querySelector('[data-go-today]').addEventListener('click', () => {
    day.value = today;
    renderDay();
  });
  document.querySelector('[data-week-download]').addEventListener('click', () => {
    store.download('一周回顾-' + rangeStart + '.md', recap.join('\n'));
  });
  search.addEventListener('input', renderLogs);
  document.querySelector('[data-visit-week]').addEventListener('click', event => {
    const select = plan.querySelector('[data-window-select]');
    const id = event.currentTarget.dataset.weekId;
    if (id) {
      select.value = id;
      select.dispatchEvent(new Event('change'));
    } else {
      plan.querySelector('[data-window-current]').click();
    }
  });
  window.addEventListener('library-imported', refresh);
  plan.addEventListener('plan-progress', renderDay);
  plan.addEventListener('input', event => { if (event.target.hasAttribute('data-review')) renderDay(); });
  window.addEventListener('storage', event => {
    if (event.key === store.key || event.key === library.key || event.key === null) refresh();
    else if (event.key.startsWith(store.draftPrefix + 'log:')) {
      store.showDrafts(document.querySelector('[data-drafts="log"]'), addLog.href);
    }
  });
  function refreshDate() {
    const now = shanghaiDate();
    if (now === today) return;
    if (day.value === today) day.value = now;
    today = now;
    renderDay();
  }
  window.addEventListener('focus', refreshDate);
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  window.setInterval(refreshDate, 60000);
  refresh();
})();
