const test = require('node:test');
const assert = require('node:assert/strict');
const { parseStored, mergeEdit, scheduleForDate, shanghaiDate } = require('../../assets/js/career.js');
const { elapsed, update, duration, preferences, enter, start } = require('../../assets/js/study-focus.js');

test('opening the desk starts a single 45 minute round and respects paused or manual sessions', () => {
  const date = '2026-12-15', now = Date.parse(date + 'T09:00:00+08:00');
  const data = { tasks: [], sessions: [] };
  assert.deepEqual(preferences(data), { auto: true, work: 45, rest: 5, desktop: false });
  enter(data, date, now, 'first');
  const first = { ...data.timer };
  assert.equal(first.duration, 45 * 60000);
  assert.equal(first.automatic, true);
  enter(data, date, now + 5000, 'second');
  assert.deepEqual(data.timer, first);
  update(data, first, 'toggle', now + 6000);
  enter(data, date, now + 3600000, 'third');
  assert.equal(data.timer.since, null);
  assert.equal(data.timer.elapsed, 6000);
  update(data, data.timer, 'end', now + 3600000);
  assert.equal(data.rest, undefined);
  start(data, date, now, 'manual', 25);
  enter(data, date, now + 3000, 'fourth');
  assert.equal(data.timer.id, 'manual');
});

test('one reminder per finished round, with no time accrued during the break or while unattended', () => {
  const date = '2026-12-15', now = Date.parse(date + 'T09:00:00+08:00');
  const data = { tasks: [], sessions: [], focusPrefs: {work: 30, rest: 7} };
  enter(data, date, now, 'first');
  const first = { ...data.timer };
  const end = now + 30 * 60000;
  update(data, first, 'finish', end + 1200);
  update(data, first, 'finish', end + 1300);
  assert.equal(data.sessions.length, 1);
  assert.equal(data.sessions[0].ms, 30 * 60000);
  assert.deepEqual(data.rest, {id: 'first', until: end + 7 * 60000});
  enter(data, date, end + 30000, 'second');
  assert.equal(data.timer, undefined);
  enter(data, date, end + 5000000, 'third');
  assert.equal(data.timer.id, 'third');
  assert.equal(data.sessions.length, 1);
  assert.equal(data.rest, undefined);
  data.focusPrefs.auto = false;
  update(data, data.timer, 'cancel', end + 5002000);
  enter(data, date, end + 5004000, 'fourth');
  assert.equal(data.timer, undefined);
});

test('quick reload preserves progress and closing the desk excludes the gap before the next session', () => {
  const date = '2026-12-15', now = Date.parse(date + 'T09:00:00+08:00');
  const data = { tasks: [], sessions: [] };
  enter(data, date, now, 'first');
  enter(data, date, now + 8000, 'unused', { id: 'first', since: now, at: now + 5000 });
  assert.equal(elapsed(data.timer, now + 8000), 5000);
  assert.equal(data.timer.id, 'first');
  enter(data, date, now + 3600000, 'second', { id: 'first', since: data.timer.since, at: now + 15000 });
  assert.equal(data.sessions[0].ms, 12000);
  assert.equal(data.timer.id, 'second');
  assert.equal(data.timer.elapsed, 0);
});

function focusData() {
  return { sessions: [], timer: {
    id: 'focus', date: '2026-12-13', taskId: 't', text: '实验对照', duration: 25 * 60000,
    elapsed: 0, since: Date.parse('2026-12-13T23:58:00+08:00')
  } };
}

test('focus timers resume without counting pauses or losing already accrued time', () => {
  const data = focusData();
  const first = { ...data.timer };
  const now = first.since + 30000;
  update(data, first, 'toggle', now);
  assert.equal(elapsed(data.timer, now + 500000), 30000);
  update(data, first, 'toggle', now + 2000);
  assert.equal(data.timer.since, null, 'a stale tab cannot reverse the pause');
  update(data, { ...data.timer }, 'toggle', now + 100000);
  assert.equal(elapsed(data.timer, now), 30000);
  update(data, { ...data.timer }, 'end', now + 130000);
  assert.equal(data.sessions[0].ms, 60000);
  assert.equal(data.timer, undefined);
});

test('a late wake-up credits exactly one session to its start day even over midnight', () => {
  const data = focusData();
  const expected = { ...data.timer };
  const now = expected.since + 8 * 3600000;
  update(data, expected, 'finish', now);
  update(data, expected, 'finish', now + 100);
  assert.deepEqual(data.sessions, [{ id:'focus', date:'2026-12-13', taskId:'t', text:'实验对照', ms:1500000 }]);
  assert.equal(duration(3600000 + 120000 + 5600), '1 小时 2 分钟 5 秒');
});

test('a stale tab cannot end a newer session and cancellation creates no record', () => {
  const data = focusData();
  const expected = { ...data.timer };
  update(data, { ...expected, id: 'old' }, 'end', expected.since + 2000);
  assert.deepEqual(data.timer, expected);
  assert.throws(() => update(data, expected, 'end', expected.since + 500));
  update(data, expected, 'cancel', expected.since + 2000);
  assert.equal(data.timer, undefined);
  assert.deepEqual(data.sessions, []);
});

test('existing v1 task and review records remain readable; malformed records are not silently reset', () => {
  const old = {completed:['week-01-learning','week-01-project'],reviews:{'week-01':'保留原复盘'}};
  assert.deepEqual(parseStored(JSON.stringify(old)),old);
  assert.deepEqual(parseStored(null),{completed:[],reviews:{}});
  assert.throws(()=>parseStored('{oops'));
  assert.throws(()=>parseStored(JSON.stringify({completed:[],reviews:[]})));
});

test('a checkbox edit preserves changes and reviews saved by another window', () => {
  const latest = {completed:['week-01-learning'],reviews:{'week-01':'另一窗口刚写的复盘'}};
  const saved = mergeEdit(latest,{kind:'task',id:'week-01-project',checked:true});
  assert.deepEqual(saved.completed,['week-01-learning','week-01-project']);
  assert.equal(saved.reviews['week-01'],latest.reviews['week-01']);
  assert.deepEqual(latest.completed,['week-01-learning']);
  assert.deepEqual(mergeEdit(saved,{kind:'task',id:'week-01-learning',checked:false}).completed,['week-01-project']);
});

test('editing one review retains completion and all other weeks', () => {
  const latest = {completed:['week-02-evidence'],reviews:{'week-01':'旧复盘','week-02':'另一周'}};
  const saved = mergeEdit(latest,{kind:'review',id:'week-01',text:'新复盘'});
  assert.deepEqual(saved.completed,latest.completed);
  assert.deepEqual(saved.reviews,{'week-01':'新复盘','week-02':'另一周'});
  assert.equal(mergeEdit(latest,{kind:'review',id:'week-01',text:'长'.repeat(2100)}).reviews['week-01'].length,2000);
});

test('workweeks end on Friday and weekends keep the previous week available for review', () => {
  const { weeks } = require('../../_data/career.json');
  assert.deepEqual(scheduleForDate(weeks,'2026-11-15'),{index:0,status:'upcoming'});
  assert.deepEqual(scheduleForDate(weeks,'2026-11-27'),{index:1,status:'active'});
  assert.deepEqual(scheduleForDate(weeks,'2026-11-28'),{index:1,status:'weekend'});
  assert.deepEqual(scheduleForDate(weeks,'2026-11-29'),{index:1,status:'weekend'});
  assert.deepEqual(scheduleForDate(weeks,'2026-11-30'),{index:2,status:'active'});
  assert.deepEqual(scheduleForDate(weeks,'2027-02-08'),{index:11,status:'buffer'});
  assert.deepEqual(scheduleForDate(weeks,'2027-02-12'),{index:11,status:'buffer'});
  assert.deepEqual(scheduleForDate(weeks,'2027-02-15'),{index:12,status:'active'});
  assert.deepEqual(scheduleForDate(weeks,'2027-03-05'),{index:14,status:'active'});
  assert.deepEqual(scheduleForDate(weeks,'2027-03-06'),{index:14,status:'finished'});
  assert.deepEqual(scheduleForDate([],'2026-11-27'),{index:-1,status:'upcoming'});
  for (const { start, end, pause } of weeks) {
    const monday = new Date(start);
    assert.equal(monday.getUTCDay(),1);
    if (pause) {
      assert.equal(end, start);
      continue;
    }
    const friday = new Date(end);
    assert.equal(friday.getUTCDay(),5);
    assert.equal((friday - monday) / 86400000,4);
  }
});

test('the short week has just Monday, with no recommendations through Sunday', () => {
  const { weeks } = require('../../_data/career.json');
  assert.deepEqual(scheduleForDate(weeks, '2026-12-21'), {index:5, status:'active'});
  for (let day = 22; day <= 27; day++) {
    assert.deepEqual(scheduleForDate(weeks, `2026-12-${day}`), {index:5, status:'paused'});
  }
  assert.deepEqual(scheduleForDate(weeks, '2026-12-28'), {index:6, status:'active'});
  assert.equal(weeks[5].days.length, 1);
  for (const week of weeks.filter(week => week.days)) {
    const expected = [];
    for (let date = Date.parse(week.start); date <= Date.parse(week.end); date += 86400000) {
      expected.push(new Date(date).toISOString().slice(0, 10));
    }
    assert.deepEqual(week.days.map(day => day.date), expected);
  }
});

test('short reading sessions include practice and verification, with a valid daily reference', () => {
  const { weeks, resources } = require('../../_data/career.json');
  for (const week of weeks) {
    const sources = new Set([...week.source_ids, ...Object.keys(week.review_sources || {})]);
    for (const day of week.days || []) {
      assert.ok(day.morning?.trim(), day.date);
      assert.equal(Boolean(day.preview?.trim()), Boolean(day.verify?.trim()), day.date);
      assert.ok(sources.has(day.read) && resources[day.read]?.url, day.date);
    }
  }
});

test('the daily switch uses Shanghai time independently of Windows timezone', () => {
  assert.equal(shanghaiDate(new Date('2026-11-09T15:59:00Z')),'2026-11-09');
  assert.equal(shanghaiDate(new Date('2026-11-09T16:00:00Z')),'2026-11-10');
});
