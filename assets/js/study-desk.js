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
  const workdayHint = document.querySelector('[data-workday-hint]');
  const dayList = document.querySelector('[data-day-list]');
  const choices = document.querySelector('[data-week-choices]');
  const picker = document.querySelector('[data-week-picker]');
  const taskMessage = document.querySelector('[data-task-message]');
  const addForm = document.querySelector('[data-add-task]');
  const editor = document.querySelector('[data-task-editor]');
  const editForm = editor.querySelector('form');
  const editText = editForm.elements.namedItem('text');
  const editDate = editForm.elements.namedItem('date');
  const editMessage = editor.querySelector('[data-editor-message]');
  const removeTask = editor.querySelector('[data-remove-task]');
  const focusTask = editor.querySelector('[data-task-focus]');
  const previous = document.querySelector('[data-prev-day]');
  const next = document.querySelector('[data-next-day]');
  const isDone = task => boxes.get(task.source)?.checked ?? task.done;
  let editing;
  const addPaper = document.querySelector('[data-literature-add]');
  const addLog = document.querySelector('[data-add-log]');
  const summary = document.querySelector('[data-week-summary]');
  const downloadWeek = document.querySelector('[data-week-download]');
  let readError = '';
  let today = shanghaiDate();
  day.value = today;
  let rangeStart;
  let recap;
  let lastDate;
  let data = { tasks: [], logs: [], sessions: [], notes: [] };
  let papers = [];
  const notes = window.studyNotes.connect(refresh);
  const renderFocus = window.studyFocus.connect(refresh);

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

  function renderReading() {
    const paper = papers.filter(item => item.status === 'reading').sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))[0];
    document.querySelector('[data-resume]').hidden = !paper;
    if (!paper) return;
    const link = document.querySelector('[data-resume-link]');
    link.href = store.editorUrl(addPaper.href, paper.id);
    link.querySelector('strong').textContent = paper.title;
    link.querySelector('span').textContent = paper.position ? '上次读到 · ' + paper.position : paper.citation;
  }

  function renderChart(sessions) {
    const chart = document.querySelector('[data-focus-chart]');
    document.querySelector('[data-focus-week]').hidden = !sessions.length;
    if (!sessions.length) return;
    const days = Array.from({ length: 7 }, (_, i) => dayOffset(rangeStart, i));
    const sums = days.map(date => sessions.reduce((sum, item) => sum + (item.date === date ? item.ms : 0), 0));
    const max = Math.max(...sums);
    document.querySelector('[data-focus-total]').textContent = '共 ' + window.studyFocus.duration(sums.reduce((a, b) => a + b));
    chart.replaceChildren();
    days.forEach((date, i) => {
      const column = document.createElement('button');
      column.type = 'button';
      const ms = sums[i];
      column.title = date + ' · 专注 ' + window.studyFocus.duration(ms);
      column.setAttribute('aria-label', column.title);
      column.setAttribute('aria-pressed', String(date === day.value));
      column.style.setProperty('--height', ms / max * 100 + '%');
      column.append(element('span', ms && ms < 60000 ? '<1' : Math.floor(ms / 60000)),
        document.createElement('i'), element('span', '一二三四五六日'[i]));
      column.addEventListener('click', () => {
        day.value = date;
        renderDay();
        document.querySelector('[data-day-title]').scrollIntoView({ block: 'center' });
      });
      chart.append(column);
    });
  }

  function renderSummary(week, end) {
    const duringWeek = date => date >= rangeStart && date <= end;
    const weekTasks = week ? [...week.querySelectorAll('[data-task]')] : [];
    const completed = weekTasks.filter(box => box.checked);
    const finished = papers.filter(paper => duringWeek(paper.finished)).sort((a, b) => a.finished.localeCompare(b.finished));
    const logs = data.logs.filter(log => duringWeek(log.date)).sort((a, b) => a.date.localeCompare(b.date));
    const entries = data.notes.filter(note => duringWeek(note.date))
      .sort((a, b) => a.date.localeCompare(b.date) || Date.parse(a.created) - Date.parse(b.created));
    const extras = data.tasks.filter(task => !task.source && task.done && duringWeek(task.date));
    const pending = data.tasks.filter(task => duringWeek(task.date) && !isDone(task)).sort((a, b) => a.date.localeCompare(b.date));
    const sessions = data.sessions.filter(item => duringWeek(item.date)).sort((a, b) => a.date.localeCompare(b.date));
    renderChart(sessions);
    const period = rangeStart.slice(5).replace('-', '.') + ' – ' + end.slice(5).replace('-', '.');
    document.querySelector('[data-visit-week]').dataset.weekId = week?.id || '';
    document.querySelector('[data-week-review]').hidden = !week;
    document.querySelector('[data-week-range]').textContent = period;
    document.querySelector('[data-done-count]').textContent = week ? completed.length + ' / ' + weekTasks.length : '—';
    document.querySelector('[data-read-count]').textContent = finished.length;
    document.querySelector('[data-log-count]').textContent = logs.length;
    const groups = [
      ['已完成周任务', completed.map(box => box.labels[0].lastElementChild.textContent)],
      ['已完成临时任务', extras.map(task => task.date.slice(5) + ' · ' + task.text)],
      ['尚未完成的每日任务', pending.map(task => task.date.slice(5) + ' · ' + task.text)],
      ['每日随记', entries.map(note => note.date.slice(5) + ' · ' + window.studyNotes.describe(note) + '\n' + note.text)],
      ['读完的文献', finished.map(paper => paper.title), finished, addPaper.href],
      ['科研日志', logs.map(log => log.date.slice(5) + ' · ' + log.title), logs, addLog.href],
      ['专注记录', sessions.map(item => item.date.slice(5) + ' · ' + (item.text || '自由专注') + ' · ' + window.studyFocus.duration(item.ms))]
    ];
    recap = ['# 一周回顾', '', rangeStart + ' 至 ' + end];
    if (sessions.length) recap.push('', '专注总时长 ' + window.studyFocus.duration(sessions.reduce((sum, item) => sum + item.ms, 0)));
    summary.replaceChildren();
    for (const [title, items, records, editorPath] of groups) {
      if (!items.length) continue;
      const list = document.createElement('ul');
      summary.append(element('strong', title), list);
      recap.push('', '## ' + title, '');
      for (const [index, text] of items.entries()) {
        const item = document.createElement('li');
        if (editorPath) {
          const link = element('a', text);
          link.href = store.editorUrl(editorPath, records[index].id);
          link.target = '_blank';
          link.rel = 'noopener';
          item.append(link);
        } else {
          item.textContent = text;
          if (text.includes('\n')) item.className = 'desk-multiline';
        }
        list.append(item);
        recap.push('- ' + text.replace(/\n/g, '\n  '));
      }
    }
    const review = week?.querySelector('[data-review]').value.trim();
    document.querySelector('[data-week-review]').textContent = review ? '编辑本周复盘' : '写本周复盘';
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

  function findUnchanged(tasks, task) {
    const match = tasks.find(entry => entry.id === task.id);
    if (!match || match.date !== task.date || match.text !== task.text || match.done !== task.done) {
      throw new Error('这项任务已经变动，请关闭后重新打开。');
    }
    return match;
  }

  function editTask(task) {
    editing = task;
    const linked = boxes.has(task.source);
    editMessage.textContent = '';
    editText.value = task.text;
    editText.readOnly = linked;
    editDate.value = task.date;
    editor.querySelector('[data-task-source]').hidden = !linked;
    removeTask.textContent = linked ? '移出当天安排' : '删除任务';
    focusTask.hidden = !!data.timer?.taskId || task.date !== today || isDone(task);
    focusTask.textContent = data.timer ? '关联本轮' : '专注这项';
    editor.showModal();
    (linked ? editDate : editText).focus();
  }

  editor.querySelector('[data-close-task]').addEventListener('click', () => editor.close());
  editor.querySelector('[data-task-note]').addEventListener('click', () => {
    if (editText.value !== editing.text || editDate.value !== editing.date || day.value !== editing.date) {
      editMessage.textContent = '请先保存修改，再从任务所在日期记录。';
      return;
    }
    editor.close();
    notes.forTask(editing);
  });
  editor.querySelectorAll('[data-set-day]').forEach(button => {
    button.addEventListener('click', () => { editDate.value = dayOffset(today, Number(button.dataset.setDay)); });
  });
  focusTask.addEventListener('click', () => {
    if (editText.value !== editing.text || editDate.value !== editing.date) {
      editMessage.textContent = '请先保存修改。';
      return;
    }
    const focus = document.querySelector('[data-focus]');
    const target = focus.querySelector('select');
    if (data.timer?.taskId || ![...target.options].some(option => option.value === editing.id)) {
      editMessage.textContent = '请先结束正在进行的专注，并确认任务仍在今天的待办里。';
      return;
    }
    editor.close();
    focus.open = true;
    target.value = editing.id;
    if (data.timer) target.dispatchEvent(new Event('change'));
    target.focus();
  });
  editForm.addEventListener('submit', async event => {
    event.preventDefault();
    const task = editing;
    const text = editText.value.trim();
    const date = editDate.value;
    if (!text) {
      editMessage.textContent = '任务内容不能为空。';
      editText.focus();
      return;
    }
    if (await changeTasks(tasks => {
      const match = findUnchanged(tasks, task);
      match.date = date;
      if (!boxes.has(task.source)) match.text = text;
    })) {
      editor.close();
      if (date !== task.date) taskMessage.textContent = '已改到 ' + date + '。';
    } else editMessage.textContent = taskMessage.textContent;
  });
  removeTask.addEventListener('click', async () => {
    const task = editing;
    if (!boxes.has(task.source) && !window.confirm('删除这条临时任务吗？已有专注记录将保留。')) return;
    if (await changeTasks(tasks => {
      const match = findUnchanged(tasks, task);
      tasks.splice(tasks.indexOf(match), 1);
    })) editor.close();
    else editMessage.textContent = taskMessage.textContent;
  });

  function renderOverdue(paused) {
    const overdue = document.querySelector('[data-overdue]');
    const list = overdue.querySelector('[data-overdue-list]');
    const pending = !paused && day.value === today
      ? data.tasks.filter(task => task.date < today && !isDone(task)).sort((a, b) => b.date.localeCompare(a.date))
      : [];
    overdue.hidden = !pending.length;
    list.replaceChildren();
    overdue.querySelector('[data-overdue-count]').textContent = pending.length + ' 项';
    for (const task of pending) {
      const button = document.createElement('button');
      button.type = 'button';
      button.append(element('strong', task.date + ' · 移到今天'), element('span', task.text));
      button.addEventListener('click', () => changeTasks(tasks => {
        const match = findUnchanged(tasks, task);
        if (!isDone(match)) match.date = today;
      }));
      list.append(button);
    }
  }

  function taskRow(task) {
    const box = boxes.get(task.source);
    const item = document.createElement('li');
    item.dataset.taskId = task.id;
    const label = document.createElement('label');
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = isDone(task);
    check.addEventListener('change', () => {
      if (box) {
        box.checked = check.checked;
        box.dispatchEvent(new Event('change', { bubbles: true }));
        taskMessage.textContent = plan.querySelector('[data-save-status]').textContent;
        return;
      }
      changeTasks(tasks => {
        findUnchanged(tasks, task).done = check.checked;
      });
    });
    const copy = document.createElement('span');
    if (box) copy.append(element('small', '周计划 · ' + box.labels[0].firstElementChild.textContent));
    copy.append(document.createTextNode(task.text));
    label.append(check, copy);
    const edit = element('button', '···');
    edit.type = 'button';
    edit.title = '编辑、改期或移除';
    edit.setAttribute('aria-label', edit.title + ' ' + task.text);
    edit.setAttribute('aria-haspopup', 'dialog');
    edit.addEventListener('click', () => editTask(task));
    item.append(label, edit);
    return item;
  }

  function renderDay() {
    if (!day.validity.valid) day.value = lastDate || today;
    const date = day.value;
    const weekday = new Date(date).getUTCDay();
    rangeStart = dayOffset(date, -((weekday + 6) % 7));
    const end = dayOffset(rangeStart, 6);
    const week = weeks.find(item => item.dataset.start === rangeStart);
    const paused = week?.dataset.pause && date > week.dataset.end && date <= week.dataset.pause;
    const suggestion = week?.querySelector(`[data-workday="${date}"]`);
    workdayHint.hidden = !suggestion;
    if (date !== lastDate) {
      workdayHint.replaceChildren();
      if (suggestion) {
        const dayPlan = suggestion.cloneNode(true);
        dayPlan.open = true;
        workdayHint.append(dayPlan);
      }
    }
    const scheduled = data.tasks.filter(task => task.date === date);
    notes.render(date, data.notes, scheduled, workdayHint);
    renderFocus(data, data.tasks.filter(task => task.date === today && !isDone(task)), today);
    const done = scheduled.filter(isDone).length;
    const count = document.querySelector('[data-day-count]');
    count.textContent = done + ' / ' + scheduled.length;
    count.parentElement.style.setProperty('--done', (scheduled.length ? done / scheduled.length : 0) * 100 + '%');
    const [year, month, number] = date.split('-');
    const prefix = year === today.slice(0, 4) ? '' : year + ' 年 ';
    document.querySelector('[data-day-label]').textContent = prefix + Number(month) + ' 月 ' + Number(number) + ' 日  周' + '日一二三四五六'[weekday];
    document.querySelector('[data-day-title]').textContent = date === today ? '今日任务' : '当日任务';
    document.querySelector('[data-go-today]').hidden = date === today;
    previous.disabled = date <= day.min;
    next.disabled = date >= day.max;
    const current = document.activeElement;
    const focusedId = dayList.contains(current) && current.closest('li')?.dataset.taskId;
    dayList.replaceChildren(...scheduled.map(taskRow));
    if (focusedId) {
      const row = [...dayList.children].find(item => item.dataset.taskId === focusedId);
      row?.querySelector(current.tagName)?.focus({ preventScroll: true });
    }
    renderOverdue(paused);
    choices.replaceChildren();
    if (!paused) week?.querySelectorAll('[data-task]').forEach(addChoice);
    picker.hidden = !choices.children.length;
    document.querySelector('[data-pick-count]').textContent = choices.children.length + ' 项可选';
    if (date !== lastDate) picker.open = !scheduled.length;
    if (!scheduled.length && picker.hidden) dayList.append(element('li', paused ? '当天没有学习安排。' : '当天暂无任务，可以在上方添加。'));
    lastDate = date;
    renderSummary(week, end);
  }

  function refresh() {
    readError = '';
    try {
      data = store.read();
    } catch (error) {
      readError = error.message;
    }
    const studyUnavailable = !!readError;
    document.querySelector('[data-log-message]').textContent = readError;
    try {
      papers = library.read();
    } catch (error) {
      readError ||= error.message;
    }
    if (readError) taskMessage.textContent = readError;
    downloadWeek.disabled = !!readError;
    renderDay();
    renderReading();
    if (!studyUnavailable) window.studyLogList(data.logs, papers);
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
  function visitDate(value) {
    taskMessage.textContent = readError;
    day.value = value;
    renderDay();
  }
  day.addEventListener('change', () => visitDate(day.value));
  previous.addEventListener('click', () => visitDate(dayOffset(lastDate || today, -1)));
  next.addEventListener('click', () => visitDate(dayOffset(lastDate || today, 1)));
  document.querySelector('[data-go-today]').addEventListener('click', () => visitDate(today));
  downloadWeek.addEventListener('click', () => {
    store.download('一周回顾-' + rangeStart + '.md', recap.join('\n'));
  });
  document.querySelector('[data-week-review]').addEventListener('click', () => {
    const link = document.querySelector('[data-visit-week]');
    const week = document.getElementById(link.dataset.weekId);
    if (!week) return;
    week.querySelector('[data-review-box]').open = true;
    window.addEventListener('hashchange', () => {
      const review = week.querySelector('[data-review]');
      review.focus();
      review.scrollIntoView({ block: 'center' });
    }, { once: true });
    link.click();
  });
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
  });
  function refreshDate() {
    const now = shanghaiDate();
    if (now === today) return;
    if (day.value === today) day.value = now;
    today = now;
    renderDay();
  }
  window.addEventListener('focus', refreshDate);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshDate(); });
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  window.setInterval(refreshDate, 60000);
  refresh();
})();
