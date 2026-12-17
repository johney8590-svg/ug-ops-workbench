/** 畫面流程測試（手機尺寸）：node dev/test-e2e.js。會自己啟動示範伺服器。 */
process.env.PORT = process.env.PORT || '8799';
const { server, env } = require('./server');
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const OUT = process.env.SHOTS || path.join(__dirname, 'shots');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const ok = (c, name, extra) => { if (c) pass++; else { fail++; console.log('  ✗ ' + name, extra || ''); } };
const URL_ = 'http://localhost:' + process.env.PORT + '/';

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async () => { const ctx = await browser.newContext({ ...devices['iPhone 13'] }); const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); await page.goto(URL_); return page; };
  const login = async (page, a) => { await page.fill('#lg-a', a); await page.fill('#lg-p', 'ugdemo1234'); await page.click('[data-act=login]'); await page.waitForSelector('nav.tabs'); };
  const shot = (page, n) => page.screenshot({ path: path.join(OUT, n + '.png') });
  const toast = (page, re) => page.waitForFunction(src => new RegExp(src).test(document.getElementById('toast').textContent) && document.getElementById('toast').classList.contains('show'), re.source, { timeout: 8000 }).then(() => true, () => false);

  // ---- 督導 ----
  let p = await open();
  await p.fill('#lg-a', 'jill'); await p.fill('#lg-p', 'nope'); await p.click('[data-act=login]');
  await p.waitForSelector('.login .note.bad'); ok(/不正確/.test(await p.textContent('.login .note.bad')), '登入錯誤有提示');
  await login(p, 'jill');
  await p.waitForSelector('button.card[data-store]');
  ok(await p.locator('button.card[data-store]').count() === 3, '我的門市 3 間');
  ok((await p.locator('button.card[data-store]').first().getAttribute('data-store')) === '台北公館店', '今日行程的門市排第一');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '首頁沒有水平捲動');
  await shot(p, '1-home');

  await p.click('button.card[data-store="台北信義店"]');
  await p.waitForSelector('#vform');
  ok(await p.locator('.sheet .item [data-act=t-nudge]').count() === 2, '門市頁有 2 筆待辦');
  ok(await p.evaluate(() => { const b = document.querySelector('.sheet-body'); return b.scrollWidth <= b.clientWidth; }), '門市頁沒有水平捲動');
  await shot(p, '2-store');
  ok(/Google 評論/.test(await p.textContent('.sheet-body')) && /★ 4\.1/.test(await p.textContent('.sheet-body')) && /▼ -0\.1/.test(await p.textContent('.sheet-body')), '門市頁有 Google 評論的星等與本週變化');
  ok(await p.locator('.item.rv').count() === 2 && await p.locator('.item.rv .chip.today').count() === 1, '門市頁列出近 30 天負評，本週新增的有標記');
  await p.locator('.item.rv').first().locator('input').fill('已回覆評論並提醒門市');
  await p.locator('.item.rv').first().locator('[data-act=rv-set][data-status="處理中"]').click(); ok(await toast(p, /已更新處理狀況/), '負評可以標記處理狀況');
  await p.waitForSelector('.item.rv .chip.warn'); ok(/已回覆評論並提醒門市/.test(await p.locator('.item.rv').first().textContent()), '負評的處理說明有留下');
  await p.locator('.sec', { hasText: 'Google 評論' }).scrollIntoViewIfNeeded(); await shot(p, '2b-reviews');
  ok(await p.evaluate(() => { const b = document.querySelector('.sheet-body'); return b.scrollWidth <= b.clientWidth; }), '加了評論區後門市頁仍沒有水平捲動');
  await p.locator('[data-act=t-nudge]').first().click(); ok(await toast(p, /已催辦/), '催辦');
  await p.waitForSelector('[data-act=t-nudge][disabled]');
  // 回報 → 提示重複 → 併單
  await p.click('[data-act=report]'); await p.fill('#rp-text', '鮮乳今天又少送'); await p.click('[data-act=report-send]');
  await p.waitForSelector('[data-act=report-merge]'); await shot(p, '3-dupe');
  await p.click('[data-act=report-merge]'); await p.waitForSelector('#rp-text', { state: 'detached' });
  // 回報新單（附照片）
  await p.click('[data-act=report]'); await p.fill('#rp-text', '冷氣漏水');
  await p.setInputFiles('#rp-photo', { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
  await p.click('[data-act=report-send]');
  await p.waitForSelector('[data-act=report-force]'); await p.click('[data-act=report-force]');   // 同店已有修繕單，確認不是同一件
  await p.waitForSelector('#rp-text', { state: 'detached' });
  await p.waitForFunction(() => document.querySelectorAll('.sheet .item [data-act=t-nudge]').length === 3);
  ok(await p.locator('.sheet [data-act=t-photo]').count() === 1, '新單帶照片');
  ok(/催辦 2 筆、回報 1 筆/.test(await p.textContent('#vform')), '訪店表單帶入這次的催辦與回報', await p.textContent('#vform .note'));
  // 現場紀錄
  await p.click('[data-name=mode][data-v="現場"]');
  await p.fill('[data-f=talk]', '確認冬季新品備料 <b>測試</b>'); await p.fill('[data-f=fb]', '希望增加人力');
  await p.click('[data-act=visit-save]'); ok(await toast(p, /已儲存/), '儲存現場紀錄');
  await p.waitForFunction(() => /確認冬季新品備料 <b>測試<\/b>/.test(document.querySelector('.sheet-body').textContent));
  ok(await p.locator('.sheet-body b:text-is("測試")').count() === 0, '輸入的 HTML 不會被當成標籤');
  // 遠端抽查：上傳截圖自動帶時間
  await p.click('[data-name=mode][data-v="遠端"]');
  await p.click('[data-name=slot][data-v="營業中"]');
  await p.setInputFiles('#shot', { name: 's.png', mimeType: 'image/png', buffer: Buffer.from('x') });
  await p.waitForFunction(() => document.querySelector('[data-f=shotTime]').value !== '');
  await p.fill('[data-f=shotDate]', '2026-11-24'); await p.fill('[data-f=shotTime]', '15:20');
  ok(/會計入本週抽查/.test(await p.textContent('#shot-note')), '時間符合有提示');
  await p.fill('[data-f=shotTime]', '22:30'); ok(/不在/.test(await p.textContent('#shot-note')), '時間不符有提示');
  await p.fill('[data-f=shotTime]', '15:20');
  await p.click('[data-act=chk][data-k="均質秒數"][data-v=ng]'); await p.fill('[data-f=note]', '只有 5 秒');
  ok((await p.inputValue('[data-f=shotTime]')) === '15:20', '切換檢查項目不會清掉已填內容');
  await shot(p, '4-cam');
  await p.click('[data-act=visit-save]'); ok(await toast(p, /計入本週「營業中」/), '抽查計入');
  await p.waitForFunction(() => document.querySelectorAll('.sheet .dot.on').length >= 1);
  await p.click('[data-act=back]'); await p.waitForSelector('.sheet', { state: 'detached' });
  // 只催辦就離開 → 自動記錄
  await p.click('button.card[data-store="台北南京店"]'); await p.waitForSelector('#vform');
  await p.click('[data-act=t-nudge]'); await toast(p, /已催辦/);
  await p.click('[data-act=back]'); await p.waitForFunction(() => /自動記錄/.test(document.getElementById('toast').textContent));
  ok(env.gas.Store.rows('visits').some(v => v.kind === '處理待辦' && v.store === '台北南京店'), '只催辦也會留下紀錄');

  // 週誌
  await p.click('[data-tab=journal]'); await p.waitForSelector('[data-j=found]');
  const found = await p.inputValue('[data-j=found]');
  ok(/確認冬季新品備料/.test(found) && /均質秒數/.test(found), '週誌自動帶入', found);
  ok(/回報修繕（工務）：台北信義店 冷氣漏水/.test(await p.inputValue('[data-j=issue]')), '週誌帶入回報', await p.inputValue('[data-j=issue]'));
  await shot(p, '5-journal');
  await p.fill('[data-j=needs]', '信義店需要工務加速'); await p.click('[data-act=j-send]');
  await p.waitForSelector('.note.good'); ok(/已於/.test(await p.textContent('.note.good')), '週誌送出');

  // 行程
  await p.click('[data-tab=sched]'); await p.waitForSelector('.day');
  ok(/巡店・台北公館店/.test(await p.textContent('.day.today')), '今天的行程');
  await p.click('[data-act=ev-new]');
  ok(await p.isHidden('#ev-place') && await p.locator('#ev-stores-box > .pick input[name=ev-store]').count() === 3, '新增行程：巡店用勾門市的，自己的門市排前面');
  await p.check('input[name=ev-store][value="台北信義店"]'); await p.click('details.more summary'); await p.fill('#ev-q', '板橋');
  ok(await p.isVisible('input[name=ev-store][value="板橋府中店"]') && await p.isHidden('input[name=ev-store][value="三重正義店"]'), '新增行程：其他門市可展開並篩選');
  await p.check('input[name=ev-store][value="板橋府中店"]'); await shot(p, '6a-evform');
  ok((await p.inputValue('#ev-end')) === (await p.inputValue('#ev-start')), '新增行程：結束日預設等於開始日');
  await p.fill('#ev-start', '2026-11-26'); await p.dispatchEvent('#ev-start', 'change'); ok((await p.inputValue('#ev-end')) === '2026-11-26', '新增行程：改開始日，結束日跟著改');
  await p.click('[data-act=ev-add]');
  await p.waitForFunction(() => /台北信義店/.test(document.getElementById('view').textContent) && /板橋府中店/.test(document.getElementById('view').textContent)); ok(true, '新增行程：同一天兩間店各排一筆（含別人的店）');
  await p.click('button.ev:has-text("板橋府中店")'); await p.click('[data-act=ev-del]'); await p.click('[data-act=ev-del]'); await p.waitForFunction(() => !/板橋府中店/.test(document.getElementById('view').textContent));
  await shot(p, '6-sched');
  await p.click('button.ev:has-text("台北信義店")'); await p.click('[data-act=ev-del]'); await p.click('[data-act=ev-del]');
  await p.waitForFunction(() => !/台北信義店/.test(document.getElementById('view').textContent)); ok(true, '刪除行程');
  await p.click('[data-name=smode][data-v=month]'); await p.waitForSelector('.cal-c');
  ok(await p.locator('.cal-c').count() === 42 && await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '月行事曆：11 月六週、沒有水平捲動');
  await shot(p, '6b-month');
  await p.click('[data-act=mo][data-n="1"]'); await p.waitForFunction(() => /12 月/.test(document.getElementById('view').textContent) && /行憲紀念日/.test(document.getElementById('view').textContent));
  await p.click('.cal-c[data-day="2026-12-25"]'); await p.waitForSelector('[data-act=ev-new][data-day]');
  ok(/行憲紀念日/.test(await p.textContent('.sheet .hol.off')), '月行事曆：點日期看到假日名稱');
  await p.click('[data-act=ev-new][data-day]'); ok((await p.inputValue('#ev-start')) === '2026-12-25', '月行事曆：從日期新增會帶入那一天');
  await p.check('input[name=ev-store][value="台北南京店"]'); await p.click('[data-act=ev-add]');
  await p.waitForFunction(() => { const c = document.querySelector('.cal-c[data-day="2026-12-25"]'); return c && /巡店/.test(c.textContent); }); ok(true, '月行事曆：新增後出現在格子裡');
  await shot(p, '6c-month-dec');
  await p.click('[data-act=mo][data-n="0"]'); await p.click('[data-name=smode][data-v=week]'); await p.waitForSelector('.day');
  await p.click('[data-act=cal]'); await p.waitForSelector('#cal-url');
  const calUrl = await p.textContent('#cal-url');
  ok(/^webcal:\/\/localhost/.test(await p.getAttribute('a.btn.primary', 'href')), '訂閱連結');
  const ics = await (await fetch(calUrl)).text(); ok(/BEGIN:VCALENDAR/.test(ics) && /台北公館店/.test(ics), '訂閱網址回傳行事曆');
  await shot(p, '7-cal');
  await p.click('[data-act=back]');
  // 門市活動時程
  await p.waitForSelector('.pm-strip'); await p.click('.pm-strip [data-act=pm-new]'); await p.fill('#pm-title', '造型磁鐵會員回饋');
  const pmDay = await p.inputValue('#pm-start'); await p.fill('#pm-scope', '直營店'); await p.click('[data-act=pm-add]'); ok(await toast(p, /已新增門市活動/), '門市活動：可以新增');
  await p.waitForSelector('.pm-strip .ev.pm'); ok(/造型磁鐵會員回饋/.test(await p.textContent('.pm-strip')) && /直營店/.test(await p.textContent('.pm-strip')), '門市活動：我的行程最上面看得到');
  await p.click('[data-name=scope][data-v=all]'); await p.waitForSelector('.pg tr.pg-pm');
  ok(await p.evaluate(() => document.querySelector('.pg tbody tr').classList.contains('pg-pm')) && await p.locator('.pg tr.pg-pm td[class*=today] .pg-e.t-p').count() === 1, '門市活動：同仁行程表最上面一列，排在活動當天');
  await shot(p, '7b-promo');
  await p.click('.pg tr.pg-pm .pg-e.t-p'); await p.fill('#pm-title', '造型磁鐵（延長）'); await p.click('[data-act=pm-save]'); await p.waitForFunction(() => /造型磁鐵（延長）/.test(document.getElementById('view').textContent)); ok(true, '門市活動：可以修改');
  await p.click('.pg tr.pg-pm .pg-e.t-p'); await p.click('[data-act=pm-del]'); await p.click('[data-act=pm-del]'); await p.waitForFunction(() => !document.querySelector('.pg tr.pg-pm .pg-e.t-p')); ok(true, '門市活動：可以刪除');
  await p.click('[data-name=scope][data-v=mine]'); await p.waitForSelector('.day');
  // 重新整理仍保持登入；登出後失效
  await p.reload(); await p.waitForSelector('nav.tabs'); ok(true, '重新整理仍登入');
  await p.click('[data-act=account]'); await p.click('[data-act=logout]'); await p.waitForSelector('#lg-a');
  ok(await p.evaluate(() => localStorage.getItem('ug-ops-token')) === null, '登出清除憑證');
  await p.context().close();

  // ---- 部門窗口 ----
  p = await open(); await login(p, 'gongwu');
  ok(await p.locator('nav.tabs button').count() === 3, '部門有待辦、行程、公告');
  await p.waitForSelector('[data-act=t-done]');
  ok((await p.textContent('#view')).includes('冷氣漏水') && !(await p.textContent('#view')).includes('鮮乳'), '只看到工務的單');
  await shot(p, '8-dept');
  const row = p.locator('.item', { hasText: '冷氣漏水' });
  await row.locator('[data-act=t-photo]').click(); await p.waitForSelector('img.photo'); await p.click('[data-act=back]');
  await row.locator('[data-act=t-done]').click(); await p.fill('#tx', '已派工修復'); await p.click('[data-act=t-done-send]');
  await p.waitForFunction(() => !document.getElementById('view').textContent.includes('冷氣漏水')); ok(true, '部門結案');
  await p.context().close();

  // ---- 營運經理 ----
  p = await open(); await login(p, 'robert');
  await p.click('[data-tab=brief]'); await p.click('[data-name=bmode][data-v=board]'); await p.waitForSelector('[data-act=b-sup]');
  ok(/各部門手上的事/.test(await p.textContent('#view')) && await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '工作看板：顯示且沒有水平捲動'); await shot(p, '9b-board');
  await p.click('[data-act=b-sup][data-who=jill]'); await p.waitForSelector('#as-sel'); ok((await p.inputValue('#as-sel')) === 'jill', '工作看板：點督導跳到他的門市');
  await p.click('[data-tab=brief]'); await p.click('[data-name=bmode][data-v=brief]'); await p.waitForSelector('.kpis');
  await p.click('[data-tab=posts]'); await p.waitForSelector('[data-act=p-new]'); await p.click('[data-act=p-new]');
  await p.fill('#pn-title', '冬季新品 SOP v2'); await p.fill('#pn-body', '糖度調整'); await p.click('[data-act=p-add][data-publish="1"]');
  await p.waitForFunction(() => /冬季新品 SOP v2/.test(document.getElementById('view').textContent) && /已確認 0 \/ 10/.test(document.getElementById('view').textContent));
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '公告頁沒有水平捲動（六個分頁）'); await shot(p, '12-posts');
  await p.click('[data-tab=brief]');
  await p.waitForSelector('.kpis'); ok(/需關注門市/.test(await p.textContent('#view')) && /台北公館店/.test(await p.textContent('#view')), '晨報');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '晨報沒有水平捲動');
  await shot(p, '9-brief');
  await p.click('[data-tab=journal]'); await p.waitForSelector('[data-act=j-open]');
  ok(/待閱/.test(await p.textContent('[data-who=jill]')), '週誌待閱');
  await p.click('[data-who=jill]'); await p.waitForSelector('#j-reply'); await shot(p, '10-review');
  await p.fill('#j-reply', '收到，週三一起看'); await p.click('[data-act=j-ack]');
  await p.waitForFunction(() => /已讀/.test(document.querySelector('[data-who=jill]').textContent)); ok(true, '營運經理回覆週誌');
  await p.click('[data-tab=home]'); await p.waitForSelector('#as-sel'); await p.selectOption('#as-sel', 'joyce');
  await p.waitForSelector('button.card[data-store="板橋府中店"]'); ok(true, '營運經理切換檢視督導');
  await p.click('[data-tab=sched]'); await p.waitForSelector('.day'); await p.click('[data-act=ev-new]');
  await p.selectOption('#ev-type', '訓練'); await p.fill('#ev-place', '加盟主訓練'); await p.fill('#ev-start', '2026-12-10'); await p.fill('#ev-end', '2026-12-13');
  await p.check('input[name=ev-who][value=jill]'); await p.check('input[name=ev-who][value=joyce]'); await p.uncheck('input[name=ev-who][value=robert]');
  await shot(p, '11-batch');
  await p.click('[data-act=ev-add]'); ok(await toast(p, /已新增 2 筆/), '批次排程');
  await p.context().close();

  ok(errors.length === 0, '瀏覽器沒有錯誤（含 CSP）', errors.join(' | '));
  // 自訂待辦
  { const m = await open(); await m.goto(URL_); await login(m, 'jill'); await m.click('[data-tab=todos]'); await m.waitForSelector('[data-act=mt-new]');
    await m.click('[data-act=mt-new]'); await m.fill('#mt-text', '跟加盟主確認 12 月排班'); await m.fill('#mt-due', '2026-11-30'); await m.click('[data-act=mt-add]');
    await m.waitForSelector('.item.mt'); ok(/跟加盟主確認 12 月排班/.test(await m.textContent('#view')) && /我的待辦（1）/.test(await m.textContent('#view')), '自訂待辦：新增後出現在清單');
    await shot(m, '13-mytodo');
    await m.click('.item.mt .tick'); await m.waitForFunction(() => /我的待辦（0）/.test(document.getElementById('view').textContent) && /最近完成（1）/.test(document.getElementById('view').textContent)); ok(true, '自訂待辦：打勾後移到最近完成');
    ok(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '自訂待辦：沒有水平捲動'); }
  { // ---- 營運後勤 ----
    const q = await open(); await login(q, 'houqin');
    ok(await q.locator('nav.tabs button').count() === 5 && /門市/.test(await q.textContent('nav.tabs')) && /週誌繳交/.test(await q.textContent('nav.tabs')), '營運後勤：有待辦、門市、行程、週誌繳交、公告');
    await q.click('nav.tabs [data-tab=stores]'); await q.waitForSelector('#st-q'); await q.fill('#st-q', '信義');
    ok(await q.isVisible('[data-act=store][data-store="台北信義店"]') && await q.isHidden('[data-act=store][data-store="板橋府中店"]'), '營運後勤：門市清單可以篩選');
    await q.click('[data-act=store][data-store="台北信義店"]'); await q.waitForFunction(() => /昨日營收/.test((document.querySelector('.sheet-body') || {}).textContent || ''));
    ok(!(await q.locator('.sheet-body [data-act=report]').count()) && !(await q.locator('.sheet-body #vform').count()) && /Google 評論/.test(await q.textContent('.sheet-body')), '營運後勤：門市頁只能看，沒有回報與訪店紀錄表單');
    await q.click('[data-act=back]');
    await q.click('nav.tabs [data-tab=sched]'); await q.waitForSelector('[data-name=scope][data-v=all]'); ok(/督導行程/.test(await q.textContent('[data-name=scope][data-v=all]')), '營運後勤：行程可切到督導行程');
    await q.click('[data-name=scope][data-v=all]'); await q.waitForSelector('.pg tr.pg-pm');
    ok(/Jill/.test(await q.textContent('.pg')) && /Lydia/.test(await q.textContent('.pg')) && /台北公館店/.test(await q.textContent('.pg')) && !(await q.locator('.pg tbody tr:not(.pg-pm) button.pg-e').count()), '營運後勤：看得到所有督導的行程，但不能改');
    await shot(q, '14-ops-sched');
    await q.click('nav.tabs [data-tab=jstats]'); await q.waitForSelector('table.pg.js');
    ok(/已送出/.test(await q.textContent('#view')) && await q.locator('table.pg.js tbody tr').count() >= 5 && await q.locator('[data-act=js-copy]').count() === 1, '營運後勤：週誌繳交統計有本週進度與各週表格');
    ok(await q.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '週誌繳交統計沒有水平捲動');
    await shot(q, '15-jstats'); }
  await browser.close(); server.close();
  console.log(`\n${pass} 通過，${fail} 失敗`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
