(() => {
  'use strict';

  const minute = 60000;

  // Only persist boundaries. A sleeping computer or throttled tab should not
  // extend the session, and wall-clock corrections cannot subtract banked time.
  function elapsed(timer, now) {
    const delta = timer.since === null ? 0 : Math.max(0, now - timer.since);
    return Math.min(timer.duration, timer.elapsed + delta);
  }

  function update(data, expected, action, now) {
    const timer = data.timer;
    // Recheck within the studyRecords lock. Two tabs can wake up together.
    if (!timer || timer.id !== expected.id || timer.since !== expected.since ||
        timer.elapsed !== expected.elapsed) return '';
    const ms = elapsed(timer, now);
    if (action === 'cancel') {
      delete data.timer;
      return '已放弃本次专注。';
    }
    if (ms === timer.duration || action === 'end') {
      if (ms < 1000) throw new Error('专注不足 1 秒，可以选择放弃。');
      const { id, date, taskId, text } = timer;
      data.sessions.push({ id, date, taskId, text, ms });
      delete data.timer;
      return '本次专注已结束，已记录 ' + duration(ms) + '。';
    }
    if (action === 'toggle') {
      timer.elapsed = ms;
      timer.since = timer.since === null ? now : null;
    }
    return '';
  }

  function duration(ms) {
    const hours = Math.floor(ms / (60 * minute));
    const minutes = Math.floor(ms / minute) % 60;
    const seconds = Math.floor(ms / 1000) % 60;
    return [hours && hours + ' 小时', minutes && minutes + ' 分钟', seconds && seconds + ' 秒']
      .filter(Boolean).join(' ') || '0 分钟';
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { elapsed, update, duration };
  if (typeof document === 'undefined') return;

  // A desk and any number of editors can show the same running timer.
  // Update only their displays every second. Storage is read on state changes.
  function countdown(display, finish) {
    const title = document.title;
    let timeout;
    function tick(timer) {
      clearTimeout(timeout);
      if (!timer) {
        document.title = title;
        return;
      }
      const ms = elapsed(timer, Date.now());
      const left = Math.ceil((timer.duration - ms) / 1000);
      const digits = n => String(n).padStart(2, '0');
      const text = (timer.since === null ? '已暂停 ' : '') + digits(Math.floor(left / 60)) + ':' + digits(left % 60);
      document.title = text + ' · ' + title;
      display(text, ms);
      if (!left) finish();
      else if (timer.since !== null) {
        timeout = setTimeout(() => tick(timer), (timer.duration - ms - 1) % 1000 + 1);
      }
    }
    return tick;
  }

  function connectEditor(button) {
    const store = window.studyRecords;
    let timer;
    let busy = false;
    const tick = countdown(text => {
      button.textContent = timer.since === null ? text + ' · 继续' : '专注 ' + text + ' · 暂停';
    }, () => change('finish'));

    function refresh() {
      let data;
      try { data = store.read(); } catch {
        tick(null);
        button.hidden = true;
        return;
      }
      const previous = timer;
      timer = data.timer;
      if (timer) {
        button.title = timer.text || '自由专注';
        button.hidden = false;
      } else if (previous) {
        const saved = data.sessions.find(item => item.id === previous.id);
        button.hidden = !saved;
        if (saved) {
          button.textContent = '专注结束 · ' + duration(saved.ms);
          button.title = '关闭提示';
        }
      }
      tick(timer);
    }

    async function change(action) {
      if (busy || !timer) return;
      const expected = timer;
      busy = true;
      try {
        await store.edit(data => update(data, expected, action, Date.now()));
      } catch {
        tick(null);
        button.textContent = '计时未保存 · 重试';
        button.title = '检查浏览器的本地存储权限和空间';
        return;
      } finally {
        busy = false;
      }
      refresh();
    }

    button.addEventListener('click', () => {
      if (timer) change('toggle');
      else button.hidden = true;
    });
    window.addEventListener('storage', event => {
      if (event.key === store.key || event.key === null) refresh();
    });
    window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    refresh();
  }

  const editorButton = document.querySelector('[data-editor-focus]');
  if (editorButton) connectEditor(editorButton);

  function connect(refresh) {
    const { shanghaiDate } = window.careerCalendar;
    const root = document.querySelector('[data-focus]');
    const form = root.querySelector('form');
    const target = form.elements.namedItem('target');
    const minutes = form.elements.namedItem('minutes');
    const state = root.querySelector('[data-focus-state]');
    const active = root.querySelector('[data-focus-active]');
    const progress = root.querySelector('progress');
    const pause = root.querySelector('[data-focus-pause]');
    const message = document.querySelector('[data-focus-message]');
    const link = document.querySelector('[data-focus-link]');
    let timer;
    let completed;
    let busy = false;
    let failed = false;

    async function change(edit) {
      if (busy) return;
      busy = true;
      failed = false;
      let result = '';
      try {
        await window.studyRecords.edit(data => { result = edit(data, Date.now()); });
        message.textContent = result;
      } catch (error) {
        message.textContent = error.message;
        failed = true;
      } finally {
        busy = false;
        refresh();
      }
    }

    function act(action) {
      const expected = timer;
      if (!expected) return;
      if (action === 'cancel' && !window.confirm('放弃这次专注？这段时间将不计入统计。')) return;
      change((data, now) => update(data, expected, action, now));
    }

    const tick = countdown((text, ms) => {
      state.textContent = text;
      link.querySelector('strong').textContent = text;
      progress.value = ms;
    }, () => { if (!failed) act('finish'); });

    function syncLink() {
      if (!document.querySelector('#today').hidden) completed = null;
      link.hidden = !timer && !completed || !document.querySelector('#today').hidden;
      link.querySelector('span').textContent = completed ? '专注结束 · 查看记录' : '返回专注计时';
      if (completed) link.querySelector('strong').textContent = duration(completed.ms);
      tick(timer);
    }

    function render(data, tasks, today) {
      const previous = timer;
      timer = data.timer;
      form.hidden = !!timer;
      active.hidden = !timer;
      root.classList.toggle('is-timing', !!timer);
      if (timer) {
        completed = null;
        if (timer.id !== previous?.id) {
          root.open = true;
          failed = false;
          message.textContent = '';
        }
        root.querySelector('[data-focus-name]').textContent = timer.text || '自由专注';
        progress.max = timer.duration;
        pause.textContent = timer.since === null ? '继续' : '暂停';
      } else {
        if (previous) completed = data.sessions.find(item => item.id === previous.id);
        const total = data.sessions.reduce((sum, item) => sum + (item.date === today ? item.ms : 0), 0);
        state.textContent = total ? '今日 ' + duration(total) : '开始一次专注';
        const selected = target.value;
        target.replaceChildren(new Option('自由专注 · 可选择今天的任务', ''));
        for (const task of tasks) target.add(new Option(task.text, task.id));
        if (tasks.some(task => task.id === selected)) target.value = selected;
      }
      syncLink();
    }

    function markPreset() {
      for (const button of form.querySelectorAll('[data-minutes]')) {
        button.setAttribute('aria-pressed', String(button.dataset.minutes === minutes.value));
      }
    }
    for (const button of form.querySelectorAll('[data-minutes]')) {
      button.addEventListener('click', () => {
        minutes.value = button.dataset.minutes;
        markPreset();
      });
    }
    minutes.addEventListener('input', markPreset);
    markPreset();
    form.addEventListener('submit', event => {
      event.preventDefault();
      const taskId = target.value;
      const duration = minutes.valueAsNumber * minute;
      change((data, now) => {
        if (data.timer) throw new Error('已有专注正在进行。');
        const date = shanghaiDate(new Date(now));
        const task = data.tasks.find(item => item.id === taskId && item.date === date);
        if (taskId && !task) throw new Error('任务已改期或移除，请重新选择。');
        data.timer = {
          id: crypto.randomUUID(), taskId, text: task?.text || '', date, duration, elapsed: 0, since: now
        };
        return '';
      });
    });
    pause.addEventListener('click', () => act('toggle'));
    root.querySelector('[data-focus-end]').addEventListener('click', () => act('end'));
    root.querySelector('[data-focus-cancel]').addEventListener('click', () => act('cancel'));
    link.addEventListener('click', () => { root.open = true; });
    window.addEventListener('hashchange', syncLink);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) syncLink(); });
    return render;
  }

  window.studyFocus = { connect, duration };
})();
