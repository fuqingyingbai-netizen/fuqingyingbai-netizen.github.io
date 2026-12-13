(() => {
  'use strict';
  const form = document.querySelector('[data-literature-form]');
  const workspace = document.querySelector('.paper-workspace');
  const preview = workspace.querySelector('.paper-preview');
  const frame = document.createElement('iframe');
  frame.title = '论文原文';
  const file = document.querySelector('[data-pdf-file]');
  const open = document.querySelector('[data-pdf-open]');
  const tab = document.querySelector('[data-pdf-open-tab]');
  const message = document.querySelector('[data-literature-editor-message]');
  let currentUrl;
  let request = 0;

  const width = document.querySelector('[data-pdf-width]');
  width.addEventListener('input', () => {
    workspace.style.setProperty('--paper-width', width.value + '%');
  });

  function closePdf() {
    request++;
    frame.remove();
    tab.removeAttribute('href');
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = null;
    preview.hidden = true;
    workspace.classList.remove('with-pdf');
    open.textContent = '打开 PDF';
  }

  open.addEventListener('click', () => file.click());
  document.querySelector('[data-pdf-close]').addEventListener('click', closePdf);
  file.addEventListener('change', async () => {
    const pdf = file.files[0];
    file.value = '';
    if (!pdf) return;
    const attempt = ++request;
    try {
      const head = await pdf.slice(0, 1024).text();
      if (attempt !== request) return;
      if (!head.includes('%PDF-')) throw new Error();
      closePdf();
      currentUrl = URL.createObjectURL(pdf.slice(0, pdf.size, 'application/pdf'));
      const position = field('position').value.trim();
      const match = position.match(/^(?:第\s*)?(\d{1,5})\s*页|^p\.?\s*(\d{1,5})\b/i);
      const page = Number(match?.[1] || match?.[2]);
      frame.src = currentUrl + (page ? '#page=' + page : '');
      preview.append(frame);
      tab.href = frame.src;
      preview.hidden = false;
      workspace.classList.add('with-pdf');
      open.textContent = '更换 PDF';
      message.textContent = 'PDF 仅在本页预览，重新打开笔记时需再次选择文件。';
    } catch {
      message.textContent = '无法预览，请选择可读取的 PDF 文件。';
    }
  });

  const lookup = form.querySelector('[data-lookup]');
  const result = form.querySelector('[data-lookup-status]');
  const field = name => form.elements.namedItem(name);
  const doi = () => window.paperLibrary.sourceKey({ source: field('source').value.trim() });
  lookup.addEventListener('click', async () => {
    const key = doi();
    result.hidden = false;
    if (!key?.startsWith('doi:')) {
      result.textContent = '请先填写 DOI 或 doi.org 链接。';
      return;
    }
    lookup.disabled = true;
    result.textContent = '正在查询 Crossref…';
    try {
      const response = await fetch('https://api.crossref.org/works/' + encodeURIComponent(key.slice(4)), {
        referrerPolicy: 'no-referrer', credentials: 'omit', signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error();
      const { message: paper } = await response.json();
      if (doi() !== key) {
        result.textContent = 'DOI 已改变，请重新查询。';
        return;
      }
      const authors = (paper.author || []).map(person => person.name || [person.given, person.family].filter(Boolean).join(' '));
      const year = paper.published?.['date-parts']?.[0]?.[0];
      const citation = [authors.join(', '), year, paper['container-title']?.[0]].filter(Boolean).join(' · ');
      const filled = [];
      for (const [name, value, label] of [['title', paper.title?.[0], '标题'], ['citation', citation, '作者与出处']]) {
        const input = field(name);
        if (!value || input.value.trim()) continue;
        input.value = value.length > input.maxLength ? value.slice(0, input.maxLength - 1) + '…' : value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        filled.push(label);
      }
      result.textContent = filled.length ? '已补全' + filled.join('、') + '，请核对后保存。' : '没有可补全的空白字段。';
    } catch {
      result.textContent = '未能从 Crossref 取得信息，可手动填写或稍后重试。';
    } finally {
      lookup.disabled = false;
    }
  });
})();
