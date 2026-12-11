const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(language) {
  const window = {localStorage:{getItem(name) {
    assert.equal(name, 'foodbudies-locale');
    return language;
  }}};
  // Test the same translator used by sharing and accessible labels before UI mount.
  const document = {readyState:'loading', addEventListener() {}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../dist/locale.js'),'utf8'),{window,document});
  return window.FoodBudiesLocale;
}

test('the saved language drives navigation, pricing and outbound invitations', () => {
  const locale = load('en');
  assert.equal(locale.get(),'en');
  assert.equal(locale.t('我的搭饭'),'My Meals');
  assert.equal(locale.t('提醒大厅'),'Reminders');
  assert.equal(locale.t('配送 约$2.27 / 人'),'Delivery ≈$2.27 / person');
  assert.equal(locale.t('配送 $2.50 / 人'),'Delivery $2.50 / person');
  assert.equal(locale.t('（演示）12/11 一起拼餐？已有 22 人平摊 $50 配送，明州时间上午 9 点截单。'),
    '(Demo) Join our 12/11 meal run! 22 people are splitting $50 delivery. Order by 9 AM Minnesota time.');
  assert.equal(locale.t('问这件：订单'),'Ask about 订单');
});

test('first use and unknown preferences retain the original Chinese copy', () => {
  for (const saved of [null, 'zh', 'fr']) {
    const locale = load(saved);
    assert.equal(locale.get(),'zh');
    assert.equal(locale.t('饭搭子余额'),'饭搭子余额');
  }
});

test('the globe immediately alternates languages and announces the next choice', () => {
  const stored = new Map(), handlers = new Map(), aria = new Map(), target = {};
  const globe = {
    addEventListener: (type, callback) => handlers.set(type, callback),
    setAttribute: (name, value) => aria.set(name, value),
    querySelector: selector => selector === '[data-language-target]' ? target : null,
  };
  const document = {
    readyState:'complete', documentElement:{}, body:{isConnected:false},
    getElementById: id => id === 'fb-language' ? globe : null,
    dispatchEvent() {},
  };
  const window = {localStorage:{
    setItem: (key,value) => stored.set(key,value),
    getItem: key => stored.get(key),
  }};
  class MutationObserver { observe() {} }
  class CustomEvent {}
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../dist/locale.js'),'utf8'), {window,document,MutationObserver,CustomEvent});
  assert.equal(document.documentElement.lang,'zh-CN');
  assert.equal(aria.get('aria-label'),'切换至 English');
  assert.equal(target.textContent,'EN');
  handlers.get('click')();
  assert.equal(document.documentElement.lang,'en');
  assert.equal(aria.get('aria-label'),'Switch to 中文');
  assert.equal(target.textContent,'中');
  assert.equal(stored.get('foodbudies-locale'),'en');
  handlers.get('click')();
  assert.equal(document.documentElement.lang,'zh-CN');
  assert.equal(aria.get('aria-label'),'切换至 English');
  assert.equal(target.textContent,'EN');
});
