(() => {
  "use strict";

  const products = PoolMenu.map(([id, name, cents, category]) => ({
    id, name, cents, category, image: id === "meal" ? "assets/meal.webp" : "assets/menu/" + id + ".webp"
  }));
  const filters = [["all", "全部"], ["food", "餐品"], ["drink", "饮品"]];
  const price = cents => "$" + (cents / 100).toFixed(2);

  function text(value) {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  }

  function quantityControls(index, amount, editable) {
    const label = text(products[index].name);
    const minus = amount > 0 && editable
      ? '<button type="button" data-qty="' + index + '" data-delta="-1" aria-label="减少' + label + '">−</button>'
      : '';
    const count = amount ? '<span class="pool-cat-number">' + (editable ? '' : '×') + amount + '</span>' : '';
    return '<div class="pool-cat-quantity">' + minus + count +
      '<button class="pool-cat-add" type="button" data-qty="' + index + '" data-delta="1" aria-label="增加' + label + '"' +
      (!editable || amount >= 30 ? ' disabled' : '') + '><span aria-hidden="true">＋</span></button></div>';
  }

  function productCard(index, quantity, editable) {
    const p = products[index];
    const kind = p.category === "drink" ? "drink" : "food";
    const hero = index === 0;
    return '<article id="dish-' + text(p.id) + '" tabindex="-1" class="pool-cat-card pool-cat-' + kind + (hero ? ' pool-cat-featured' : '') + '">' +
      '<div class="pool-cat-photo"><img src="' + p.image + '" alt="" loading="' + (index < 2 ? "eager" : "lazy") + '" decoding="async">' +
      (hero ? '<span>示意图</span>' : '') + '</div><div class="pool-cat-details">' +
      '<h3 lang="' + (hero ? "zh-CN" : "en") + '">' + text(p.name) + '</h3>' +
      '<div class="pool-cat-bottom"><strong>' + price(p.cents) + '</strong>' +
      quantityControls(index, quantity, editable) + '</div></div></article>';
  }

  function render(container, { quantities, editable, filter = "all" }) {
    if (!filters.some(([key]) => key === filter)) filter = "all";
    const buttons = filters.map(([key, label]) =>
      '<button type="button" data-filter="' + key + '" aria-pressed="' + (filter === key) + '">' + label + '</button>'
    ).join("");
    const cards = products.map((product, index) => {
      if (filter !== "all" && filter !== product.category) return "";
      return productCard(index, quantities[index] || 0, editable);
    }).join("");
    container.innerHTML = '<div class="pool-cat-filters" role="group" aria-label="筛选菜单">' + buttons +
      '</div>' +
      '<div class="pool-cat-grid">' + cards + '</div>';
  }

  window.PoolCatalog = { products, render };
})();
