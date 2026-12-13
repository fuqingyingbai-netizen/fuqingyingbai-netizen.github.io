(() => {
  'use strict';

  const form = document.querySelector('.literature-editor form');
  const header = document.querySelector('.literature-editor-heading');
  const sections = [...form.querySelectorAll('.writing-section')];
  const nextField = document.createElement('button');
  nextField.type = 'button';
  nextField.className = 'writing-next';
  const following = () => sections[(sections.indexOf(expanded) + 1) % sections.length];
  nextField.addEventListener('click', () => setExpanded(following()));
  let expanded = null;
  let scrollY = 0;

  function setExpanded(section) {
    if (section && !expanded) scrollY = window.scrollY;
    if (expanded) {
      const toggle = expanded.querySelector('[data-expand-field]');
      expanded.classList.remove('expanded');
      toggle.setAttribute('aria-pressed', 'false');
      toggle.textContent = '展开写';
      if (!section) {
        nextField.remove();
        form.classList.remove('is-writing');
        window.scrollTo(0, scrollY);
        toggle.focus({ preventScroll: true });
      }
    }
    expanded = section;
    if (!section) return;
    form.classList.add('is-writing');
    section.classList.add('expanded');
    const toggle = section.querySelector('[data-expand-field]');
    nextField.textContent = following().querySelector('label').textContent + ' →';
    toggle.before(nextField);
    toggle.textContent = '收起';
    toggle.setAttribute('aria-pressed', 'true');
    section.querySelector('textarea').focus({ preventScroll: true });
    form.scrollIntoView({ block: 'start' });
  }

  for (const section of sections) {
    const input = section.querySelector('textarea');
    const count = section.querySelector('[data-writing-count]');
    const outline = section.querySelector('[data-outline]');
    const toggle = section.querySelector('[data-expand-field]');
    function update() {
      const chars = Array.from(input.value.replace(/\s/g, '')).length;
      count.textContent = chars + ' 字';
      count.title = '不含空白，共可输入 ' + input.maxLength + ' 个字符';
      if (outline) outline.hidden = !!input.value;
    }
    toggle.addEventListener('click', () => setExpanded(expanded === section ? null : section));
    outline?.addEventListener('click', () => {
      if (input.value) return;
      const text = outline.dataset.outline.split('|').map(part => '### ' + part + '\n').join('\n\n');
      input.setRangeText(text, 0, 0);
      const at = text.indexOf('\n') + 1;
      input.setSelectionRange(at, at);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    });
    input.addEventListener('input', update);
    form.addEventListener('reset', () => queueMicrotask(update));
    update();
  }

  form.addEventListener('invalid', event => {
    if (expanded) setExpanded(null);
    const details = event.target.closest('details');
    if (details) details.open = true;
  }, true);
  document.addEventListener('keydown', event => {
    if (form.hidden || event.isComposing || event.defaultPrevented) return;
    if (event.key === 'Escape' && expanded) {
      event.preventDefault();
      setExpanded(null);
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (!event.repeat) form.requestSubmit();
    }
  });
  // An address pasted into an existing editor can change only the fragment.
  // Reinitialise the form instead of applying edits to the previously open record.
  window.addEventListener('hashchange', () => location.reload());
  const resize = new ResizeObserver(() => {
    form.closest('.literature-editor').style.setProperty('--writing-header', Math.ceil(header.getBoundingClientRect().height) + 'px');
  });
  resize.observe(header);
})();
