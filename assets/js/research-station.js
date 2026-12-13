/* A deterministic teaching experiment. No model, database or network requests. */
(() => {
  'use strict';

  const predictions = ['metric', 'syntax', 'same'];
  const diagnoses = ['retrieval', 'generation', 'execution'];
  const repairs = ['source', 'syntax', 'wording'];
  const reviewFields = ['observation', 'reason', 'verification'];

  function validMonth(month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Invalid experiment month');
    return month;
  }

  function calculate(orders, month, field) {
    validMonth(month);
    if (!['paid_cents', 'gross_cents'].includes(field)) throw new Error('Unknown metric');
    const rows = orders.filter(order => order.status === 'paid' && order.date.startsWith(month + '-'));
    let cents = 0;
    rows.forEach(order => {
      if (!Number.isSafeInteger(order[field]) || order[field] < 0) throw new Error('Invalid amount');
      cents += order[field];
      if (!Number.isSafeInteger(cents)) throw new Error('Amount overflow');
    });
    return { cents, ids: rows.map(order => order.id) };
  }

  function sqlFor(month, field) {
    validMonth(month);
    if (!['paid_cents', 'gross_cents'].includes(field)) throw new Error('Unknown metric');
    const parts = month.split('-').map(Number);
    const nextMonth = parts[1] === 12
      ? String(parts[0] + 1) + '-01'
      : String(parts[0]) + '-' + String(parts[1] + 1).padStart(2, '0');
    return 'SELECT SUM(' + field + ') / 100.0 AS sales\n' +
      'FROM demo_orders\n' +
      "WHERE order_date >= '" + month + "-01'\n" +
      "  AND order_date < '" + nextMonth + "-01'\n" +
      "  AND status = 'paid';";
  }

  function createSession() {
    return { step: 0, maxStep: 0, prediction: '', injected: false, diagnosis: '', repair: '', attempted: false, repaired: false };
  }

  function reduceSession(state, action) {
    switch (action.type) {
      case 'PREDICT':
        return predictions.includes(action.value) ? { ...state, prediction: action.value } : state;
      case 'NEXT':
        if ((state.step === 0 && state.prediction) || (state.step === 2 && state.diagnosis) ||
            (state.step === 3 && state.repaired)) {
          const step = state.step + 1;
          return { ...state, step, maxStep: Math.max(step, state.maxStep) };
        }
        return state;
      case 'INJECT':
        return state.step === 1
          ? { ...state, step: 2, maxStep: 2, injected: true, diagnosis: '', repair: '', attempted: false, repaired: false }
          : state;
      case 'DIAGNOSE':
        return state.step === 2 && diagnoses.includes(action.value) ? { ...state, diagnosis: action.value } : state;
      case 'SELECT_REPAIR':
        return state.step === 3 && repairs.includes(action.value)
          ? { ...state, repair: action.value, attempted: false, repaired: false, maxStep: 3 }
          : state;
      case 'APPLY_REPAIR':
        if (state.step !== 3 || !state.repair) return state;
        return { ...state, attempted: true, repaired: state.repair === 'source', maxStep: state.repair === 'source' ? 4 : 3 };
      case 'NAVIGATE':
        return Number.isInteger(action.step) && action.step >= 0 && action.step <= state.maxStep
          ? { ...state, step: action.step }
          : state;
      case 'RESET':
        return createSession();
      default:
        return state;
    }
  }

  function sanitizeReviews(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid review');
    return Object.fromEntries(reviewFields.map(field => [field, typeof value[field] === 'string' ? value[field].slice(0, 1500) : '']));
  }

  function reviewMarkdown(config, state, reviews, date) {
    const normal = calculate(config.orders, config.month, 'paid_cents');
    const fault = calculate(config.orders, config.month, 'gross_cents');
    const amount = cents => (cents / 100).toFixed(2) + ' 元';
    const predictionLabels = {
      metric: 'SQL 可能成立，但统计口径变了',
      syntax: 'SQL 一定会报语法错误',
      same: '两份资料不会影响结果'
    };
    return [
      '# 故障实验复盘：' + config.title, '', '导出日期：' + date,
      '示例问题：' + config.question, '',
      '> 本实验使用虚构订单与固定规则，在浏览器内演示；不代表真实项目或模型的运行记录。', '',
      '## 实验记录', '',
      '- 我的预测：' + (predictionLabels[state.prediction] || '未选择'),
      '- 故障是否注入：' + (state.injected ? '是' : '否'),
      '- 正常口径：' + config.normal_source,
      '- 注入资料：' + config.fault_source,
      '- 基线计算：' + amount(normal.cents),
      '- 错误口径计算：' + amount(fault.cents),
      '- 计入订单：' + normal.ids.join('、'),
      '- 本次修复是否恢复基线：' + (state.repaired ? '是；已换回正确指标说明' : '尚未验证成功'), '',
      '## 我观察到了什么', '', reviews.observation || '尚未填写', '',
      '## 为什么会出错', '', reviews.reason || '尚未填写', '',
      '## 如何验证修复有效', '', reviews.verification || '尚未填写', '',
      '## 进一步学习', '', '- 关联项目：' + config.project_url,
      '- 项目复盘：' + config.article_url, ''
    ].join('\n');
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { calculate, sqlFor, createSession, reduceSession, sanitizeReviews, reviewMarkdown };
  }
  if (typeof document === 'undefined') return;
  const root = document.querySelector('[data-research-station]');
  if (!root) return;
  // Chirpy uses the layout name for pages outside its tab collection.
  const topbar = document.getElementById('topbar-title');
  const title = document.querySelector('#breadcrumb > span:last-child');
  if (topbar && title) topbar.textContent = title.textContent.trim();
  const dialog = root.querySelector('[data-lab-dialog]');
  const guide = root.querySelector('#fault-lab-guide');
  let config;
  try {
    config = JSON.parse(root.querySelector('[data-lab-config]').textContent);
    calculate(config.orders, config.month, 'paid_cents');
    calculate(config.orders, config.month, 'gross_cents');
  } catch {
    // The ordinary anchor links and static text guide remain usable.
    return;
  }

  let state = createSession();
  let reviews = sanitizeReviews({});
  let storageAvailable = true;
  let opener = null;
  const key = 'research-station:' + config.id + ':review:v1';
  const panels = Array.from(dialog.querySelectorAll('[data-lab-panel]'));
  const stepButtons = Array.from(dialog.querySelectorAll('[data-lab-step]'));
  const saveStatus = dialog.querySelector('[data-lab-save-status]');
  const normal = calculate(config.orders, config.month, 'paid_cents');
  const fault = calculate(config.orders, config.month, 'gross_cents');
  const money = cents => new Intl.NumberFormat('zh-CN', {
    style: 'currency', currency: 'CNY', minimumFractionDigits: 2
  }).format(cents / 100);
  const show = (selector, text) => { dialog.querySelector(selector).textContent = text; };

  try {
    const raw = localStorage.getItem(key);
    if (raw) reviews = sanitizeReviews(JSON.parse(raw));
    saveStatus.textContent = Object.values(reviews).some(Boolean)
      ? '已恢复保存在当前浏览器的复盘。'
      : '填写后会自动保存在当前浏览器。';
  } catch {
    storageAvailable = false;
    saveStatus.textContent = '未能读取本地复盘。本次仍可填写，请在离开前导出。';
  }
  dialog.querySelectorAll('[data-lab-review]').forEach(field => {
    field.value = reviews[field.dataset.labReview];
    field.addEventListener('input', () => {
      reviews[field.dataset.labReview] = field.value.slice(0, 1500);
      if (!storageAvailable) return;
      try {
        localStorage.setItem(key, JSON.stringify(reviews));
        saveStatus.textContent = '已保存在当前浏览器。';
      } catch {
        storageAvailable = false;
        saveStatus.textContent = '本次内容未能保存，请在离开前导出复盘。';
      }
    });
  });

  show('[data-normal-total]', money(normal.cents));
  show('[data-fault-total]', money(fault.cents));
  show('[data-total-difference]', money(fault.cents - normal.cents));
  show('[data-normal-sql]', sqlFor(config.month, 'paid_cents'));
  show('[data-fault-sql]', sqlFor(config.month, 'gross_cents'));
  const rows = dialog.querySelector('[data-order-rows]');
  config.orders.forEach(order => {
    const included = normal.ids.includes(order.id);
    const tr = document.createElement('tr');
    tr.classList.toggle('is-excluded', !included);
    [order.id, order.date, order.status === 'paid' ? '已支付' : '已取消',
      money(order.gross_cents), money(order.paid_cents), included ? '是' : '否'].forEach(value => {
      const td = document.createElement('td');
      td.textContent = value;
      tr.appendChild(td);
    });
    rows.appendChild(tr);
  });

  const diagnosisFeedback = {
    retrieval: '这次偏差从检索资料开始：后续选择了与问题不符的指标字段。',
    generation: '字段选择出现在生成阶段；再向前看，这次提供给它的指标说明已经变了。',
    execution: '计算遵循了选定字段。这个案例的偏差要追溯到更早的资料口径。'
  };
  const repairFeedback = {
    source: '正确指标说明对应实付字段；相同订单和范围下，计算结果恢复为基线。',
    syntax: '语法检查没有改变指标说明和字段，仍按订单原价统计，口径偏差还在。',
    wording: '只改回答措辞没有改变计算依据，结果仍偏离实付金额的基线。'
  };

  function render(previousStep) {
    root.dataset.labState = state.repaired ? 'repaired' : state.injected ? 'fault' : 'normal';
    root.querySelector('[data-scene-status]').textContent = state.repaired
      ? '实验中：已恢复正常口径'
      : state.injected ? '实验中：资料口径发生变化' : '研究站已就绪';
    panels.forEach(panel => { panel.hidden = Number(panel.dataset.labPanel) !== state.step; });
    stepButtons.forEach((button, index) => {
      button.disabled = index > state.maxStep;
      button.classList.toggle('is-complete', index < state.maxStep);
      if (index === state.step) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    const names = { 'lab-prediction': 'prediction', 'lab-diagnosis': 'diagnosis', 'lab-repair': 'repair' };
    Object.entries(names).forEach(([name, field]) => {
      dialog.querySelectorAll('input[name="' + name + '"]').forEach(input => { input.checked = input.value === state[field]; });
    });
    dialog.querySelectorAll('[data-lab-next]').forEach(button => {
      const step = Number(button.closest('[data-lab-panel]').dataset.labPanel);
      button.disabled = step === 0 ? !state.prediction : step === 2 ? !state.diagnosis : !state.repaired;
      if (step === 3) button.hidden = !state.repaired;
    });
    dialog.querySelector('[data-apply-repair]').disabled = !state.repair;
    dialog.querySelector('[data-repair-result]').hidden = !state.attempted;
    show('[data-diagnosis-feedback]', diagnosisFeedback[state.diagnosis] || '');
    show('[data-repair-label]', state.repaired ? '已恢复基线' : '口径偏差仍在');
    show('[data-repair-total]', money(state.repaired ? normal.cents : fault.cents));
    show('[data-repair-feedback]', repairFeedback[state.repair] || '');
    const messages = [
      '第 1 步：先记录你的预测。',
      '第 2 步：只改变指标说明，其他条件保持一致。',
      '第 3 步：比较资料、字段和计算结果。',
      '第 4 步：每次从同一份错误资料开始，检验修复方式。',
      '第 5 步：留下你的解释、证据和下一步。'
    ];
    show('[data-lab-status]', messages[state.step]);
    if (previousStep !== undefined && previousStep !== state.step && dialog.open) {
      const heading = panels[state.step].querySelector('h4');
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      dialog.scrollTop = 0;
    }
  }

  function dispatch(action) {
    const previousStep = state.step;
    state = reduceSession(state, action);
    render(previousStep);
  }

  function openLab(event) {
    if (event) event.preventDefault();
    if (typeof dialog.showModal !== 'function') {
      guide.open = true;
      guide.scrollIntoView();
      return;
    }
    opener = event ? event.currentTarget : null;
    if (!dialog.open) dialog.showModal();
    document.body.classList.add('station-lab-open');
    render();
    dialog.querySelector('#lab-title').focus({ preventScroll: true });
    try { history.replaceState(null, '', location.pathname + location.search + '#fault-lab'); } catch { /* Optional deep link. */ }
  }

  root.querySelectorAll('[data-open-lab]').forEach(link => link.addEventListener('click', openLab));
  dialog.querySelector('[data-close-lab]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    document.body.classList.remove('station-lab-open');
    if (location.hash === '#fault-lab') {
      try { history.replaceState(null, '', location.pathname + location.search); } catch { /* Optional deep link. */ }
    }
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  });
  stepButtons.forEach(button => button.addEventListener('click', () => dispatch({ type: 'NAVIGATE', step: Number(button.dataset.labStep) })));
  dialog.querySelectorAll('[data-lab-next]').forEach(button => button.addEventListener('click', () => dispatch({ type: 'NEXT' })));
  dialog.querySelector('[data-inject-fault]').addEventListener('click', () => dispatch({ type: 'INJECT' }));
  dialog.querySelectorAll('input[name="lab-prediction"]').forEach(input => input.addEventListener('change', () => dispatch({ type: 'PREDICT', value: input.value })));
  dialog.querySelectorAll('input[name="lab-diagnosis"]').forEach(input => input.addEventListener('change', () => dispatch({ type: 'DIAGNOSE', value: input.value })));
  dialog.querySelectorAll('input[name="lab-repair"]').forEach(input => input.addEventListener('change', () => dispatch({ type: 'SELECT_REPAIR', value: input.value })));
  dialog.querySelector('[data-apply-repair]').addEventListener('click', () => dispatch({ type: 'APPLY_REPAIR' }));
  dialog.querySelector('[data-reset-lab]').addEventListener('click', () => dispatch({ type: 'RESET' }));
  dialog.querySelector('[data-export-lab]').addEventListener('click', () => {
    const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
    const markdown = reviewMarkdown(config, state, reviews, date);
    const url = URL.createObjectURL(new Blob(['\ufeff', markdown], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = '故障实验复盘-' + config.id + '-' + date + '.md';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    saveStatus.textContent = storageAvailable ? '已导出；复盘仍保留在当前浏览器。' : '已导出本次复盘。';
  });
  window.addEventListener('hashchange', () => {
    if (location.hash === '#fault-lab') openLab();
    else if (dialog.open) dialog.close();
  });
  render();
  if (location.hash === '#fault-lab') openLab();
})();
