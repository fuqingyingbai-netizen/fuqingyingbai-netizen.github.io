/* Derive a small learning map from published tags and explicit content links. */
(() => {
  'use strict';

  function localUrl(value) {
    return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') &&
      !/[\\\u0000-\u001f\u007f]/.test(value) ? value : null;
  }

  function uniqueTags(tags) {
    return [...new Set((Array.isArray(tags) ? tags : [])
      .filter(tag => typeof tag === 'string').map(tag => tag.trim()).filter(Boolean))];
  }

  function buildIndex(data) {
    const entities = [];
    const seen = new Set();
    for (const [key, kind] of [['posts', 'post'], ['projects', 'project'], ['experiments', 'experiment']]) {
      for (const item of Array.isArray(data[key]) ? data[key] : []) {
        if (!item || item.hidden === true || !localUrl(item.url) || typeof item.title !== 'string' || !item.title.trim()) continue;
        const id = kind + ':' + item.url;
        if (seen.has(id)) continue;
        seen.add(id);
        entities.push({ id, kind, url: item.url, title: item.title, tags: uniqueTags(item.tags),
          date: /^\d{4}-\d{2}-\d{2}$/.test(item.date || '') ? item.date : '',
          articleUrl: localUrl(item.article_url), projectUrl: localUrl(item.project_url) });
      }
    }
    const posts = entities.filter(entity => entity.kind === 'post');
    const counts = new Map();
    posts.forEach(post => post.tags.forEach(tag => counts.set(tag, (counts.get(tag) || 0) + 1)));
    const tags = [...counts].map(([name, count]) => ({ name, count, url: localUrl(data.tagUrls?.[name]) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    return { entities, posts, tags, featuredTopics: uniqueTags(data.featuredTopics) };
  }

  function partitionTopics(index, limit = 4) {
    const preferred = index.featuredTopics || [];
    const ranked = [...index.tags].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
    const featured = [];
    for (const name of [...preferred, ...ranked.map(tag => tag.name)]) {
      const tag = index.tags.find(item => item.name === name);
      if (tag && !featured.includes(tag)) featured.push(tag);
      if (featured.length >= limit) break;
    }
    return { featured, other: index.tags.filter(tag => !featured.includes(tag)) };
  }

  function defaultTopic(index) {
    return index.featuredTopics?.find(name => index.tags.some(tag => tag.name === name)) ||
      index.tags.find(tag => tag.name === 'LangGraph')?.name ||
      [...index.tags].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))[0]?.name || null;
  }

  function resolveTopic(index, search) {
    const requested = new URLSearchParams(search).get('topic');
    return index.tags.some(tag => tag.name === requested) ? requested : defaultTopic(index);
  }

  function explore(index, name) {
    const tag = index.tags.find(item => item.name === name);
    if (!tag) return null;
    const posts = index.posts.filter(post => post.tags.includes(name));
    const postUrls = new Set(posts.map(post => post.url));
    const projects = index.entities.filter(entity => entity.kind === 'project' &&
      (entity.tags.includes(name) || postUrls.has(entity.articleUrl)));
    const projectUrls = new Set(projects.map(project => project.url));
    const experiments = index.entities.filter(entity => entity.kind === 'experiment' &&
      (postUrls.has(entity.articleUrl) || projectUrls.has(entity.projectUrl)));
    const nodes = [...posts, ...projects, ...experiments];
    const edges = [];
    posts.forEach(post => edges.push({ from: 'topic', to: post.id, type: 'tag' }));
    projects.forEach(project => {
      if (project.tags.includes(name)) edges.push({ from: 'topic', to: project.id, type: 'tag' });
      posts.filter(post => post.url === project.articleUrl).forEach(post => {
        edges.push({ from: post.id, to: project.id, type: 'explicit' });
      });
    });
    experiments.forEach(experiment => {
      posts.filter(post => post.url === experiment.articleUrl).forEach(post => {
        edges.push({ from: post.id, to: experiment.id, type: 'explicit' });
      });
      projects.filter(project => project.url === experiment.projectUrl).forEach(project => {
        edges.push({ from: project.id, to: experiment.id, type: 'explicit' });
      });
    });
    const relatedCounts = new Map();
    posts.forEach(post => post.tags.filter(other => other !== name).forEach(other => {
      relatedCounts.set(other, (relatedCounts.get(other) || 0) + 1);
    }));
    const related = [...relatedCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .slice(0, 5).map(([other]) => other);
    return { tag, nodes, edges, related, counts: { post: posts.length, project: projects.length, experiment: experiments.length } };
  }

  function summary(view) {
    const counts = [['post', '篇记录'], ['project', '个项目'], ['experiment', '个实验']]
      .filter(([kind]) => view.counts[kind]).map(([kind, unit]) => view.counts[kind] + ' ' + unit);
    return '「' + view.tag.name + '」连接了 ' + counts.join('、') + '。';
  }

  function wirePath(from, to, offset = 0) {
    const round = value => Math.round(value * 10) / 10;
    const channel = from.x < to.x - 8 ? from.x + (to.x - from.x) * .5 : Math.min(from.x, to.x) - 14 - offset;
    return `M ${round(from.x)} ${round(from.y)} H ${round(channel)} V ${round(to.y)} H ${round(to.x)}`;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { buildIndex, defaultTopic, resolveTopic, partitionTopics, explore, summary, wirePath };
  if (typeof document === 'undefined') return;

  const root = document.querySelector('[data-topic-explorer]');
  if (!root) return;
  let index;
  try { index = buildIndex(JSON.parse(root.querySelector('[data-topic-data]').textContent)); }
  catch { return; }
  if (!index.tags.length) return;

  const find = selector => root.querySelector(selector);
  const create = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const choices = find('[data-topic-choices]');
  const otherChoices = find('[data-topic-other-choices]');
  const overflow = find('[data-topic-overflow]');
  const topicGroups = partitionTopics(index);
  const featuredNames = new Set(topicGroups.featured.map(tag => tag.name));
  const nodesElement = find('[data-topic-nodes]');
  const chart = find('[data-topic-chart]');
  const wires = find('[data-topic-wires]');
  const hub = find('[data-topic-hub]');
  const more = find('[data-topic-more]');
  const relatedElement = find('[data-topic-related]');
  const choiceButtons = new Map();
  const nodeElements = new Map();
  const graphLimit = 6;
  let view;
  let expanded = false;
  let drawFrame = null;

  [...topicGroups.featured, ...topicGroups.other].forEach(tag => {
    const button = create('button', 'topic-choice');
    button.type = 'button';
    button.setAttribute('aria-label', tag.name + '，' + tag.count + ' 篇文章');
    button.title = tag.count + ' 篇公开文章';
    button.append(create('span', '', tag.name), create('small', '', String(tag.count)));
    button.addEventListener('click', () => select(tag.name));
    (featuredNames.has(tag.name) ? choices : otherChoices).appendChild(button);
    choiceButtons.set(tag.name, button);
  });
  overflow.hidden = !topicGroups.other.length;
  find('[data-topic-overflow-count]').textContent = '（' + topicGroups.other.length + '）';

  function drawWires() {
    drawFrame = null;
    if (!root.open || getComputedStyle(wires).display === 'none') return;
    const bounds = chart.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    wires.setAttribute('viewBox', `0 0 ${bounds.width} ${bounds.height}`);
    wires.replaceChildren();
    const point = (element, side) => {
      const box = element.getBoundingClientRect();
      return { x: (side === 'right' ? box.right : box.left) - bounds.left, y: box.top + box.height / 2 - bounds.top };
    };
    view.edges.forEach((edge, position) => {
      const source = edge.from === 'topic' ? hub : nodeElements.get(edge.from);
      const target = nodeElements.get(edge.to);
      if (!source || !target) return;
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', wirePath(point(source, edge.from === 'topic' ? 'right' : 'left'), point(target, 'left'), position % 3 * 4));
      if (edge.type === 'explicit') path.setAttribute('class', 'is-explicit');
      wires.appendChild(path);
    });
  }

  function scheduleDraw() {
    if (drawFrame !== null) window.cancelAnimationFrame(drawFrame);
    drawFrame = window.requestAnimationFrame(drawWires);
  }

  function renderNodes() {
    const fragment = document.createDocumentFragment();
    nodeElements.clear();
    const visible = expanded ? view.nodes : view.nodes.slice(0, graphLimit);
    visible.forEach(node => {
      const item = create('li');
      const link = create('a', 'topic-node');
      link.href = node.url;
      link.dataset.kind = node.kind;
      link.title = node.title;
      const kind = create('span', 'topic-node-kind');
      kind.appendChild(create('span', '', { post: '学习记录', project: '关联项目', experiment: '故障实验' }[node.kind]));
      if (node.date) {
        const date = create('time', '', node.date.replaceAll('-', '.'));
        date.dateTime = node.date;
        kind.appendChild(date);
      }
      link.append(kind, create('span', 'topic-node-title', node.title.replace(/^(学习笔记|随笔)[｜|]\s*/, '')));
      const reason = node.kind === 'post' ? '文章包含此标签' : node.tags.includes(view.tag.name)
        ? '项目包含此标签' : node.kind === 'project' ? '与这篇项目复盘关联' : '由关联文章或项目进入';
      link.title = node.title + ' · ' + reason;
      if (node.kind === 'experiment') link.appendChild(create('span', 'topic-node-reason', '虚构数据演示'));
      else if (node.kind === 'project' && !node.tags.includes(view.tag.name)) link.appendChild(create('span', 'topic-node-reason', '有对应的项目复盘'));
      item.appendChild(link);
      fragment.appendChild(item);
      nodeElements.set(node.id, link);
    });
    nodesElement.replaceChildren(fragment);
    more.hidden = view.nodes.length <= graphLimit;
    more.textContent = expanded ? '收起其余关联 ↑' : '展开其余 ' + (view.nodes.length - graphLimit) + ' 条关联 ↓';
    scheduleDraw();
  }

  function select(name, focus = false) {
    const next = explore(index, name);
    if (!next) return;
    view = next;
    expanded = false;
    if (!featuredNames.has(name)) overflow.open = true;
    choiceButtons.forEach((button, topic) => button.setAttribute('aria-pressed', String(topic === name)));
    find('[data-topic-name]').textContent = name;
    find('[data-topic-status]').textContent = summary(view);
    const archive = find('[data-topic-archive]');
    archive.hidden = !view.tag.url;
    if (view.tag.url) archive.href = view.tag.url;
    renderNodes();
    const related = document.createDocumentFragment();
    view.related.forEach(topic => {
      const button = create('button', '', topic + ' →');
      button.type = 'button';
      button.addEventListener('click', () => select(topic, true));
      related.appendChild(button);
    });
    relatedElement.replaceChildren(related);
    find('[data-topic-related-wrap]').hidden = !view.related.length;
    if (focus) choiceButtons.get(name)?.focus({ preventScroll: true });
  }

  more.addEventListener('click', () => { expanded = !expanded; renderNodes(); });
  root.addEventListener('toggle', scheduleDraw);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(scheduleDraw).observe(chart);
  else window.addEventListener('resize', scheduleDraw);
  find('[data-topic-total]').textContent = index.tags.length + ' 个主题 · ' + index.posts.length + ' 篇记录';
  find('[data-topic-interactive]').hidden = false;
  find('[data-topic-fallback]').hidden = true;
  select(resolveTopic(index, window.location.search));

  function openFromHash() {
    if (window.location.hash === '#topic-explorer') { root.open = true; scheduleDraw(); }
  }
  document.querySelectorAll('a[href="#topic-explorer"]').forEach(link => {
    link.addEventListener('click', () => { root.open = true; scheduleDraw(); });
  });
  window.addEventListener('hashchange', openFromHash);
  openFromHash();
})();
