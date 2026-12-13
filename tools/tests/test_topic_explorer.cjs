const test = require('node:test');
const assert = require('node:assert/strict');
const { buildIndex, defaultTopic, resolveTopic, partitionTopics, explore, summary } = require('../../assets/js/topic-explorer.js');

function fixture() {
  return {
    posts: [
      { url: '/blog/posts/graph/', title: 'LangGraph 入门', tags: ['LangGraph', 'AI Agent', 'LangGraph'], date: '2026-09-23' },
      { url: '/blog/posts/review/', title: '电商问数复盘', tags: ['LangGraph', 'AI'] },
      { url: '/blog/posts/life/', title: '生活随笔', tags: ['生活'] },
      { url: '/blog/posts/private/', title: '私密草稿', tags: ['秘密', 'LangGraph'], hidden: true }
    ],
    projects: [
      { url: '/blog/projects/#shop', title: '电商问数', tags: ['Python'], article_url: '/blog/posts/review/' },
      { url: '/blog/projects/#dify', title: 'Dify 应用', tags: ['AI Agent'] },
      { url: '/blog/projects/#unrelated', title: '无关项目', tags: ['TypeScript'] }
    ],
    experiments: [{ url: '/blog/station/#fault-lab', title: '错误资料实验', project_url: '/blog/projects/#shop', article_url: '/blog/posts/review/' }],
    tagUrls: { LangGraph: '/blog/tags/langgraph/', '生活': '/blog/tags/life/' }
  };
}

test('topics grow from public post tags, counting each post once', () => {
  const index = buildIndex(fixture());
  assert.equal(index.tags.find(tag => tag.name === 'LangGraph').count, 2);
  assert.ok(!index.tags.some(tag => ['秘密', 'Python', 'TypeScript'].includes(tag.name)));
  assert.ok(!index.entities.some(entity => entity.title === '私密草稿'));
  const updated = fixture();
  updated.posts.push({ url: '/blog/posts/new/', title: '新笔记', tags: ['新主题'] });
  assert.equal(buildIndex(updated).tags.find(tag => tag.name === '新主题').count, 1);
});

test('the map follows explicit article and project links to an experiment', () => {
  const view = explore(buildIndex(fixture()), 'LangGraph');
  assert.deepEqual(view.counts, { post: 2, project: 1, experiment: 1 });
  assert.ok(view.edges.some(edge => edge.from === 'post:/blog/posts/review/' && edge.to === 'project:/blog/projects/#shop' && edge.type === 'explicit'));
  assert.ok(view.edges.some(edge => edge.from === 'project:/blog/projects/#shop' && edge.to === 'experiment:/blog/station/#fault-lab'));
  assert.ok(!view.edges.some(edge => edge.from === 'topic' && edge.to === 'experiment:/blog/station/#fault-lab'));
  assert.equal(view.tag.url, '/blog/tags/langgraph/');
  assert.match(summary(view), /2 篇记录、1 个项目、1 个实验/);
});

test('tag matching is exact and unrelated content gets no invented connections', () => {
  const index = buildIndex(fixture());
  const view = explore(index, 'AI');
  assert.equal(view.nodes.filter(node => node.kind === 'post').length, 1);
  assert.ok(!view.nodes.some(node => node.title === 'Dify 应用'));
  const life = explore(index, '生活');
  assert.deepEqual(life.counts, { post: 1, project: 0, experiment: 0 });
  assert.equal(life.edges.length, 1);
  assert.equal(life.related.length, 0);
});

test('projects with the exact tag are included without manufacturing an article link', () => {
  const view = explore(buildIndex(fixture()), 'AI Agent');
  assert.deepEqual(view.counts, { post: 1, project: 1, experiment: 0 });
  assert.ok(view.edges.some(edge => edge.from === 'topic' && edge.to === 'project:/blog/projects/#dify' && edge.type === 'tag'));
  assert.ok(view.edges.every(edge => edge.type === 'tag'));
  assert.deepEqual(view.related, ['LangGraph']);
});

test('duplicate records, malformed entries and unsafe links cannot add graph nodes', () => {
  const data = fixture();
  data.posts.push(data.posts[0], null, { url: '//evil.test/', title: 'unsafe', tags: ['bad'] },
    { url: '/\\evil.test/', title: 'unsafe', tags: ['bad'] }, { url: 'javascript:alert(1)', title: 'unsafe', tags: ['bad'] });
  data.projects.push({ url: '/blog/projects/#safe', title: '<img onerror=alert(1)>', tags: ['生活'], article_url: '//evil.test/' });
  const index = buildIndex(data);
  assert.equal(index.posts.length, 3);
  assert.ok(!index.tags.some(tag => tag.name === 'bad'));
  assert.equal(index.entities.find(entity => entity.title.startsWith('<img')).articleUrl, null);
});

test('unknown and empty topics fail gracefully; single themes remain explorable', () => {
  const empty = buildIndex({});
  assert.equal(defaultTopic(empty), null);
  assert.equal(explore(empty, 'missing'), null);
  assert.equal(defaultTopic(buildIndex(fixture())), 'LangGraph');
  const simple = buildIndex({ posts: [{ url: '/posts/one/', title: '唯一文章', tags: ['唯一主题'] }] });
  assert.equal(defaultTopic(simple), '唯一主题');
  assert.equal(summary(explore(simple, '唯一主题')), '「唯一主题」连接了 1 篇记录。');
});

test('featured topics stay compact while every other topic remains available', () => {
  const data = fixture();
  data.featuredTopics = ['生活', 'missing', 'LangGraph', '生活'];
  const index = buildIndex(data);
  const groups = partitionTopics(index, 2);
  assert.deepEqual(groups.featured.map(tag => tag.name), ['生活', 'LangGraph']);
  assert.deepEqual(new Set([...groups.featured, ...groups.other].map(tag => tag.name)), new Set(index.tags.map(tag => tag.name)));
  assert.equal(defaultTopic(index), '生活');
  assert.equal(partitionTopics(buildIndex({})).featured.length, 0);
});

test('article topic links select exact Unicode and spaced topics; unknown names use the default', () => {
  const index = buildIndex(fixture());
  assert.equal(resolveTopic(index, '?topic=AI+Agent'), 'AI Agent');
  assert.equal(resolveTopic(index, '?topic=%E7%94%9F%E6%B4%BB'), '生活');
  assert.equal(resolveTopic(index, '?topic=missing'), 'LangGraph');
});
