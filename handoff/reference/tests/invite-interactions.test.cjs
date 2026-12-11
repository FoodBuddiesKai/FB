const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const dist = path.join(__dirname, '../dist');
const runUrl = 'https://example.test/?run=umn-afternoon&day=2026-12-11';
const inviteText = '已有 20 位饭搭子，上午 9 点截单。';

class Element {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.events = {};
    this.attributes = {};
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(key, value) { this.attributes[key] = value; }
  addEventListener(key, callback) { this.events[key] = callback; }
  async click() { await this.events.click?.(); }
  focus() { this.focused = true; }
  select() { this.selected = true; }
}

function mount(navigator) {
  const modal = new Element('div');
  const createElement = tag => {
    const el = new Element(tag);
    if (tag === 'canvas') {
      el.rectangles = [];
      el.getContext = () => ({fillRect: (...rect) => el.rectangles.push(rect)});
      el.toDataURL = type => 'data:' + type + ';base64,TEST_IMAGE';
    }
    return el;
  };
  const document = {createElement, createElementNS: (_,tag) => createElement(tag),
    getElementById: id => { assert.equal(id,'modalbody'); return modal; }};
  const context = vm.createContext({window:{}, navigator, document, URL, location:new URL(runUrl)});
  for (const file of ['assets/pool-qr.js','share-module.js']) {
    vm.runInContext(fs.readFileSync(path.join(dist,file),'utf8'),context,{filename:file});
  }
  context.window.PoolShare.render({runUrl,inviteText});
  const [bar, grid, panel, status] = modal.children[0].children;
  const tile = name => grid.children.find(child => child.attributes['aria-label'] === name);
  return {bar, grid, panel, status, tile};
}

test('opening the invitation sheet offers 20 unique destinations and copies the exact dated run', async () => {
  let copied, shared;
  const {bar,grid,panel,status,tile} = mount({userAgent:'iPhone',
    clipboard:{writeText:async text => {copied=text;}}, share:async data => {shared=data;}});
  assert.equal(new Set(grid.children.map(child => child.attributes['aria-label'])).size, 20);
  assert.equal(grid.children.length, 20);
  assert.equal(bar.children[0].value, runUrl);
  await bar.children[1].click();
  assert.equal(copied, runUrl);
  assert.equal(status.textContent, '链接已复制');
  for (const [name,param] of [['Facebook','u'],['LinkedIn','url'],['WhatsApp','text']]) {
    assert.ok(new URL(tile(name).href).searchParams.get(param).endsWith(runUrl));
  }
  assert.equal(tile('短信').href, 'sms:&body=' + encodeURIComponent(inviteText+'\n'+runUrl));
  await tile('更多分享').click();
  assert.equal(shared.url,runUrl);
  assert.equal(shared.title,'邀请饭搭子');
  assert.equal(panel.hidden,true);
});

test('QR, manual-platform and fallback sharing stay on the same dated invitation', async () => {
  const {bar,panel,status,grid,tile} = mount({userAgent:'Android'});
  await tile('二维码').click();
  assert.equal(grid.hidden,true);
  const canvas = panel.children.find(node => node.tag==='canvas');
  assert.equal(canvas.width, canvas.height);
  assert.ok(canvas.rectangles.length>100);
  assert.equal(panel.children.find(node => node.download).download, 'FoodBudies-2026-12-11.png');
  await panel.children[0].children[1].click();
  assert.equal(grid.hidden,false);
  await tile('Instagram Story').click();
  assert.equal(panel.children.find(node => node.tag==='a').href,'https://www.instagram.com/');
  await panel.children[0].children[1].click();
  await tile('更多分享').click();
  const copy = panel.children.find(node => node.textContent==='复制整条邀请');
  await copy.click();
  assert.equal(bar.children[0].value, inviteText+'\n'+runUrl);
  assert.equal(bar.children[0].selected, true);
  assert.equal(status.textContent,'已选中，长按或按复制键');
});
