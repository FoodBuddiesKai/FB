const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = filename => fs.readFileSync(path.join(__dirname, "../dist", filename), "utf8");

test("the community is a root tab with its own panel outside the persistent cart", () => {
  const html = source("index.html");
  const disclosure = html.match(/<details\b[^>]*\bid="communityDock"[^>]*>/g);
  assert.equal(disclosure?.length, 1);
  assert.doesNotMatch(disclosure[0], /\sopen(?:[\s=>])/);
  const offset = html.indexOf(disclosure[0]);
  const panel = html.slice(offset, html.indexOf("</details>", offset));
  assert.match(panel, /<summary\b[\s\S]*社区[\s\S]*<\/summary>/);
  assert.match(panel, /id="communityContent"/);
  assert.doesNotMatch(panel, /<(?:img|video|iframe)\b/);
  assert.match(html, /<section\b[^>]*id="catalog"[^>]*>\s*<\/section>/);
  const receipt = html.indexOf('id="receiptDetails"');
  assert.ok(receipt > html.indexOf("</details>", offset));
  assert.match(html, /<nav class="page-tabs"[^>]*>[\s\S]*data-nav="home"[^>]*>搭<[\s\S]*data-nav="community"[^>]*>社区</);
  assert.ok(html.indexOf('class="run-hero"') < html.indexOf('id="appScroll"'));
  assert.equal(html.indexOf('class="run-hero"'), html.lastIndexOf('class="run-hero"'));
});

test("every selectable dish has one focus target for a community link, including filtered menus", () => {
  const context = vm.createContext({ window: {} });
  for (const file of ["menu-data.js", "catalog.js"]) vm.runInContext(source(file), context, {filename: file});
  const catalog = context.window.PoolCatalog;
  const quantities = catalog.products.map((_, index) => index === 0 ? 2 : 0);
  for (const filter of ["all", "food", "drink"]) {
    const container = {};
    catalog.render(container, {quantities, editable: true, filter});
    for (const item of catalog.products) {
      const present = filter === "all" || filter === item.category;
      const targets = container.innerHTML.match(new RegExp('id="dish-' + item.id + '"', "g"));
      assert.equal(targets?.length || 0, Number(present), item.id);
    }
    assert.equal(quantities[0], 2);
  }
});

test("leaving the community closed never reads a feed, opens media or requests storage", () => {
  const lifecycle = {};
  const dock = {
    open: false,
    addEventListener(event, callback) { lifecycle[event] = callback; }
  };
  const context = {
    window: {
      FoodBuddiesCommunityStore: {listPosts() { assert.fail("closed disclosure requested posts"); }},
      addEventListener(event, callback) { lifecycle[event] = callback; }
    },
    document: {
      getElementById(id) { return id === "communityDock" ? dock : {}; },
      createElement() { assert.fail("closed disclosure rendered content"); }
    }
  };
  vm.runInNewContext(source("community.js"), context);
  lifecycle["community-run-change"]();
  lifecycle.pageshow();
  assert.equal(typeof lifecycle.toggle, "function");
});
