(() => {
  'use strict';
  const root = document.querySelector('[data-plan-window]');
  if (!root && !document.querySelector('.literature-editor')) return;
  const appearanceSelect = document.querySelector('[data-window-appearance]');
  const appearanceKey = 'career-window:appearance:v1';
  function applyAppearance(value) {
    const appearance = ['light','dark'].includes(value) ? value : 'system';
    document.documentElement.dataset.appearance = appearance;
    if (appearanceSelect) appearanceSelect.value = appearance;
  }
  try { applyAppearance(localStorage.getItem(appearanceKey)); } catch { applyAppearance('system'); }
  appearanceSelect?.addEventListener('change', () => {
    applyAppearance(appearanceSelect.value);
    try { localStorage.setItem(appearanceKey,appearanceSelect.value); } catch { /* Appearance still works for this window. */ }
  });
  window.addEventListener('storage', event => {
    if (event.key === appearanceKey || event.key === null) applyAppearance(event.newValue);
  });
  if (!root || !window.careerCalendar) return;
  const { shanghaiDate, scheduleForDate } = window.careerCalendar;
  const nav = document.querySelector('[data-window-views]');
  const compactLink = document.querySelector('[data-compact-link]');
  compactLink.addEventListener('click', event => {
    if (location.hash === '#compact' || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
        !window.matchMedia('(min-width: 52rem) and (pointer: fine)').matches) return;
    // In an already narrow window or when popups are blocked, the same URL
    // switches layout in place. The full desk keeps its filters and inputs.
    const popup = window.open(compactLink.href, 'study-today', 'popup,width=390,height=560');
    if (popup) {
      event.preventDefault();
      popup.opener = null;
      popup.focus();
    }
  });
  function switchView() {
    const section = location.hash.slice(1);
    const compact = section === 'compact';
    nav.closest('.plan-window').classList.toggle('is-compact', compact);
    compactLink.href = compact ? '#today' : '#compact';
    compactLink.title = compact ? '展开完整手帐' : '打开今日小窗';
    compactLink.querySelector('span').textContent = compact ? '展开手帐' : '小窗';
    const active = [...nav.querySelectorAll('a')].find(link => link.hash === location.hash);
    const target = active ? section : 'today';
    for (const link of nav.querySelectorAll('a')) {
      const page = document.getElementById(link.hash.slice(1));
      page.hidden = page.id !== target;
      if (page.hidden) link.removeAttribute('aria-current');
      else link.setAttribute('aria-current', 'page');
    }
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', switchView);
  nav.hidden = false;
  switchView();
  const more = root.querySelector('.window-more');
  more?.addEventListener('keydown', event => {
    if (event.key === 'Escape' && more.open) { event.preventDefault(); more.open = false; more.querySelector('summary').focus(); }
  });
  document.addEventListener('click', event => { if (more?.open && !more.contains(event.target)) more.open = false; });
  const weeks = [...root.querySelectorAll('[data-week]')];
  const dates = weeks.map(week => week.dataset);
  const select = root.querySelector('[data-window-select]');
  const previous = root.querySelector('[data-window-prev]');
  const next = root.querySelector('[data-window-next]');
  const current = root.querySelector('[data-window-current]');
  let today = shanghaiDate();
  let calendar = scheduleForDate(dates, today);
  let selected = calendar.index;
  let followingCurrent = true;
  if (selected < 0) return;
  const onBreak = () => followingCurrent && calendar.status === 'paused';
  function render() {
    const paused = onBreak();
    weeks.forEach((week, i) => { week.hidden = paused || i !== selected; });
    select.value = paused ? '' : weeks[selected].dataset.week;
    root.querySelector('[data-window-progress-wrap]').hidden = paused;
    previous.disabled = !paused && selected === 0;
    next.disabled = selected === weeks.length - 1;
    const tasks = [...weeks[selected].querySelectorAll('[data-task]')];
    const done = tasks.filter(task => task.checked).length;
    root.querySelector('[data-window-progress-text]').textContent = `${done} / ${tasks.length}`;
    const percent = root.querySelector('[data-window-percent]');
    if (percent) percent.textContent = `${Math.round(done / tasks.length * 100)}%`;
    const progress = root.querySelector('[data-window-progress]');
    progress.max = tasks.length;
    progress.value = done;
    const inCurrent = calendar.status === 'active' && selected === calendar.index;
    const progressLabel = root.querySelector('[data-window-progress-label]');
    if (progressLabel) progressLabel.textContent = inCurrent ? '本周进度' : '所选周进度';
    const context = {
      active: '',
      paused: '今天没有学习安排。',
      weekend: '周末可休息或复盘，周一切换到新一周。',
      buffer: '这周为机动周，可补做或复验最近一周的任务。',
      upcoming: '本期尚未开始，先查看第 1 周。',
      finished: '本期已结束，仍可回顾与复盘。'
    };
    root.querySelector('[data-window-context]').textContent = paused || (calendar.status !== 'paused' && selected === calendar.index)
      ? context[calendar.status] : '正在查看其他周，点击“本周”返回。';
    current.setAttribute('aria-pressed', String(followingCurrent));
  }
  function move(index) {
    selected = Math.max(0, Math.min(weeks.length - 1, index));
    followingCurrent = false;
    render();
  }
  previous.addEventListener('click', () => { move(onBreak() ? selected : selected - 1); if (previous.disabled) select.focus(); });
  next.addEventListener('click', () => { move(selected + 1); if (next.disabled) select.focus(); });
  select.addEventListener('change', () => move(weeks.findIndex(week => week.dataset.week === select.value)));
  current.addEventListener('click', () => { followingCurrent = true; selected = calendar.index; render(); });
  root.addEventListener('plan-progress', render);
  function refreshDate() {
    const updated = shanghaiDate();
    if (updated !== today) {
      today = updated;
      calendar = scheduleForDate(dates, today);
      if (followingCurrent) selected = calendar.index;
    }
    render();
  }
  window.addEventListener('focus', refreshDate);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshDate(); });
  window.setInterval(refreshDate,60000);
  root.querySelector('[data-window-nav]').hidden = false;
  render();
})();
