// Execute from a local development machine with Playwright Chromium installed.
// This loopback-only smoke test uses a new browser context and simulated payments.
const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {readFile} = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');
const checkChatKeyboard = require('../tests/support/chat-keyboard-geometry.cjs');

const dist = path.resolve(__dirname, '../dist');
const types = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript',
  '.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png'};
async function serve(request, response) {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  const file = path.resolve(dist, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(dist + path.sep)) { response.writeHead(403).end(); return; }
  try {
    const bytes = await readFile(file);
    response.writeHead(200, {'Content-Type':types[path.extname(file)] || 'application/octet-stream'}).end(bytes);
  } catch { response.writeHead(404).end(); }
}

async function testQuickChat(page) {
  const form = page.locator('.chat-quick-compose');
  const field = form.locator('textarea');
  const send = form.locator('button[type="submit"]');
  await field.waitFor();
  assert.equal(await send.isVisible(), false);
  assert.equal(await page.locator('#cartBar').isVisible(), false);
  const initialHeight=await field.evaluate(e=>e.offsetHeight);
  await field.fill('第一行\n第二行');
  await page.waitForFunction(()=>{const t=document.querySelector('.chat-quick-input');return t?.offsetHeight>44 && t.scrollHeight<=t.clientHeight;});
  await field.fill('第一行\n第二行\n第三行\n第四行');
  await page.waitForFunction(()=>{const t=document.querySelector('.chat-quick-input');return t?.offsetHeight===92 && t.scrollHeight>t.clientHeight;});
  await field.fill('');
  await page.waitForFunction(height=>document.querySelector('.chat-quick-input')?.offsetHeight===height,initialHeight);
  await field.fill('唠唠快速发布');
  await field.press('Enter');
  const post = page.locator('.community-post').filter({hasText:'唠唠快速发布'});
  await post.waitFor();
  await post.locator('.community-comments-toggle').click();
  await post.locator('.community-comment-form input').fill('一会见');
  await post.locator('.community-comment-form button[type="submit"]').click();
  await post.locator('.community-comments').getByText('一会见', {exact:false}).waitFor();
  await form.locator('.chat-quick-emoji').click();
  await form.locator('[data-chat-emoji="🍚"]').click();
  assert.equal(await field.inputValue(),'🍚');
  await page.locator('#returnMeals').click();
  assert.equal(await page.locator('#home').isVisible(),true);
  await page.locator('.page-tabs [data-nav="community"]').click();
  assert.equal(await field.inputValue(),'🍚');
  assert.equal(await page.locator('#returnMeals').innerText(),'搭');
  await field.fill('');
  assert.equal(await page.locator('.community-bar > button').count(),0);
  await form.locator('.chat-quick-camera').click();
  assert.match(await form.locator('.chat-quick-photo').getAttribute('accept'),/video\/mp4/);
  const dishes=form.locator('.chat-quick-dish select');
  await dishes.selectOption({index:1});
  assert.equal(await form.locator('.chat-quick-product').isVisible(),true);
  await form.locator('.chat-quick-unlink').click();
  assert.equal(await form.locator('.chat-quick-product').isVisible(),false);
  await form.locator('.chat-quick-camera').click();
  assert.equal(await form.locator('.chat-quick-snap').getAttribute('capture'),'environment');
  const chosen = page.waitForEvent('filechooser');
  await form.locator('.chat-quick-library').click();
  await (await chosen).setFiles(path.join(dist,'assets/meal.webp'));
  await form.locator('.chat-quick-preview img').waitFor();
  await send.click();
  await page.locator('.community-feed article').first().locator('.community-media-box img').waitFor();
  assert.equal(await page.locator('.community-feed article').first().locator('.community-post-text').count(), 0);
}

async function testMovingSale(page) {
  const bar = page.locator('.market-publish-bar');
  const start = bar.getByRole('button', {name:'发闲置', exact:true});
  await start.waitFor();
  assert.equal(await page.locator('.community-bar .community-write').count(),0);
  assert.equal(await page.locator('#cartBar').isVisible(),false);
  const pinned = await bar.boundingBox();
  await page.locator('#appScroll').evaluate(el=>{el.scrollTop=el.scrollHeight;});
  assert.equal((await bar.boundingBox()).y,pinned.y);
  await start.click();
  assert.equal(await bar.isVisible(),false);
  const form = page.locator('form.market-compose');
  const rows = form.locator('.market-edit-row');
  await form.locator('.market-bulk-photos').setInputFiles([
    path.join(dist,'assets','miner.png'), path.join(dist,'assets','paper-grain.png')
  ]);
  assert.equal(await rows.count(), 2);
  const ids = await rows.evaluateAll(entries => entries.map(row => row.dataset.itemId));
  await rows.nth(0).locator('.market-name').fill('测试台灯');
  await rows.nth(0).locator('.market-price').fill('8');
  await rows.nth(1).locator('.market-name').fill('测试课本');
  await rows.nth(1).locator('.market-price').fill('5.25');
  await rows.nth(1).getByRole('button', {name:'移除照片'}).click();
  await form.locator('.market-add-row').click();
  await rows.nth(2).locator('.market-name').fill('测试收纳盒');
  await rows.nth(2).locator('.market-price').fill('0');
  await rows.nth(1).locator('.market-move-up').click();
  assert.equal(await rows.nth(0).getAttribute('data-item-id'), ids[1]);
  await form.getByRole('button', {name:/^发布/}).click();
  const post = page.locator('article.community-post').filter({hasText:'测试台灯'});
  const open = post.locator('.market-open');
  await open.waitFor();
  assert.equal(await post.count(), 1);
  assert.match(await open.textContent(), /3 件/);
  await open.click();
  assert.equal(await bar.isVisible(),false);
  assert.equal(await page.locator('#cartBar').isVisible(),false);
  const products = page.locator('.market-detail-item');
  assert.deepEqual(await products.locator('h4').allTextContents(), ['测试课本','测试台灯','测试收纳盒']);
  assert.deepEqual(await products.evaluateAll(entries => entries.map(row => row.dataset.itemId).slice(0,2)), [ids[1], ids[0]]);
  assert.match(await products.nth(0).textContent(), /5.25/);
  assert.match(await products.nth(2).textContent(), /免费|\$0.00/);
  assert.equal(await products.nth(0).locator('.market-detail-photo').count(), 0);
  await products.nth(1).scrollIntoViewIfNeeded();
  await products.nth(1).locator('img').waitFor({state:'visible'});
  assert.equal(await products.nth(2).locator('.market-detail-photo').count(), 0);
  await products.nth(0).getByRole('button', {name:/问这件/}).click();
  const comment = page.locator('.community-comment-form:visible');
  await comment.locator('input').fill('周五可以取吗？');
  await comment.getByRole('button', {name:'发送'}).click();
  await page.locator('.community-comments:visible').getByText('周五可以取吗？', {exact:false}).first().waitFor();
  await page.locator('.market-back:visible').click();
  assert.equal(await bar.isVisible(),true);
}

async function testReminderHall(page) {
  const form = name => page.locator('[data-reminder-form="' + name + '"]');
  const text = name => form(name).locator('[name="text"]');
  const send = name => form(name).locator('button[type="submit"]').click();
  await form('message').waitFor();
  assert.equal(await page.locator('.reminder-notice').count(), 0);
  await text('message').fill('我在南门等。');
  await send('message');
  await page.locator('.reminder-message').filter({hasText:'我在南门等。'}).waitFor();
  assert.equal(await page.locator('.reminder-message .reminder-admin').count(), 0);
  await page.locator('[data-reminder-action="compose"]').click();
  await form('arrival').locator('[name="pickup"]').fill('Coffman 南门');
  await text('arrival').fill('小饭盒到了。');
  await send('arrival');
  await page.locator('.reminder-notice .reminder-admin').waitFor();
  assert.equal(await page.locator('.reminder-pickup').textContent(), 'Coffman 南门');
  await page.locator('[data-reminder-action="thread"]').click();
  await text('reply').fill('我来取餐。');
  await send('reply');
  await page.locator('.reminder-reply[data-own="true"]').filter({hasText:'我来取餐。'}).waitFor();
  assert.equal(await page.locator('#reminderHall [data-reminder-form]').count(),1);
  const photo=page.locator('[data-chat-photo]');
  const fixture={name:'campus.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')};
  await photo.setInputFiles(fixture);
  await page.locator('.chat-attachment img').waitFor();
  await page.locator('[data-reminder-action="remove-photo"]').click();
  assert.equal(await page.locator('.chat-attachment img').count(),0);
  await photo.setInputFiles(fixture);
  await page.locator('.chat-attachment img').waitFor();
  await send('message');
  await page.locator('.chat-row[data-own="true"] .chat-image').waitFor();
  await page.locator('#fb-language').click();
  assert.equal(await page.locator('html').getAttribute('lang'),'en');
  assert.equal(await page.locator('#fb-language').textContent(),'中');
  assert.equal(await page.locator('#fb-language').getAttribute('aria-label'),'Switch to 中文');
  await page.locator('.campus-chat-history[aria-label="Chat history"]').waitFor();
  assert.equal(await page.locator('.reminder-pickup').textContent(), 'Coffman 南门');
  await page.reload();
  await page.locator('.reminder-message').filter({hasText:'我在南门等。'}).waitFor();
  await page.waitForFunction(()=>document.querySelector('.chat-image')?.naturalWidth===1);
  await page.locator('.reminder-reply[data-own="true"]').filter({hasText:'我来取餐。'}).waitFor();
  await page.locator('#fb-language').click();
  assert.equal(await page.locator('html').getAttribute('lang'),'zh-CN');
  assert.equal(await page.locator('#fb-language').getAttribute('aria-label'),'切换至 English');
  assert.equal(await page.locator('#fb-language').textContent(),'EN');
}

async function testViewport(browser, base, width) {
  const context = await browser.newContext({viewport:{width, height:800}, timezoneId:'America/Chicago', reducedMotion:'reduce'});
  try {
    // Exercise native/clipboard callbacks without writing to a real clipboard
    // or opening another app. All external network requests are disabled.
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {value:{writeText:async value => {window.testCopy = value;}}});
      Object.defineProperty(navigator, 'share', {value:async data => {window.testShare = data;}});
    });
    await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/?demo=1');
    const click = selector => page.locator(selector + ':visible').first().click();
    const count = value => page.waitForFunction(expected => document.getElementById('ride').getAttribute('aria-label').startsWith(expected+' '), value);
    const text = selector => page.locator(selector).textContent();
    async function verifyTrack(expected) {
      const labels = await page.locator('.station-label').evaluateAll(items => items.map(label => {
        const count = label.querySelector('b'), price = label.querySelector('small');
        const a = count.getBoundingClientRect(), b = price.getBoundingClientRect();
        return {text:[count.textContent, price.textContent], left:a.left, right:b.right,
          inline:b.left >= a.right - 1 && Math.min(a.bottom,b.bottom) > Math.max(a.top,b.top)};
      }));
      assert.deepEqual(labels.map(label => label.text), expected);
      for (const [i, label] of labels.entries()) {
        assert.ok(label.inline && label.left >= 0 && label.right <= width, 'clipped or wrapped flag: ' + JSON.stringify(label));
        if (i) assert.ok(labels[i-1].right <= label.left, 'overlapping flags');
      }
    }
    async function verifyPosition(fraction) {
      const measure = await page.evaluate(() => {
        const flags = [...document.querySelectorAll('.station')].map(n => n.getBoundingClientRect().left);
        const cart = document.querySelector('#traveler').getBoundingClientRect();
        return {from:flags[1], to:flags[2], cart:cart.left + cart.width/2,
          fill:document.querySelector('#rideFill').getBoundingClientRect().right};
      });
      const expected = measure.from + fraction * (measure.to - measure.from);
      assert.ok(Math.abs(measure.cart - expected) <= 1, 'cart ' + JSON.stringify(measure));
      assert.ok(Math.abs(measure.fill - expected) <= 1, 'fill ' + JSON.stringify(measure));
    }
    await count(22);
    await verifyTrack([['15人','约$3.33'],['20人','$2.50'],['25人','$2.00']]);
    assert.equal(await page.locator('.run-hero button:visible').count(),2);
    assert.equal(await page.locator('.run-hero #heroInvite').isVisible(),true);
    const clock = await page.locator('.run-clock').boundingBox();
    const row = await page.locator('#cutoffPrefix').boundingBox();
    const cutoff=await page.locator('#cutoffLabel').boundingBox();
    assert.ok(row.y+row.height<=cutoff.y+1,'countdown above cutoff');
    const initialTotal=await text('#totalPrice');
    const receiptColors=await page.evaluate(()=>[
      getComputedStyle(document.querySelector('#totalPrice')).color,
      getComputedStyle(document.querySelector('#prepayInfo')).color,
      getComputedStyle(document.querySelector('.receipt-chevron')).borderTopColor
    ]);
    assert.deepEqual(receiptColors,['rgb(183, 47, 35)','rgb(101, 87, 72)','rgb(101, 87, 72)']);
    assert.equal(await page.locator('#cartBar #itemCount').count(),0);
    await click('#prepayInfo');
    assert.equal(await text('#dialogTitle'),'预付怎么算');
    assert.match(await text('#modalbody'),/若截单时共 25 人/);
    assert.equal(await page.locator('#modalbody [data-action="confirm"]').count(),0);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#dialog').isVisible(),false);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'prepayInfo');
    assert.equal(await text('#totalPrice'),initialTotal);
    await click('#receiptDetails summary');
    assert.equal(await page.locator('#receiptDetails').getAttribute('open'),'');
    assert.equal(await page.locator('#dialog').isVisible(),false);
    await click('#receiptDetails summary');
    const card = await page.locator('.run-hero').boundingBox();
    assert.ok(Math.abs(clock.x-row.x)<2 && clock.x-card.x<=22,'left-aligned double clock');
    await verifyPosition(0.4);
    await click('#modeText');
    async function step(delta,value) {
      await click('[data-people="' + delta + '"]');
      await count(value);
    }
    for (const [people,relative] of [[23,.6],[24,.8],[25,0]]) {
      await step(1,people);
      await verifyPosition(relative);
      assert.match(await text('#demoPeople'),new RegExp('^'+people+' 人$'));
    }
    await verifyTrack([['20人','$2.50'],['25人','$2.00'],['30人','约$1.67']]);
    await step(-5,20);
    await verifyPosition(0);
    await step(1,21);
    await verifyPosition(.2);
    await step(1,22);
    await click('#dialog .close');
    for (const [filter, expected] of [['food',7],['drink',3],['all',10]]) {
      await click('[data-filter="'+filter+'"]');
      assert.equal(await page.locator('.pool-cat-card:visible').count(), expected);
      assert.equal(await page.locator('[data-filter="'+filter+'"]').getAttribute('aria-pressed'),'true');
      await verifyPosition(.4);
    }
    const location = () => page.locator('#mineMap').evaluate(node => node.getBoundingClientRect().top);
    const top = await location();
    await page.locator('#appScroll').evaluate(node => {node.scrollTop = node.scrollHeight;});
    assert.equal(await location(), top);
    const portrait = page.viewportSize();
    for (const tab of ['community','meals']) await page.evaluate(checkChatKeyboard,{tab,mode:'visual'});
    for (const size of [{width,height:335},{width:portrait.height,height:300}]) {
      await page.setViewportSize(size);
      for (const tab of ['community','meals']) await page.evaluate(checkChatKeyboard,{tab,mode:'layout'});
    }
    await page.setViewportSize(portrait);
    await click('[data-nav="community"]');
    await page.getByText('唠唠', {exact:true}).first().waitFor({state:'visible'});
    await testQuickChat(page);
    await page.getByText('闲置', {exact:true}).first().click();
    await testMovingSale(page);
    assert.equal(await location(), top);
    await click('[data-nav="meals"]');
    await page.locator('#reminderHall').waitFor({state:'visible'});
    assert.equal(await page.locator('#fb-language').isVisible(),true);
    assert.equal(await page.locator('#remindersTab').getAttribute('aria-current'),'page');
    const tabs=await page.locator('.my-meals-tabs button').allTextContents();
    assert.deepEqual(tabs,['提醒大厅','订单','个人设置']);
    await click('#settingsTab');
    assert.equal(await page.locator('#profileSettings').isVisible(),true);
    assert.equal(await page.locator('#cartBar').isVisible(),false);
    assert.match(page.url(),/#settings$/);
    await click('#fb-language');
    assert.equal(await text('#settingsTab'),'Profile');
    assert.match(await page.locator('#minerButton').getAttribute('aria-label'),/^DaDa/);
    await click('#fb-language');
    await page.goBack();
    await page.locator('#reminderHall:visible').waitFor();
    await testReminderHall(page);
    assert.equal(await page.locator('#cartBar').isVisible(),false);
    assert.equal(await location(),top);
    await click('#ordersTab');
    await page.locator('#order').waitFor({state:'visible'});
    assert.equal(await page.locator('#order').evaluate(n=>n.firstElementChild.id),'walletCard');
    assert.equal(await text('#walletBalance'),'$0.00');
    await click('#walletHistory summary');
    assert.equal(await text('#walletEntries'),'暂无余额变动');
    await click('#walletHistory summary');
    assert.equal(await location(), top);

    await click('#heroInvite');
    assert.equal(await text('#dialogTitle'), '邀请饭搭子');
    const tiles = page.locator('.invite-grid .invite-tile');
    assert.equal(await tiles.count(), 20);
    const invite = await page.locator('.invite-url').inputValue();
    assert.match(new URL(invite).searchParams.get('day'), /^\d{4}-\d{2}-\d{2}$/);
    await click('.invite-link button');
    assert.equal(await page.evaluate(() => window.testCopy), invite);
    await page.locator('.invite-grid').getByRole('button',{name:'二维码',exact:true}).click();
    assert.match(await page.getByRole('link',{name:'保存二维码'}).getAttribute('href'), /^data:image\/png;base64,/);
    await click('.invite-back');
    await page.locator('.invite-grid').getByRole('button',{name:'更多分享',exact:true}).click();
    assert.equal(await page.evaluate(() => window.testShare.url), invite);
    await click('#dialog .close');
    await count(22);

    await click('[data-nav="home"]');
    const finalPeople = width === 320 ? 20 : 23;
    if (finalPeople === 20) {
      await click('#modeText');
      for (const n of [21,20,19]) await step(-1,n);
      await click('#dialog .close');
    }
    await click('#homeCta');
    await click('[data-action="confirm"]');
    await count(finalPeople);
    assert.match(await text('#order'), /已预付/);
    await click('[data-action="demo"]');
    await click('[data-action="cutoff"]');
    await click('[data-action="confirmcutoff"]');
    const wallet = finalPeople === 20 ? '$2.50' : '$2.83';
    const waitBalance = () => page.waitForFunction(expected =>
      document.querySelector('#order [data-wallet-balance]')?.textContent === expected, wallet);
    await waitBalance();
    assert.ok((await text('#order')).includes(finalPeople === 20 ? '$7.50' : '$7.17'));
    await page.reload();
    await waitBalance();
    assert.equal(await page.locator('#homeCta:visible').count(),0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors,[]);
    console.log(width + 'px: three inline flags, persistent DaDa, both community tabs, 20 share entries, QR, clipboard, native share, confirmed seats, cutoff, wallet and reload');
  } finally { await context.close(); }
}

async function main() {
  const server = createServer(serve);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined});
    const base = 'http://127.0.0.1:' + server.address().port;
    for (const width of [320, 390]) await testViewport(browser, base, width);
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => {console.error(error); process.exitCode = 1;});
