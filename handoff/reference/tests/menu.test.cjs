const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const context = { window: {} };
vm.createContext(context);
for (const script of ["menu-data.js", "catalog.js"]) {
  const source = fs.readFileSync(path.join(__dirname, "../dist", script), "utf8");
  vm.runInContext(source, context, { filename: script });
}
const catalog = context.window.PoolCatalog;

function addButtons(filter, editable, firstQuantity = 0) {
  const target = {};
  const quantities = catalog.products.map((_, i) => i === 0 ? firstQuantity : 0);
  catalog.render(target, { quantities, editable, filter });
  return Array.from(target.innerHTML.matchAll(/<button\b[^>]*data-delta="1"[^>]*>[\s\S]*?<\/button>/g), m => m[0]);
}

for (const [filter, count] of [["all", 10], ["food", 7], ["drink", 3]]) {
  test(`${filter}: show a plus on each item before and after cutoff`, () => {
    for (const editable of [true, false]) {
      const buttons = addButtons(filter, editable);
      assert.equal(buttons.length, count);
      for (const button of buttons) {
        assert.match(button, /＋/);
        assert.match(button, /aria-label="增加[^"]+"/);
        assert.equal(/\bdisabled\b/.test(button), !editable);
      }
    }
  });
}

test("the per-item limit disables only that item's plus", () => {
  const buttons = addButtons("all", true, 30);
  assert.match(buttons[0], /\bdisabled\b/);
  for (const button of buttons.slice(1)) assert.doesNotMatch(button, /\bdisabled\b/);
});

test("switching meal filters updates the selected tab, products and preserved quantities", () => {
  const quantities = catalog.products.map(p => p.id === "meal" ? 2 : p.id === "purple-tea" ? 1 : 0);
  for (const [filter, total] of [["all",10],["food",7],["drink",3],["all",10]]) {
    const container = {};
    catalog.render(container, {quantities, editable:true, filter});
    const tabs = [...container.innerHTML.matchAll(/<button[^>]*data-filter="([^"]+)"[^>]*>/g)];
    assert.deepEqual(tabs.map(m => m[1]), ["all","food","drink"]);
    assert.deepEqual(tabs.filter(m => m[0].includes('aria-pressed="true"')).map(m => m[1]), [filter]);
    assert.equal((container.innerHTML.match(/id="dish-/g) || []).length, total);
    assert.doesNotMatch(container.innerHTML, /filter-count|\d+ 道餐品|\d+ 款饮品/);
    for (const product of catalog.products) {
      const shown = filter === "all" || product.category === filter;
      assert.equal(container.innerHTML.includes('id="dish-' + product.id + '"'), shown);
    }
  }
  assert.equal(quantities[0],2);
  assert.equal(quantities[7],1);
});
