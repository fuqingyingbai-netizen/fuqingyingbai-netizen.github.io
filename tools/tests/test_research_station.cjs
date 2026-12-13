const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../../_data/research_station.json');
const { calculate, sqlFor, createSession, reduceSession, sanitizeReviews, reviewMarkdown } = require('../../assets/js/research-station.js');

function reachRepair() {
  let state = createSession();
  for (const action of [
    { type: 'PREDICT', value: 'metric' }, { type: 'NEXT' }, { type: 'INJECT' },
    { type: 'DIAGNOSE', value: 'retrieval' }, { type: 'NEXT' }
  ]) state = reduceSession(state, action);
  return state;
}

test('baseline includes only paid orders in the requested month', () => {
  const result = calculate(config.orders, config.month, 'paid_cents');
  assert.deepEqual(result, { cents: 27500, ids: ['D001', 'D002', 'D003'] });
  assert.equal(calculate(config.orders, '2026-10', 'paid_cents').cents, 9900);
  assert.equal(calculate(config.orders, '2026-08', 'paid_cents').cents, 0);
});

test('wrong source changes the metric without changing the selected orders', () => {
  const baseline = calculate(config.orders, config.month, 'paid_cents');
  const injected = calculate(config.orders, config.month, 'gross_cents');
  assert.deepEqual(injected.ids, baseline.ids);
  assert.equal(injected.cents, 35000);
  assert.equal(injected.cents - baseline.cents, 7500);
});

test('money is summed in integer cents and unsafe amounts are rejected', () => {
  const rows = [
    { id: 'a', date: '2026-09-01', status: 'paid', paid_cents: 10 },
    { id: 'b', date: '2026-09-02', status: 'paid', paid_cents: 20 }
  ];
  assert.equal(calculate(rows, config.month, 'paid_cents').cents, 30);
  assert.throws(() => calculate([{ ...rows[0], paid_cents: 0.1 }], config.month, 'paid_cents'));
  assert.throws(() => calculate(config.orders, config.month, 'unknown'));
});

test('illustrative SQL preserves filters and handles the December boundary', () => {
  assert.match(sqlFor('2026-12', 'paid_cents'), /2027-01-01/);
  assert.match(sqlFor(config.month, 'gross_cents'), /SUM\(gross_cents\) \/ 100.0/);
  assert.match(sqlFor(config.month, 'paid_cents'), /status = 'paid'/);
  assert.throws(() => sqlFor('2026-13', 'paid_cents'));
  assert.throws(() => sqlFor(config.month, 'anything; DROP TABLE'));
});

test('experiment cannot skip prediction, injection or diagnosis', () => {
  const initial = createSession();
  assert.deepEqual(reduceSession(initial, { type: 'NEXT' }), initial);
  assert.deepEqual(reduceSession(initial, { type: 'NAVIGATE', step: 4 }), initial);
  assert.deepEqual(reduceSession(initial, { type: 'INJECT' }), initial);
  let state = reduceSession(initial, { type: 'PREDICT', value: 'metric' });
  state = reduceSession(state, { type: 'NEXT' });
  assert.equal(state.step, 1);
  assert.equal(reduceSession(state, { type: 'NEXT' }).step, 1);
  state = reduceSession(state, { type: 'INJECT' });
  assert.equal(state.step, 2);
  assert.equal(state.injected, true);
  assert.equal(reduceSession(state, { type: 'NEXT' }).step, 2);
});

test('syntax-only and wording-only repairs do not restore the baseline', () => {
  for (const value of ['syntax', 'wording']) {
    let state = reduceSession(reachRepair(), { type: 'SELECT_REPAIR', value });
    state = reduceSession(state, { type: 'APPLY_REPAIR' });
    assert.equal(state.attempted, true);
    assert.equal(state.repaired, false);
    assert.equal(reduceSession(state, { type: 'NEXT' }).step, 3);
    assert.equal(reduceSession(state, { type: 'NAVIGATE', step: 4 }).step, 3);
  }
});

test('repairing the source unlocks review; another attempt starts from the fault', () => {
  let state = reduceSession(reachRepair(), { type: 'SELECT_REPAIR', value: 'source' });
  state = reduceSession(state, { type: 'APPLY_REPAIR' });
  assert.equal(state.repaired, true);
  assert.equal(reduceSession(state, { type: 'NEXT' }).step, 4);
  state = reduceSession(state, { type: 'SELECT_REPAIR', value: 'syntax' });
  assert.equal(state.repaired, false);
  assert.equal(state.maxStep, 3);
  assert.deepEqual(reduceSession(state, { type: 'RESET' }), createSession());
});

test('saved reviews are bounded and exported with data provenance and evidence', () => {
  assert.throws(() => sanitizeReviews(null));
  assert.throws(() => sanitizeReviews([]));
  const reviews = sanitizeReviews({ observation: 'a'.repeat(2000), reason: '口径从资料开始改变', verification: '同数据对照', extra: 'ignored' });
  assert.equal(reviews.observation.length, 1500);
  assert.equal(Object.keys(reviews).length, 3);
  const report = reviewMarkdown(config, createSession(), reviews, '2026-10-21');
  assert.match(report, /275.00 元/);
  assert.match(report, /350.00 元/);
  assert.match(report, /D001、D002、D003/);
  assert.match(report, /不代表真实项目或模型的运行记录/);
  assert.match(report, /尚未验证成功/);
});
