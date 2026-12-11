const assert = require('node:assert/strict');
const test = require('node:test');
const pricing = require('../dist/pricing.js');

test('the mobile track shows exactly three successive milestones every five people, with no final flag', () => {
  for (const [count, expected] of [
    [0, [5,10,15]], [5, [5,10,15]], [9, [5,10,15]], [10, [5,10,15]],
    [14, [5,10,15]], [15, [10,15,20]], [20, [15,20,25]], [24, [15,20,25]],
    [25, [20,25,30]], [51, [45,50,55]], [1000, [995,1000,1005]]
  ]) {
    assert.deepEqual(pricing.track(count).flags, expected);
    assert.ok(count < pricing.nextFlag(count) && pricing.nextFlag(count) <= count + 5);
  }
  assert.equal(pricing.track(0).progress, 0);
  assert.equal(pricing.track(20).progress, 50);
  assert.ok(pricing.track(21).progress > pricing.track(20).progress);
});

test('labels distinguish the minimum, exact prices, estimated averages, and fractions of a cent', () => {
  for (const [n, text] of [[5, '未起送'], [9, '未起送'], [10, '$5.00'], [15, '约$3.33'],
    [17, '约$2.94'], [20, '$2.50'], [25, '$2.00'], [45, '约$1.11'], [50, '$1.00'],
    [5000, '$0.01'], [5001, '<$0.01']]) assert.equal(pricing.deliveryLabel(n), text);
  const fees = pricing.splitCents(15);
  assert.deepEqual(fees, [...Array(5).fill(334), ...Array(10).fill(333)]);
  assert.equal(fees.reduce((sum, fee) => sum + fee, 0), 5000);
});

test('the cart and rail fill use the same flag-to-flag fraction at 20 through 25 people', () => {
  for (const [n, fraction, label] of [[20,0,'$2.50'], [21,0.2,'约$2.38'], [22,0.4,'约$2.27'],
    [23,0.6,'约$2.17'], [24,0.8,'约$2.08']]) {
    const {flags, progress} = pricing.track(n);
    assert.deepEqual(flags, [15,20,25]);
    const local = (progress - 50) / (100 / 3);
    assert.ok(Math.abs(local - fraction) < 0.000001, 'incorrect position at ' + n);
    assert.equal(pricing.deliveryLabel(n), label);
  }
  assert.deepEqual(pricing.track(25), {flags:[20,25,30], progress:50});
  assert.equal(pricing.deliveryLabel(25), '$2.00');
  for (const n of [5,10,15,20,25,55]) {
    const {flags,progress} = pricing.track(n);
    const mark = 100 * (flags.indexOf(n) + 0.5) / 3;
    assert.ok(Math.abs(mark-progress) < 0.000001, 'off-centre at flag ' + n);
  }
});

test('DaDa uses confirmed participants, the next five-person flag and the current run phase', () => {
  assert.equal(pricing.minerMessage(22, 'open'), '已搭 22 人啦！现在配送费约 $2.27/人，再搭 3 人就是 $2/人啦。');
  assert.equal(pricing.minerMessage(25, 'open'), '已搭 25 人啦！现在配送费 $2/人，再搭 5 人，人均约 $1.67 啦。');
  assert.match(pricing.minerMessage(50, 'open', 'en'), /5 more for about \$0\.91/);
  assert.match(pricing.minerMessage(9, 'open'), /1 人就起送，配送 \$5/);
  assert.match(pricing.minerMessage(0, 'open'), /10 人就起送，配送 \$5/);
  assert.match(pricing.minerMessage(5001, 'open'), /不足 \$0\.01/);
  assert.match(pricing.minerMessage(22, 'locked'), /已截单，22 人成团。人均配送 约 \$2\.27/);
  assert.doesNotMatch(pricing.minerMessage(9, 'cancelled'), /\$|再搭/);
  for (const lang of ['zh', 'en']) for (const phase of ['sync','upcoming']) {
    assert.doesNotMatch(pricing.minerMessage(22,phase,lang), /22|\$/);
  }
});
