(() => {
  'use strict';

  window.studyComparison = function (view, editorPath, render, markdown) {
    const toggle = view.querySelector('[data-select-papers]');
    const tray = view.querySelector('[data-compare-selection]');
    const count = tray.querySelector('[data-selection-count]');
    const selected = tray.querySelector('[data-selected-papers]');
    const open = tray.querySelector('[data-compare-open]');
    const dialog = view.querySelector('[data-compare-dialog]');
    const columns = dialog.querySelector('[data-compare-columns]');
    const fields = [...dialog.querySelectorAll('[data-compare-field]')];
    const choices = new Map();
    let field = 'summary';

    function draw() {
      for (const button of fields) button.setAttribute('aria-pressed', String(button.dataset.compareField === field));
      columns.replaceChildren();
      columns.style.setProperty('--papers', choices.size);
      for (const paper of choices.values()) {
        const card = document.createElement('section');
        const title = document.createElement('a');
        title.textContent = paper.title + ' ↗';
        title.href = window.studyRecords.editorUrl(editorPath, paper.id);
        title.target = '_blank';
        title.rel = 'noopener';
        const text = document.createElement('p');
        text.tabIndex = 0;
        text.textContent = field === 'citation'
          ? [paper.citation, paper.tags, paper.source, paper.finished && '读完于 ' + paper.finished].filter(Boolean).join('\n\n') || '未填写文献信息'
          : paper[field] || '尚未填写，点击上方标题可打开笔记。';
        card.append(title, text);
        columns.append(card);
      }
      dialog.scrollTop = 0;
    }

    function choose(paper) {
      if (choices.has(paper.id)) choices.delete(paper.id);
      else if (choices.size < 3) choices.set(paper.id, paper);
      showSelection();
    }

    function showSelection() {
      if (tray.hidden) return;
      const full = choices.size === 3;
      count.textContent = full ? '已选 3 篇，可移除后更换' : '选择 2–3 篇，已选 ' + choices.size + ' 篇';
      open.disabled = choices.size < 2;
      selected.replaceChildren();
      for (const paper of choices.values()) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.title = '移除《' + paper.title + '》';
        chip.setAttribute('aria-label', chip.title);
        chip.textContent = '× ' + paper.title;
        chip.addEventListener('click', () => {
          choose(paper);
          (selected.querySelector('button') || tray.querySelector('[data-selection-cancel]')).focus();
        });
        selected.append(chip);
      }
      for (const card of view.querySelectorAll('button[data-paper-id]')) {
        const chosen = choices.has(card.dataset.paperId);
        card.setAttribute('aria-pressed', String(chosen));
        card.disabled = full && !chosen;
      }
    }

    function sync(papers) {
      toggle.hidden = papers.length < 2;
      if (toggle.hidden) tray.hidden = true;
      toggle.setAttribute('aria-pressed', String(!tray.hidden));
      for (const id of choices.keys()) {
        const item = papers.find(paper => paper.id === id);
        if (!tray.hidden && item) choices.set(id, item);
        else choices.delete(id);
      }
      if (dialog.open) {
        if (choices.size < 2) dialog.close();
        else draw();
      }
    }

    function cardFor(paper) {
      if (tray.hidden) {
        const link = document.createElement('a');
        link.href = window.studyRecords.editorUrl(editorPath, paper.id);
        link.target = '_blank';
        link.rel = 'noopener';
        return link;
      }
      const card = document.createElement('button');
      card.type = 'button';
      card.addEventListener('click', () => choose(paper));
      return card;
    }

    toggle.addEventListener('click', () => {
      tray.hidden = !tray.hidden;
      render();
    });
    tray.querySelector('[data-selection-cancel]').addEventListener('click', () => {
      toggle.click();
      toggle.focus();
    });
    for (const button of fields) button.addEventListener('click', () => {
      field = button.dataset.compareField;
      draw();
    });
    open.addEventListener('click', () => {
      field = 'summary';
      draw();
      dialog.showModal();
    });
    dialog.querySelector('[data-compare-close]').addEventListener('click', () => dialog.close());
    dialog.querySelector('[data-compare-download]').addEventListener('click', () => {
      const content = [...choices.values()].map(markdown).join('\n---\n\n');
      window.studyRecords.download('文献对照-' + window.careerCalendar.shanghaiDate() + '.md', content);
    });
    window.addEventListener('hashchange', () => { if (view.hidden) dialog.close(); });
    return { sync, cardFor, showSelection };
  };
})();
