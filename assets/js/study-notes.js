(() => {
  'use strict';
  const store = window.studyRecords;
  const clock = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const taskContext = task => '任务 · ' + task.text;
  const describe = note => [
    clock.format(new Date(note.created)), note.minutes && note.minutes + ' 分钟', note.context
  ].filter(Boolean).join(' · ');

  function connect(refresh) {
    const panel = document.querySelector('[data-notes]');
    const form = panel.querySelector('form');
    const field = form.elements.namedItem('body');
    const minutes = form.elements.namedItem('minutes');
    const context = form.elements.namedItem('context');
    const save = form.querySelector('[type=submit]');
    const cancel = panel.querySelector('[data-note-cancel]');
    const message = panel.querySelector('[data-note-status]');
    const count = panel.querySelector('[data-note-count]');
    const list = panel.querySelector('[data-note-list]');
    const drafts = new Map();
    let selected, editing, busy = false;
    let choices = [];

    // Session drafts belong to a single tab and date. Only saved notes enter backups.
    const draftKey = date => 'career-window:note-draft:v1:' + date;
    function setDraft(date, value) {
      if (value) drafts.set(date, value);
      else drafts.delete(date);
      try {
        if (value) sessionStorage.setItem(draftKey(date), JSON.stringify(value));
        else sessionStorage.removeItem(draftKey(date));
        return true;
      } catch { return false; }
    }

    function readDraft(date) {
      if (drafts.has(date)) return drafts.get(date);
      try {
        const draft = JSON.parse(sessionStorage.getItem(draftKey(date)));
        if (draft && typeof draft.text === 'string' && typeof draft.context === 'string') return draft;
      } catch { /* The form still works with in-memory drafts. */ }
      return null;
    }

    function draftChanged() {
      const draft = (field.value || minutes.value || editing) ? {
        text: field.value, minutes: minutes.value, context: context.value, editing
      } : null;
      const ok = setDraft(selected, draft);
      message.textContent = !draft ? '' : ok
        ? '本窗口已暂存草稿，保存后计入周回顾。'
        : '无法暂存草稿，请在离开前保存或复制内容。';
    }

    function selectContext(value) {
      const options = [new Option('不关联时段或任务', '')];
      for (const label of new Set([...choices, value])) {
        if (label) options.push(new Option(label, label));
      }
      context.replaceChildren(...options);
      context.value = value;
    }

    function fill(draft) {
      editing = draft?.editing || null;
      field.value = draft?.text || '';
      minutes.value = draft?.minutes || '';
      selectContext(draft?.context || '');
      cancel.hidden = !editing;
      save.textContent = editing ? '保存修改' : '保存随记';
    }

    function open(label) {
      panel.open = true;
      if (label && !editing && !field.value && !minutes.value) selectContext(label);
      else if (label && label !== context.value) message.textContent = '先保存当前内容，或在上方选择关联项。';
      field.focus({ preventScroll: true });
      panel.scrollIntoView({ block: 'nearest' });
      field.scrollIntoView({ block: 'nearest' });
    }

    function beginEdit(note) {
      if (busy) return;
      if (field.value || minutes.value || editing) {
        message.textContent = '请先保存或清空正在写的内容。';
        return;
      }
      fill({ ...note, editing: { id: note.id, updated: note.updated } });
      message.textContent = '正在修改 ' + clock.format(new Date(note.created)) + ' 的随记。';
      open();
    }

    class NoteConflict extends Error {}
    function findOriginal(notes, base) {
      const index = notes.findIndex(n => n.id === base.id);
      if (index < 0 || notes[index].updated !== base.updated) {
        throw new NoteConflict('这条随记已在其他窗口变动，请核对后再操作。');
      }
      return index;
    }

    async function remove(note) {
      if (editing?.id === note.id) {
        message.textContent = '请先取消修改再删除。';
        return;
      }
      if (busy || !window.confirm('删除这条随记？任务和专注记录会保留。')) return;
      try {
        await store.edit(data => data.notes.splice(findOriginal(data.notes, note), 1));
        if (selected === note.date) message.textContent = '随记已删除。';
        refresh();
      } catch (error) { message.textContent = error.message; }
    }

    function row(note) {
      const item = document.createElement('li');
      const meta = document.createElement('div');
      meta.className = 'note-actions';
      const label = document.createElement('span');
      label.textContent = describe(note);
      label.title = label.textContent;
      meta.append(label);
      for (const [title, action] of [['编辑', beginEdit], ['删除', remove]]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = title;
        button.addEventListener('click', () => action(note));
        meta.append(button);
      }
      const content = document.createElement('p');
      content.textContent = note.text;
      item.append(meta, content);
      return item;
    }

    function render(date, notes, tasks, hint) {
      const changed = date !== selected;
      const labels = [];
      for (const slot of hint.querySelectorAll('dt')) {
        const label = slot.firstChild.textContent + ' · ' + hint.querySelector('strong').textContent;
        labels.push(label);
        if (!slot.querySelector('button')) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'note-shortcut';
          button.textContent = '记一笔';
          button.setAttribute('aria-label', '为 ' + slot.firstChild.textContent + ' 记一笔');
          button.addEventListener('click', () => open(label));
          slot.append(button);
        }
      }
      choices = [...labels, ...tasks.map(taskContext)];
      if (changed) {
        selected = date;
        const draft = readDraft(date);
        fill(draft);
        if (draft) panel.open = true;
        message.textContent = draft ? '已恢复这一天的草稿。' : '';
      } else {
        selectContext(context.value);
      }
      const daily = notes.filter(note => note.date === date).sort((a, b) => Date.parse(b.created) - Date.parse(a.created));
      count.textContent = daily.length ? daily.length + ' 条' : '记一笔';
      list.replaceChildren(...daily.map(row));
    }

    form.addEventListener('input', draftChanged);
    field.addEventListener('keydown', event => {
      if (!event.isComposing && (event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    cancel.addEventListener('click', () => {
      setDraft(selected, null);
      fill(null);
      message.textContent = '';
      field.focus();
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy) return;
      const text = field.value.trim();
      if (!text) {
        field.focus();
        message.textContent = '请先写点内容。';
        return;
      }
      const date = selected;
      const base = editing;
      const values = { text, context: context.value, minutes: minutes.value ? Number(minutes.value) : null };
      busy = true;
      for (const control of form.elements) control.disabled = true;
      try {
        await store.edit(data => {
          const now = new Date().toISOString();
          if (base) {
            const note = data.notes[findOriginal(data.notes, base)];
            Object.assign(note, values, { updated: now });
          } else {
            data.notes.push({ id: crypto.randomUUID(), date, created: now, updated: now, ...values });
          }
        });
        setDraft(date, null);
        if (date === selected) {
          fill(null);
          message.textContent = '已保存在当前浏览器，已加入一周回顾。';
        }
        refresh();
      } catch (error) {
        if (date === selected) {
          if (base && error instanceof NoteConflict) {
            editing = null;
            cancel.hidden = true;
            save.textContent = '另存随记';
            draftChanged();
          }
          message.textContent = error.message;
        }
      } finally {
        busy = false;
        for (const control of form.elements) control.disabled = false;
      }
    });
    return { render, forTask: task => open(taskContext(task)) };
  }

  window.studyNotes = { connect, describe };
})();
