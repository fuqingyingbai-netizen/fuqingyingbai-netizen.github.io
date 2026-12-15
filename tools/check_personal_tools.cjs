/* Stateful browser checks use synthetic records in isolated contexts only. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require('playwright');
const base = process.env.LAYOUT_BASE_URL || 'http://127.0.0.1:4173';
const article = '/posts/生涯规划-先把工程能力做扎实/';
const meta = JSON.parse(fs.readFileSync(path.join(__dirname, '../_data/projects.json'), 'utf8'));
async function downloaded(download) {
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8').replace(/^\ufeff/, '');
}
(async () => {
  const browser = await playwright[process.env.LAYOUT_BROWSER || 'webkit'].launch();
  async function context(options = {}) {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', ...options });
    await c.route('**/*', route => {
      assert.equal(route.request().method(), 'GET', 'Personal tools must never upload records');
      return new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort();
    });
    return c;
  }
  try {
    const reader = await context(), page = await reader.newPage();
    await page.goto(base + article, { waitUntil: 'networkidle' });
    const key = await page.evaluate(() => `reading-position:v1:${location.pathname}`);
    assert.equal(await page.locator('[data-reading-resume]').isVisible(), false);
    const position = await page.evaluate(() => {
      const content = document.querySelector('.reading-page article > .content');
      const y = scrollY + content.getBoundingClientRect().top + (content.offsetHeight - innerHeight) * .4;
      document.dispatchEvent(new WheelEvent('wheel', { deltaY: 300, bubbles: true }));
      scrollTo(0, y); return y;
    });
    await page.waitForFunction(k => Boolean(localStorage.getItem(k)), key);
    const record = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
    assert(record.ratio >= .3 && record.ratio < .7);
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.goto(base + article, { waitUntil: 'networkidle' });
    assert(await page.locator('[data-reading-resume]').isVisible());
    assert(await page.evaluate(() => scrollY < 200), 'Returning must not jump automatically');
    await page.locator('[data-resume-continue]').click();
    assert(Math.abs(await page.evaluate(() => scrollY) - position) < 100, 'Continue must restore the previous passage');
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.goto(base + article, { waitUntil: 'networkidle' });
    await page.locator('[data-resume-clear]').click();
    assert.equal(await page.evaluate(k => localStorage.getItem(k), key), null);
    await page.evaluate(({ k, value }) => localStorage.setItem(k, JSON.stringify(value)), { k: key, value: record });
    const headingId = await page.locator('.reading-page article > .content h2[id]').first().getAttribute('id');
    await page.goto(base + article + '#' + encodeURIComponent(headingId), { waitUntil: 'networkidle' });
    assert.equal(await page.locator('[data-reading-resume]').isVisible(), false, 'An explicit heading link takes precedence');
    await page.goto(base + article, { waitUntil: 'networkidle' });
    await page.locator('[data-resume-continue]').click();
    await page.evaluate(() => { const c = document.querySelector('.reading-page article > .content'); scrollTo(0, scrollY + c.getBoundingClientRect().bottom - innerHeight + 100); });
    await page.waitForFunction(k => !localStorage.getItem(k), key);
    await reader.close();

    const directory = await context(), projects = await directory.newPage();
    await projects.goto(base + '/projects/', { waitUntil: 'networkidle' });
    const form = projects.locator('[data-project-filters]');
    await form.waitFor();
    const total = meta.projects.length;
    assert.equal(await projects.locator('.project-card:visible').count(), total);
    const actualTags = await form.locator('select[name=tag] option').evaluateAll(options => options.map(o => o.value).filter(Boolean).sort());
    assert.deepEqual(actualTags, [...new Set(meta.projects.flatMap(p => p.tags || []))].sort());
    await form.locator('[name=group]').selectOption('personal');
    await form.locator('[name=tag]').selectOption('Python');
    const expected = meta.projects.filter(p => p.group === 'personal' && p.tags.includes('Python')).map(p => 'project-' + p.repo).sort();
    const visibleIds = () => projects.locator('.project-card:visible').evaluateAll(cards => cards.map(c => c.id).sort());
    assert.deepEqual(await visibleIds(), expected);
    const shared = projects.url();
    assert(new URL(shared).searchParams.get('tag') === 'Python');
    await projects.goBack({ waitUntil: 'networkidle' });
    assert.equal(await form.locator('[name=tag]').inputValue(), '');
    await projects.goForward({ waitUntil: 'networkidle' });
    assert.deepEqual(await visibleIds(), expected);
    await projects.goto(shared, { waitUntil: 'networkidle' });
    assert.deepEqual(await visibleIds(), expected);
    await projects.evaluate(() => {
      history.replaceState(null, '', location.search + '&unrelated=private#old');
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async url => { window.testSharedUrl = url; } }
      });
    });
    await form.locator('[data-copy-projects]').click();
    await form.locator('[data-copy-hint]').filter({ hasText: '已复制链接' }).waitFor();
    assert.equal(await projects.evaluate(() => window.testSharedUrl), shared, 'Only project filters are shared');
    await projects.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('denied'); }; });
    await form.locator('[data-copy-projects]').click();
    await form.locator('[data-copy-hint]').filter({ hasText: shared }).waitFor();
    const learningTag = meta.projects.filter(p => p.group === 'learning').flatMap(p => p.tags).find(t => !meta.projects.some(p => p.group === 'personal' && p.tags.includes(t)));
    await form.locator('[name=tag]').selectOption(learningTag);
    assert.equal(await projects.locator('.project-card:visible').count(), 0);
    assert(await projects.locator('[data-project-empty]').isVisible());
    await form.getByRole('button', { name: '清除筛选', exact: true }).click();
    assert.equal(await projects.locator('.project-card:visible').count(), total);
    await projects.goto(base + '/projects/?group=personal&tag=Python#project-shopkeeper-agent', { waitUntil: 'networkidle' });
    assert(await projects.locator('#project-shopkeeper-agent').isVisible(), 'Old project anchors must remain reachable');
    assert.equal(await form.locator('[name=group]').inputValue(), '');
    await projects.setViewportSize({ width: 1413, height: 871 });
    await projects.goto(base + '/projects/?group=personal&tag=Python', { waitUntil: 'networkidle' });
    const sectionLink = projects.locator('.context-contents a').last();
    const sectionId = decodeURIComponent((await sectionLink.getAttribute('href')).slice(1));
    await sectionLink.click();
    await projects.waitForFunction(id => {
      const top = document.getElementById(id).getBoundingClientRect().top;
      return top >= 0 && top < innerHeight - 30;
    }, sectionId);
    assert.equal(await form.locator('[name=group]').inputValue(), '', 'A hidden directory target must reveal and scroll into view');
    await projects.goto(base + '/projects/?group=unknown&tag=%3Cimg%20src=x%3E', { waitUntil: 'networkidle' });
    assert.equal(await projects.locator('.project-card:visible').count(), total);
    assert.equal(new URL(projects.url()).searchParams.has('tag'), false);
    for (const width of [320, 390]) {
      await projects.setViewportSize({ width, height: 844 });
      await projects.evaluate(() => document.documentElement.style.fontSize = '200%');
      assert(await projects.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await directory.close();

    const planner = await context(), career = await planner.newPage();
    const errors = [];
    career.on('pageerror', e => errors.push(e.message));
    await career.goto(base + '/career/', { waitUntil: 'networkidle' });
    const planId = await career.locator('[data-career-planner]').getAttribute('data-plan-id');
    const planKey = `career-planner:${planId}:v1`;
    const task = career.locator('[data-task]'), review = career.locator('[data-review]').first();
    await task.first().evaluate(el => el.closest('details').open = true);
    await task.first().check(); await review.fill('测试记录 A：仅用于本地恢复检查');
    const downloadWait = career.waitForEvent('download');
    await career.locator('[data-backup]').click();
    const backup = JSON.parse(await downloaded(await downloadWait));
    assert.equal(backup.format, 'career-planner-backup'); assert.equal(backup.planId, planId);
    assert.equal(backup.data.completed.length, 1);
    await task.first().uncheck(); await task.nth(1).check(); await review.fill('测试记录 B');
    const current = () => career.evaluate(k => localStorage.getItem(k), planKey);
    const before = await current();
    const upload = async value => {
      await career.locator('[data-import-file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)) });
    };
    await upload(backup); await career.locator('[data-import-preview]').waitFor();
    assert.equal(await current(), before, 'Selecting a file must not overwrite records');
    await career.locator('[data-cancel-import]').click(); assert.equal(await current(), before);
    await upload(backup); await career.locator('[data-confirm-import]').click();
    assert(await task.first().isChecked()); assert.equal(await task.nth(1).isChecked(), false);
    assert.equal(await review.inputValue(), '测试记录 A：仅用于本地恢复检查');
    await career.locator('[data-undo-import]').click(); assert.equal(await current(), before);
    for (const invalid of [
      '{not JSON', { ...backup, version: 99 }, { ...backup, planId: 'another-plan' },
      { ...backup, data: { completed: ['unknown-task'], reviews: {} } },
      { ...backup, data: { completed: [], reviews: { 'unknown-week': 'x' } } },
      { ...backup, data: { completed: [], reviews: { [Object.keys(backup.data.reviews)[0]]: 'x'.repeat(2001) } } },
      'x'.repeat(256 * 1024 + 1),
    ]) {
      await upload(invalid);
      await career.waitForFunction(() => document.querySelector('[data-import-file]').value === '');
      assert.equal(await current(), before);
      assert.equal(await career.locator('[data-import-preview]').isVisible(), false);
    }
    const literal = '<img src=x onerror="alert(1)">';
    const htmlBackup = structuredClone(backup); htmlBackup.data.reviews[Object.keys(backup.data.reviews)[0]] = literal;
    await upload(htmlBackup); await career.locator('[data-confirm-import]').click();
    assert.equal(await review.inputValue(), literal);
    assert.equal(await career.locator('.career-page img').count(), 0, 'Imported text must not render as HTML');
    await review.fill('继续编辑'); assert.equal(await career.locator('[data-undo-import]').isVisible(), false);
    await career.reload({ waitUntil: 'networkidle' }); assert.equal(await review.inputValue(), '继续编辑');
    await career.setViewportSize({ width: 320, height: 844 });
    await career.evaluate(() => document.documentElement.style.fontSize = '200%');
    await upload(backup); await career.locator('[data-import-preview]').waitFor();
    assert(await career.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    await planner.close();

    const desk = await context({ viewport: { width: 390, height: 760 } });
    const windowPage = await desk.newPage();
    await windowPage.goto(base + '/career/window/');
    await windowPage.locator('[data-focus-label]').filter({hasText: '自动专注'}).waitFor();
    const autoSession = await windowPage.evaluate(() => window.studyRecords.read().timer);
    assert.equal(autoSession.duration, 45 * 60000);
    assert.equal(autoSession.taskId, '');
    await windowPage.locator('[data-add-task] input').fill('临时测试记录');
    await windowPage.locator('[data-add-task] button').click();
    await windowPage.locator('[data-day-list] input').check();
    await windowPage.waitForFunction(() => document.querySelector('[data-day-count]').textContent === '1 / 1');
    await windowPage.locator('[data-day-list] button').click();
    await windowPage.locator('[data-task-editor] textarea').fill('修改后的临时测试记录');
    await windowPage.locator('[data-task-editor] button[type=submit]').click();
    await windowPage.locator('[data-day-list]').getByText('修改后的临时测试记录').waitFor();
    const notes = windowPage.locator('[data-notes]');
    const noteBody = notes.locator('textarea');
    await windowPage.locator('[data-day-list] button').click();
    await windowPage.locator('[data-task-note]').click();
    assert.match(await notes.locator('select').inputValue(), /修改后的临时测试记录/);
    await noteBody.fill('第一次观察 <b>纯文本</b>');
    await notes.locator('[name=minutes]').fill('30');
    await windowPage.locator('[data-next-day]').click();
    assert.equal(await noteBody.inputValue(), '');
    await windowPage.locator('[data-prev-day]').click();
    assert.equal(await noteBody.inputValue(), '第一次观察 <b>纯文本</b>');
    await notes.locator('[type=submit]').click();
    await notes.locator('li').filter({ hasText: '第一次观察 <b>纯文本</b>' }).waitFor();
    assert.equal(await notes.locator('li b').count(), 0);
    await notes.getByRole('button', { name: '编辑', exact: true }).click();
    await noteBody.fill('实际用时与下一步');
    await notes.locator('[type=submit]').click();
    await notes.locator('li').filter({ hasText: '实际用时与下一步' }).waitFor();
    assert.equal(await windowPage.locator('[data-day-count]').textContent(), '1 / 1');
    const expandFocus = async () => {
      if (!await windowPage.locator('[data-focus]').evaluate(el => el.open)) {
        await windowPage.locator('[data-focus] summary').click();
      }
    };
    await expandFocus();
    assert.equal(await windowPage.evaluate(() => window.studyRecords.read().timer.id), autoSession.id);
    await windowPage.locator('[data-focus-settings] input[name=rest]').fill('7');
    await windowPage.locator('[data-focus-settings] button[type=submit]').click();
    await windowPage.waitForFunction(() => window.studyRecords.read().focusPrefs?.rest === 7);
    await windowPage.locator('[data-focus-pause]').click();
    await windowPage.locator('[data-focus-pause]').filter({hasText: '继续'}).waitFor();
    await windowPage.reload();
    await expandFocus();
    await windowPage.locator('[data-focus-pause]').filter({hasText: '继续'}).waitFor();
    assert.equal(await windowPage.evaluate(() => window.studyRecords.read().timer.id), autoSession.id);
    const legacy = {
      id: 'legacy', title: '文献兼容性测试', citation: '', tags: '', source: '', position: '',
      summary: '已有总结', thoughts: '', next: '历史内容', status: 'reading', finished: '', updated: '2026-11-29T00:00:00Z'
    };
    const libraryKey = 'career-window:literature:v1';
    await windowPage.evaluate(({ libraryKey, legacy }) => {
      localStorage.setItem(libraryKey, JSON.stringify({ version: 1, papers: [legacy] }));
    }, { libraryKey, legacy });
    const editor = await desk.newPage();
    await editor.goto(base + '/career/window/literature/?id=legacy');
    assert.equal(new URL(editor.url()).search, '');
    assert.equal(new URL(editor.url()).hash, '#id=legacy');
    await editor.locator('[data-editor-focus]').filter({ hasText: '继续' }).click();
    await windowPage.locator('[data-focus-pause]').filter({ hasText: '暂停' }).waitFor();
    await editor.locator('select[name=status]').selectOption('finished');
    await editor.locator('[data-expand-field]').last().click();
    assert(!await editor.locator('textarea[name=summary]').isVisible());
    await editor.locator('textarea[name=thoughts]').fill('本地草稿');
    await editor.locator('.writing-next').click();
    assert.equal(await editor.locator('textarea[name=summary]').inputValue(), legacy.summary);
    assert(await editor.locator('[data-literature-markdown]').isVisible());
    assert(await editor.locator('[data-literature-delete]').isHidden());
    await editor.locator('.writing-next').click();
    assert.equal(await editor.locator('textarea[name=thoughts]').inputValue(), '本地草稿');
    await editor.getByText('草稿已自动保存', { exact: true }).waitFor();
    await editor.reload();
    await editor.getByText('已恢复本地草稿', { exact: true }).waitFor();
    assert.equal(await editor.locator('textarea[name=thoughts]').inputValue(), '本地草稿');
    await editor.keyboard.press('Control+s');
    await editor.getByText('已保存到当前浏览器。', { exact: true }).waitFor();
    const savedPaper = await editor.evaluate(key => JSON.parse(localStorage.getItem(key)).papers[0], libraryKey);
    assert.equal(savedPaper.next, legacy.next);
    assert.equal(savedPaper.summary, legacy.summary);
    assert.equal(savedPaper.thoughts, '本地草稿');
    const journal = await desk.newPage();
    await journal.goto(await editor.locator('[data-new-linked-log]').getAttribute('href'));
    await journal.locator('[data-editor-focus]').filter({ hasText: '暂停' }).click();
    await editor.locator('[data-editor-focus]').filter({ hasText: '继续' }).waitFor();
    assert.equal(await journal.locator('select[name=paperId]').inputValue(), 'legacy');
    await journal.locator('[name=title]').fill('关联日志测试');
    await journal.locator('[data-save-log]').click();
    await editor.locator('[data-paper-logs] a').filter({hasText: '关联日志测试'}).waitFor();
    await windowPage.locator('.desk-summary summary').click();
    await windowPage.locator('[data-week-summary]').filter({ hasText: '实际用时与下一步' }).waitFor();
    const related = windowPage.locator('[data-week-summary] a');
    await related.filter({ hasText: '关联日志测试' }).waitFor();
    assert.equal(await related.filter({ hasText: legacy.title }).getAttribute('href'), editor.url());
    assert.equal(await related.filter({ hasText: '关联日志测试' }).getAttribute('href'), journal.url());
    await windowPage.locator('.desk-backup summary').click();
    const bundleWait = windowPage.waitForEvent('download');
    await windowPage.locator('[data-desk-download]').click();
    const bundle = JSON.parse(await downloaded(await bundleWait));
    assert.equal(bundle.study.tasks[0].done, true);
    assert.equal(bundle.study.notes.length, 1);
    assert.equal(bundle.study.notes[0].minutes, 30);
    assert.equal(bundle.study.notes[0].text, '实际用时与下一步');
    assert.equal(bundle.study.tasks[0].text, '修改后的临时测试记录');
    assert.equal(bundle.study.logs[0].paperId, 'legacy');
    assert.equal(bundle.study.timer, undefined, 'Backups must never start an unfinished timer');
    assert.equal(bundle.library.papers[0].thoughts, '本地草稿');
    await windowPage.locator('[data-compact-link]').click();
    await windowPage.locator('[data-window-views]').waitFor({state: 'hidden'});
    assert.equal(new URL(windowPage.url()).hash, '#compact');
    assert(await windowPage.locator('[data-day-list]').isVisible());
    assert(await windowPage.locator('[data-focus-pause]').isVisible());
    await windowPage.locator('[data-compact-link]').click();
    await windowPage.locator('[data-window-views]').waitFor();
    // Bring this isolated round to its deadline without waiting 45 real minutes.
    await windowPage.evaluate(async () => {
      await window.studyRecords.edit(data => {
        data.timer.since = Date.now() - data.timer.duration;
      });
      window.dispatchEvent(new StorageEvent('storage', { key: window.studyRecords.key }));
    });
    await windowPage.locator('[data-focus-rest]').waitFor();
    const finished = await windowPage.evaluate(() => window.studyRecords.read());
    assert.equal(finished.sessions.filter(s => s.id === autoSession.id).length, 1);
    assert.equal(finished.timer, undefined);
    assert.equal(finished.rest.id, autoSession.id);
    await windowPage.reload();
    await windowPage.locator('[data-focus-rest]').waitFor();
    await windowPage.locator('[data-rest-next]').click();
    await windowPage.waitForFunction(() => !!window.studyRecords.read().timer);
    assert.notEqual(await windowPage.evaluate(() => window.studyRecords.read().timer.id), autoSession.id);
    await desk.close();

    const blocked = await context();
    await blocked.addInitScript(() => { Storage.prototype.getItem = Storage.prototype.setItem = () => { throw new Error('Storage unavailable'); }; });
    const limited = await blocked.newPage();
    await limited.goto(base + article, { waitUntil: 'networkidle' });
    assert.equal(await limited.locator('[data-reading-resume]').isVisible(), false);
    await limited.goto(base + '/career/', { waitUntil: 'networkidle' });
    await limited.locator('[data-import-file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
    await limited.locator('[data-confirm-import]').click();
    assert((await limited.locator('[data-save-status]').innerText()).includes('未能保存'));
    const offlineDownload = limited.waitForEvent('download'); await limited.locator('[data-backup]').click();
    assert.equal(JSON.parse(await downloaded(await offlineDownload)).data.completed.length, 1);
    await limited.goto(base + '/career/window/');
    assert.equal(await limited.locator('[data-day-count]').textContent(), '0 / 0');
    await limited.locator('[data-prev-day]').click();
    await limited.locator('[data-task-message]').filter({ hasText: '读取失败' }).waitFor();
    assert(await limited.locator('[data-week-download]').isDisabled(), 'Do not export an incomplete week');
    await blocked.close();
    const plain = await context({ javaScriptEnabled: false }), noJS = await plain.newPage();
    await noJS.goto(base + '/projects/', { waitUntil: 'networkidle' });
    assert.equal(await noJS.locator('.project-card:visible').count(), total);
    assert.equal(await noJS.locator('[data-project-filters]').isVisible(), false);
    await plain.close();
    console.log(JSON.stringify({ readingResume: true, projectFiltersAndSharedURLs: true, existingAnchors: true, backupRestoreAndUndo: true, invalidBackupPreservesRecords: true, localOnly: true, smallScreen: true, noStorageAndNoJS: true }));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
