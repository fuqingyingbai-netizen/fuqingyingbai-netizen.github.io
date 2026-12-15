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
        timer.elapsed !== expected.elapsed || timer.duration !== expected.duration) return '';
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
      if (ms === timer.duration) {
        const end = timer.since + (timer.duration - timer.elapsed);
        data.rest = { id, until: end + preferences(data).rest * minute };
      }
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

  function preferences(data) {
    const p = data.focusPrefs || {};
    return {
      auto: p.auto !== false,
      work: Number.isInteger(p.work) && p.work >= 1 && p.work <= 180 ? p.work : 45,
      rest: Number.isInteger(p.rest) && p.rest >= 1 && p.rest <= 60 ? p.rest : 5,
      desktop: p.desktop === true
    };
  }

  function start(data, date, now, id, work, taskId = '', automatic = false) {
    if (data.timer) return false;
    const task = data.tasks.find(item => item.id === taskId && item.date === date);
    if (taskId && !task) throw new Error('任务已改期或移除，请重新选择。');
    delete data.rest;
    data.timer = {
      id, taskId, text: task?.text || '', date, duration: work * minute,
      elapsed: 0, since: now, automatic
    };
    return true;
  }

  // Ignore the gap after the last window closed. A quick reload keeps the round.
  function enter(data, date, now, id, closed) {
    const timer = data.timer;
    if (timer?.automatic && timer.since !== null && closed?.id === timer.id &&
        closed.since === timer.since && closed.at >= timer.since && closed.at <= now) {
      const ms = elapsed(timer, closed.at);
      if (now - closed.at < minute && ms < timer.duration && timer.date === date) {
        timer.since += now - closed.at;
        return;
      }
      update(data, timer, ms < 1000 ? 'cancel' : 'end', closed.at);
    }
    if (data.timer && elapsed(data.timer, now) === data.timer.duration) {
      update(data, data.timer, 'finish', now);
    }
    if (data.timer || data.rest?.until > now) return;
    delete data.rest;
    const p = preferences(data);
    if (p.auto) start(data, date, now, id, p.work, '', true);
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { elapsed, update, duration, preferences, enter, start };
  }
  if (typeof document === 'undefined') return;

  const store = window.studyRecords;
  const closeKey = 'career-window:focus-closed:v1';
  let current;
  let leaving = false;
  window.addEventListener('pagehide', () => {
    leaving = true;
    if (current?.automatic && current.since !== null) {
      try {
        localStorage.setItem(closeKey, JSON.stringify({ id: current.id, since: current.since, at: Date.now() }));
      } catch { /* Continue using the saved timer if storage is unavailable. */ }
    }
  });
  // A remaining desk or editor keeps timing after a second window closes.
  window.addEventListener('storage', event => {
    if (event.key === closeKey && event.newValue && !leaving && current?.automatic) {
      try {
        if (JSON.parse(event.newValue).id === current.id && localStorage.getItem(closeKey) === event.newValue) {
          localStorage.removeItem(closeKey);
        }
      } catch { /* A missing close marker does not prevent timing. */ }
    }
  });
  window.addEventListener('pageshow', () => { leaving = false; });

  function readClose() {
    try { return JSON.parse(localStorage.getItem(closeKey)); } catch { return null; }
  }

  // Only the window that committed the transition may notify the user.
  async function notify(rest) {
    if (!rest || rest.until <= Date.now() || window.Notification?.permission !== 'granted') return;
    const title = '学习手帐 · 该休息了';
    const options = {
      body: '本轮专注已记录。起身活动一下，休息 ' + Math.ceil((rest.until - Date.now()) / minute) + ' 分钟吧。',
      tag: 'study-rest-' + rest.id
    };
    try {
      const notification = new Notification(title, options);
      notification.onclick = () => { window.focus(); notification.close(); };
    } catch {
      try {
        const registration = await navigator.serviceWorker?.getRegistration();
        await registration?.showNotification(title, options);
      } catch { /* The persistent in-page reminder remains available. */ }
    }
  }

  async function commit(edit) {
    let result, reminder;
    await store.edit(data => {
      const previous = data.rest?.id;
      result = edit(data, Date.now());
      if (data.rest && data.rest.id !== previous && preferences(data).desktop) reminder = data.rest;
    });
    if (reminder) void notify(reminder);
    return result;
  }

  function clockText(left) {
    const digits = n => String(n).padStart(2, '0');
    return digits(Math.floor(left / 60)) + ':' + digits(left % 60);
  }

  // Only update the display on each tick. Background throttling never adds time.
  function countdown(display, finish, showRest) {
    const title = document.title;
    let timeout;
    function tick(timer, rest) {
      clearTimeout(timeout);
      current = timer;
      if (!timer) {
        document.title = title;
        if (rest) {
          const left = Math.max(0, Math.ceil((rest.until - Date.now()) / 1000));
          const text = left ? '休息 ' + clockText(left) : '休息结束';
          document.title = text + ' · ' + title;
          showRest(text, left);
          if (left) timeout = setTimeout(() => tick(null, rest), 1000);
        }
        return;
      }
      const ms = elapsed(timer, Date.now());
      const left = Math.ceil((timer.duration - ms) / 1000);
      const text = (timer.since === null ? '已暂停 ' : '') + clockText(left);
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
    let timer, dismissedRest;
    let busy = false;
    const tick = countdown(text => {
      button.textContent = timer.since === null ? text + ' · 继续' : '专注 ' + text + ' · 暂停';
    }, () => change('finish'), text => {
      button.hidden = false;
      button.textContent = '专注结束 · ' + text;
      button.title = '关闭提示';
    });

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
      } else if (!data.rest) {
        button.hidden = true;
      }
      tick(timer, data.rest?.id === dismissedRest ? null : data.rest);
    }

    async function change(action) {
      if (busy || !timer) return;
      const expected = timer;
      busy = true;
      try {
        await commit((data, now) => update(data, expected, action, now));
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
      else {
        try { dismissedRest = store.read().rest?.id; } catch { /* Dismiss locally. */ }
        tick(null);
        button.hidden = true;
      }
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
    const form = root.querySelector('[data-focus-form]');
    const target = root.querySelector('[data-focus-target]');
    const minutes = form.elements.namedItem('minutes');
    const state = root.querySelector('[data-focus-state]');
    const active = root.querySelector('[data-focus-active]');
    const progress = root.querySelector('progress');
    const pause = root.querySelector('[data-focus-pause]');
    const message = document.querySelector('[data-focus-message]');
    const link = document.querySelector('[data-focus-link]');
    const settings = root.querySelector('[data-focus-settings]');
    const status = root.querySelector('[data-focus-status]');
    const desktop = root.querySelector('[data-focus-notify]');
    const hint = root.querySelector('[data-focus-notify-hint]');
    const banner = document.querySelector('[data-focus-rest]');
    const next = banner.querySelector('[data-rest-next]');
    const dismiss = banner.querySelector('[data-rest-dismiss]');
    let timer, rest, prefs, completed;
    let busy = false;
    let failed = false;
    let entered = false;

    async function change(edit) {
      if (busy) return;
      busy = true;
      failed = false;
      try {
        const result = await commit(edit);
        if (result !== undefined) message.textContent = result;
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
    }, () => { if (!failed) act('finish'); }, (text, left) => {
      state.textContent = text;
      banner.querySelector('[data-rest-left]').textContent = left ? clockText(left) : '';
      const title = banner.querySelector('[data-rest-title]');
      const heading = left ? '本轮已记录，休息一下吧' : '休息结束';
      if (title.textContent !== heading) {
        title.textContent = heading;
        banner.querySelector('[data-rest-tip]').textContent = left
          ? '离开屏幕，起身活动一下。休息时间不计入专注。'
          : '准备好了再开始下一轮，计时不会自动重启。';
        next.textContent = left ? '跳过休息并开始' : '开始下一轮';
      }
    });

    function syncLink() {
      const todayHidden = document.querySelector('#today').hidden;
      if (!todayHidden) completed = null;
      link.hidden = !todayHidden || !!rest || (!timer && !completed);
      link.querySelector('span').textContent = completed ? '专注结束 · 查看记录' : '返回专注计时';
      if (completed) link.querySelector('strong').textContent = duration(completed.ms);
      if (entered) tick(timer, rest);
    }

    function showPermission() {
      const permission = window.Notification?.permission;
      const enabled = permission === 'granted' && prefs.desktop;
      desktop.hidden = !permission || permission === 'denied';
      desktop.textContent = enabled ? '关闭桌面提醒' : '开启桌面提醒';
      hint.textContent = enabled ? '到点提醒你休息' : permission === 'denied'
        ? '浏览器已阻止通知，仍会在手帐内提醒。'
        : permission ? '当前仅在手帐内提醒' : '当前浏览器使用手帐内提醒';
    }

    function render(data, tasks, today) {
      const previous = timer;
      timer = data.timer;
      rest = timer ? null : data.rest;
      const p = preferences(data);
      if (!prefs || prefs.auto !== p.auto || prefs.rest !== p.rest || prefs.work !== p.work) {
        settings.elements.auto.checked = p.auto;
        settings.elements.work.value = p.work;
        settings.elements.rest.value = p.rest;
        minutes.value = p.work;
        markPreset();
      }
      prefs = p;
      showPermission();
      banner.hidden = !rest;
      form.hidden = !!timer;
      active.hidden = !timer;
      root.classList.toggle('is-timing', !!timer);
      root.querySelector('[data-focus-label]').textContent = timer?.automatic ? '自动专注' : '专注计时';
      const selected = timer ? timer.taskId : target.value;
      target.replaceChildren(new Option('自由专注 · 可关联今天的任务', ''));
      for (const task of tasks) target.add(new Option(task.text, task.id));
      if (timer?.taskId && !tasks.some(task => task.id === selected)) {
        target.add(new Option(timer.text, timer.taskId));
      }
      target.value = selected;
      if (target.selectedIndex < 0) target.selectedIndex = 0;
      if (timer) {
        completed = null;
        if (timer.id !== previous?.id) {
          if (!timer.automatic) root.open = true;
          failed = false;
          message.textContent = '';
        }
        progress.max = timer.duration;
        pause.textContent = timer.since === null ? '继续' : '暂停';
      } else {
        if (previous) completed = data.sessions.find(item => item.id === previous.id);
        const total = data.sessions.reduce((sum, item) => sum + (item.date === today ? item.ms : 0), 0);
        state.textContent = total ? '今日 ' + duration(total) : '开始一次专注';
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
    target.addEventListener('change', () => {
      if (!timer) return;
      const id = timer.id;
      const taskId = target.value;
      change(data => {
        if (data.timer?.id !== id) return;
        const task = data.tasks.find(item => item.id === taskId && item.date === data.timer.date);
        if (taskId && !task) throw new Error('本轮与任务日期不同，请重新选择。');
        data.timer.taskId = taskId;
        data.timer.text = task?.text || '';
      });
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      const taskId = target.value;
      const work = minutes.valueAsNumber;
      change((data, now) => {
        if (!start(data, shanghaiDate(new Date(now)), now, crypto.randomUUID(), work, taskId)) {
          throw new Error('已有专注正在进行。');
        }
        return '';
      });
    });
    settings.addEventListener('submit', event => {
      event.preventDefault();
      const auto = settings.elements.auto.checked;
      const work = settings.elements.work.valueAsNumber;
      const restMinutes = settings.elements.rest.valueAsNumber;
      const id = timer?.id;
      change((data, now) => {
        const old = preferences(data);
        data.focusPrefs = { ...old, auto, work, rest: restMinutes };
        let info = auto ? '下次打开会自动计时。' : '已关闭自动开始。';
        if (data.timer) {
          if (old.work !== work && data.timer.id === id && data.timer.automatic && elapsed(data.timer, now) < work * minute) {
            data.timer.duration = work * minute;
            info += '本轮已调整为 ' + work + ' 分钟。';
          } else info += '本轮专注时长不变。';
        }
        status.textContent = info;
      });
    });
    desktop.addEventListener('click', async () => {
      let permission = window.Notification?.permission;
      if (permission === 'default') {
        try { permission = await Notification.requestPermission(); } catch { permission = 'denied'; }
      }
      if (permission !== 'granted') {
        showPermission();
        status.textContent = '未开启桌面通知，仍会在手帐内提醒。';
        return;
      }
      const enabled = !prefs.desktop;
      change(data => {
        data.focusPrefs = { ...preferences(data), desktop: enabled };
        status.textContent = enabled ? '已开启桌面提醒，请保持手帐打开。' : '已关闭桌面提醒。';
      });
    });
    function leaveRest(resume) {
      const id = rest?.id;
      if (!id) return;
      change((data, now) => {
        if (data.rest?.id !== id) return;
        delete data.rest;
        if (resume) {
          const p = preferences(data);
          start(data, shanghaiDate(new Date(now)), now, crypto.randomUUID(), p.work, '', p.auto);
        }
        return '';
      });
    }
    next.addEventListener('click', () => leaveRest(true));
    dismiss.addEventListener('click', () => leaveRest(false));
    pause.addEventListener('click', () => act('toggle'));
    root.querySelector('[data-focus-end]').addEventListener('click', () => act('end'));
    root.querySelector('[data-focus-cancel]').addEventListener('click', () => act('cancel'));
    link.addEventListener('click', () => { root.open = true; });
    window.addEventListener('hashchange', syncLink);

    function openDesk() {
      if (entered || document.hidden) return;
      entered = true;
      change((data, now) => {
        enter(data, shanghaiDate(new Date(now)), now, crypto.randomUUID(), readClose());
      });
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      if (!entered) openDesk();
      else { showPermission(); syncLink(); }
    });
    window.addEventListener('pageshow', event => {
      if (event.persisted) { entered = false; openDesk(); }
    });
    queueMicrotask(openDesk);
    return render;
  }

  window.studyFocus = { connect, duration };
})();
