(() => {
  'use strict';

  const store = window.studyRecords;
  const library = window.paperLibrary;
  const planner = window.careerPlanner;
  const planId = document.querySelector('[data-plan-window]').dataset.planId;
  const file = document.querySelector('[data-desk-file]');
  const message = document.querySelector('[data-backup-message]');
  const format = 'study-desk-backup';

  function planBackup(data) {
    return { format: 'career-planner-backup', version: 1, planId, data };
  }

  document.querySelector('[data-desk-download]').addEventListener('click', () => {
    try {
      const study = store.read();
      delete study.timer;
      delete study.rest;
      delete study.focusPrefs;
      const bundle = {
        format, version: 1, plan: planBackup(planner.state()), study,
        library: { version: 1, papers: library.read() }
      };
      store.download('学习手帐-' + window.careerCalendar.shanghaiDate() + '.json', JSON.stringify(bundle));
      message.textContent = '备份已下载，包含已保存的记录。';
    } catch (error) {
      message.textContent = error.message;
    }
  });

  function merge(bundle) {
    const plan = planner.validateBackup(planBackup(planner.parseStored(localStorage.getItem(planner.key))));
    plan.completed = [...new Set([...plan.completed, ...bundle.plan.completed])];
    for (const [week, review] of Object.entries(bundle.plan.reviews)) {
      if (!plan.reviews[week]?.trim()) plan.reviews[week] = review;
    }

    const papers = library.read();
    const ids = new Map(papers.map(paper => [paper.id, paper]));
    const sources = new Map(papers.filter(paper => paper.source).map(paper => [library.sourceKey(paper), paper]));
    const linked = new Map();
    for (const paper of bundle.papers) {
      const key = library.sourceKey(paper);
      const match = ids.get(paper.id) || sources.get(key);
      if (match) {
        linked.set(paper.id, match.id);
        continue;
      }
      papers.push(paper);
      if (key) sources.set(key, paper);
    }
    const study = store.read();
    const taskIds = new Set(study.tasks.map(item => item.id));
    const scheduled = new Set(study.tasks.map(item => item.source).filter(Boolean));
    for (const task of bundle.study.tasks) {
      if (taskIds.has(task.id) || scheduled.has(task.source)) continue;
      study.tasks.push(task);
      if (task.source) scheduled.add(task.source);
    }
    const logIds = new Set(study.logs.map(item => item.id));
    for (const log of bundle.study.logs) {
      if (logIds.has(log.id)) continue;
      study.logs.push({ ...log, paperId: linked.get(log.paperId) || log.paperId });
    }
    const noteIds = new Set(study.notes.map(item => item.id));
    for (const note of bundle.study.notes) {
      if (!noteIds.has(note.id)) study.notes.push(note);
    }
    const sessionIds = new Set(study.sessions.map(item => item.id));
    for (const session of bundle.study.sessions) {
      if (!sessionIds.has(session.id) && session.id !== study.timer?.id) study.sessions.push(session);
    }
    const entries = [
      [planner.key, plan],
      [library.key, { version: 1, papers }],
      [store.key, store.validate(study)]
    ];
    // Restore previously written keys on quota failure, without overwriting concurrent changes.
    const writes = [];
    try {
      for (const [key, data] of entries) {
        const before = localStorage.getItem(key);
        const after = JSON.stringify(data);
        if (after === before) continue;
        localStorage.setItem(key, after);
        writes.push({ key, before, after });
      }
    } catch {
      for (const { key, before, after } of writes.reverse()) {
        if (localStorage.getItem(key) !== after) continue;
        if (before === null) localStorage.removeItem(key);
        else localStorage.setItem(key, before);
      }
      throw new Error('存储空间不足或浏览器禁止保存，合并失败。');
    }
    for (const { key, before, after } of writes) {
      window.dispatchEvent(new StorageEvent('storage', {
        key, storageArea: localStorage, oldValue: before, newValue: after
      }));
    }
  }

  document.querySelector('[data-desk-import]').addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const selected = file.files[0];
    file.value = '';
    if (!selected) return;
    try {
      if (selected.size > 20 * 1024 * 1024) throw new Error();
      const raw = JSON.parse(await selected.text());
      if (raw.format !== format || raw.version !== 1) throw new Error();
      const plan = planner.validateBackup(raw.plan);
      const study = store.validate(raw.study);
      const papers = library.parse(JSON.stringify(raw.library));
      const counts = study.tasks.length + ' 条每日任务、' + papers.length + ' 篇文献、' +
        study.notes.length + ' 条随记、' + study.logs.length + ' 篇日志、' + study.sessions.length + ' 次专注';
      if (!window.confirm('合并周计划和 ' + counts + '？会合并已完成项，重复记录和复盘优先保留本地版本。')) return;
      await store.locked(store.key, () => store.locked(library.key, () => merge({ plan, study, papers })));
      message.textContent = '备份已合并，重复记录已跳过。';
    } catch {
      message.textContent = '合并失败。请检查备份格式、计划版本和浏览器存储空间。';
    }
  });
})();
