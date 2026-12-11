const test = require("node:test");
const assert = require("node:assert/strict");
const miner = require("../dist/miner-chat.js");

test("idle prompts wait for uninterrupted visibility and activity allowance, and stop after two", () => {
  let next = null, allowed = false;
  const events = [];
  const clock = {clearTimeout(){next = null;}, setTimeout(fn, ms){next = {fn,ms};return 1;}};
  const idle = miner.idleSchedule(() => allowed, i => events.push(i), clock);
  idle.restart();assert.equal(next.ms, 45000);next.fn();assert.deepEqual(events,[]);
  allowed=true;idle.restart();assert.equal(next.ms,45000);next.fn();
  assert.deepEqual(events,[1]);idle.restart();assert.equal(next.ms,180000);
  idle.stop();assert.equal(next,null);idle.restart();next.fn();assert.deepEqual(events,[1,2]);
  idle.restart();assert.equal(next,null);
});

test("questions distinguish pickup from cutoff, and never offer transactions or an invented personal balance", () => {
  assert.equal(miner.topic("几点取餐"),"pickup");
  assert.equal(miner.topic("When does my food arrive?"),"pickup");
  assert.equal(miner.topic("几点截单，下班还能取餐吗？"),"cutoff");
  assert.equal(miner.topic("how much is the delivery fee?"),"fee");
  assert.equal(miner.topic("差额退到哪？"),"refund");
  assert.equal(miner.topic("帮我付款"),"other");
  assert.equal(miner.topic("我学什么专业"),"other");
  const state = {language:"zh",phase:"open",pastCutoff:false,feeText:"22人的实时价格"};
  assert.equal(miner.reply("fee",state),state.feeText);
  assert.match(miner.reply("refund", state),/若最终有 25 人，每人退 \$3/);
  assert.match(miner.reply("refund", {...state,phase:"cancelled"}),/其余退回原支付方式/);
  assert.match(miner.reply("cutoff", {...state,pastCutoff:true}),/已在明州时间上午 9 点截单/);
});
