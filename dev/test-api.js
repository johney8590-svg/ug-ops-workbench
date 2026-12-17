/** 後端測試：直接執行 backend/*.gs（透過 gas-shim），驗證流程與權限。node dev/test-api.js */
const { load } = require('./gas-shim'), { seed, TODAY } = require('./seed');
let pass = 0, fail = 0;
const ok = (c, name, extra) => { if (c) pass++; else { fail++; console.log('  ✗ ' + name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const env = seed(load({ props: { PHOTO_FOLDER_ID: 'PHOTOS', NOTIFY_EMAIL: 'on' } }));
const call = (action, data, token) => JSON.parse(env.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
const login = a => call('login', { account: a, password: 'ugdemo1234' }).data.token;

// --- 登入 ---
let r = call('login', { account: 'jill', password: 'wrong' });
ok(!r.ok && r.code === 'auth_failed', '錯誤密碼被拒', r);
r = call('home', {}, 'bogus'); ok(!r.ok && r.code === 'auth', '假 token 被拒', r);
r = call('home', {}); ok(!r.ok && r.code === 'auth', '沒有 token 被拒', r);
const jill = login('jill'), joyce = login('joyce'), robert = login('robert'), gongwu = login('gongwu'), caigou = login('caigou');
ok(jill && jill.length === 64, '登入取得 token');
ok(!JSON.stringify(env.books.DATA._sheets.sessions._rows).includes(jill), 'sessions 分頁不存明碼 token');
ok(!JSON.stringify(env.books.DATA._sheets.people._rows).includes('ugdemo1234'), 'people 分頁不存明碼密碼');
for (let i = 0; i < 5; i++) call('login', { account: 'ivory', password: 'x' });
r = call('login', { account: 'ivory', password: 'ugdemo1234' }); ok(!r.ok && r.code === 'throttled', '連續失敗 5 次後鎖定', r);

// --- 我的門市 ---
r = call('home', {}, jill);
ok(r.ok && r.data.cards.length === 3, '督導只看到自己的 3 間門市', r);
const card = n => r.data.cards.find(c => c.store === n);
ok(r.data.asOf === '2026-11-23', '營收資料截至昨天', r.data.asOf);
ok(card('台北公館店').m.down2 === true && card('台北公館店').m.need, '連兩週下滑被標為需關注', card('台北公館店'));
ok(card('台北公館店').today === true, '今日行程的門市有標記');
ok(card('台北信義店').late === 1 && card('台北信義店').open === 2, '逾期與待辦數正確', card('台北信義店'));
ok(card('台北南京店').cam.join() === '開班', '本週已完成的抽查時段', card('台北南京店').cam);
ok(card('台北信義店').m.yTarget > 0 && card('台北信義店').m.monthTarget > 0, '有暫行目標');
r = call('home', {}, joyce);
ok(r.data.cards.find(c => c.store === '板橋府中店').m.rel <= -10, '落後區域平均 10% 以上', r.data.cards.find(c => c.store === '板橋府中店').m);
ok(r.data.cards.find(c => c.store === '板橋府中店').days === 20, '未關心天數');
r = call('home', { as: 'jill' }, robert); ok(r.ok && r.data.cards.length === 3, '營運經理可預覽督導畫面');
r = call('home', { as: 'jill' }, gongwu); ok(!r.ok && r.code === 'forbidden', '部門窗口不能看我的門市', r);

// --- 門市頁與權限 ---
r = call('store', { store: '台北信義店' }, jill);
ok(r.ok && r.data.todos.length === 2 && r.data.qsc.score === 86 && r.data.qsc.fails.length === 2, '門市頁：待辦與 QSC', r);
ok(r.data.todos[0].late === true, '逾期排最前');
r = call('store', { store: '板橋府中店' }, jill); ok(r.ok && r.data.store === '板橋府中店', '督導可以開別人的門市頁（去別人的店巡訪）', r);
r = call('store', { store: '不存在的店' }, jill); ok(!r.ok && r.code === 'forbidden', '不存在的門市被拒', r);

// --- 訪店紀錄 ---
r = call('visit.add', { store: '台北信義店', mode: '現場' }, jill); ok(!r.ok, '空白紀錄被拒', r);
r = call('visit.add', { store: '台北信義店', mode: '現場', talk: '檢查製冰機，與店長確認備料', fb: '尖峰人手不足', nudges: ['RP-demo01', 'nope'] }, jill);
ok(r.ok && r.data.pass === false, '現場紀錄存檔', r);
r = call('visit.add', { store: '不存在的店', mode: '現場', talk: 'x' }, jill); ok(!r.ok && r.code === 'forbidden', '不存在的門市不能寫紀錄', r);
r = call('visit.add', { store: '台北南京店', mode: '遠端', kind: '監視器抽查', slot: '營業中', shotTime: '15:10', shotDate: TODAY, checks: { '每小時消毒作業': 'ok', '均質秒數': 'ng', '亂填': 'ok' }, note: '均質只有 5 秒' }, jill);
ok(r.ok && r.data.pass === true && r.data.cam.join() === '開班,營業中', '營業中抽查通過並累計', r);
r = call('visit.add', { store: '台北南京店', mode: '遠端', kind: '監視器抽查', slot: '閉店', shotTime: '15:10', shotDate: TODAY }, jill);
ok(r.ok && r.data.pass === false && /時段/.test(r.data.reason), '時間不在時段內不計入', r);
r = call('visit.add', { store: '台北南京店', mode: '遠端', kind: '監視器抽查', slot: '閉店', shotTime: '21:30', shotDate: '2026-11-20' }, jill);
ok(r.ok && r.data.pass === false && /本週/.test(r.data.reason), '上週的截圖不計入', r);
r = call('visit.add', { store: '台北南京店', mode: '遠端', kind: '監視器抽查', slot: '閉店', shotTime: '21:30', shotDate: '2026-11-23' }, jill);
ok(r.ok && r.data.pass === true && r.data.cam.length === 3, '三個時段都完成', r);

// --- 回報、去重、催辦 ---
r = call('todo.add', { store: '台北信義店', text: '鮮乳又少送一箱' }, jill);
ok(r.ok && r.data.dupes && r.data.dupes[0].id === 'MA-demo02' && r.data.source === '物料異常', '到貨問題自動歸類並提示已有單', r);
r = call('todo.append', { id: 'MA-demo02', text: '今天又少一箱' }, jill); ok(r.ok && r.data.todo.notes.length === 1, '補充到原單', r);
r = call('todo.add', { store: '台北信義店', text: '鮮乳又少送一箱', force: true }, jill); ok(r.ok && /^MA-/.test(r.data.todo.id), '確認後仍可另開新單', r);
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
r = call('todo.add', { store: '台北公館店', text: '冷藏冰箱門關不緊', photo: { type: 'image/png', data: png } }, jill);
ok(r.ok && /^RP-/.test(r.data.todo.id) && r.data.todo.dept === '工務' && r.data.todo.hasPhoto, '拍照回報開修繕單', r);
const newId = r.data.todo.id;
ok(env.mails.some(m => m.subject.includes('冷藏冰箱')), '通知處理單位');
r = call('photo.get', { id: newId }, jill); ok(r.ok && r.data.data === png, '照片可讀回', r);
r = call('photo.get', { id: newId }, joyce); ok(r.ok, '別的督導可以看門市待辦的照片', r);
r = call('photo.get', { id: newId }, caigou); ok(!r.ok && r.code === 'forbidden', '不相關的部門不能看照片', r);
r = call('photo.get', { id: newId }, caigou); ok(!r.ok && r.code === 'forbidden', '別的部門不能看照片', r);
r = call('todo.add', { store: '台北公館店', text: 'x', photo: { type: 'text/html', data: 'PGI+' }, force: true }, jill); ok(!r.ok, '非圖片檔被拒', r);
r = call('todo.nudge', { id: 'RP-demo01' }, jill); ok(r.ok && r.data.todo.nudgedToday, '催辦', r);
r = call('todo.list', {}, jill); ok(r.ok && !r.data.todos.some(t => t.id === 'RP-demo04'), '待辦清單仍只列自己門市的');
r = call('todo.status', { id: 'RP-demo01', status: '已完成' }, jill); ok(!r.ok && r.code === 'forbidden', '督導不能自己結案', r);
r = call('todo.status', { id: 'RP-demo01', status: '已完成' }, caigou); ok(!r.ok && r.code === 'forbidden', '別的部門不能結案', r);
r = call('todo.list', {}, gongwu); ok(r.ok && r.data.todos.every(t => t.dept === '工務') && r.data.todos.length === 3, '部門只看到自己的待辦', r.data && r.data.todos.length);
r = call('todo.status', { id: 'RP-demo01', status: '已完成', note: '已更換零件' }, gongwu); ok(r.ok && r.data.todo.status === '已完成', '處理單位結案', r);
r = call('todo.list', {}, jill); ok(r.ok && r.data.todos.every(t => /^台北/.test(t.store)), '督導只看到自己門市的待辦');

r = call('todo.append', { id: 'MA-demo02', text: '=HYPERLINK("http://x","點我")' }, jill);
ok(r.ok && r.data.todo.notes.slice(-1)[0].text.startsWith('=HYPERLINK'), '公式樣式的文字原樣保存為文字', r);
r = call('visit.add', { store: '台北信義店', mode: '遠端', kind: '電話', talk: '=1+1' }, jill);
ok(r.ok && env.gas.Store.rows('visits').some(v => v.talk === '=1+1'), '開頭為 = 的內容不會變成公式');
// --- 週誌 ---
r = call('journal.get', {}, jill);
ok(r.ok && r.data.week === '2026-11-23' && r.data.visits.length === 8, '週誌帶入本週紀錄', r.data && r.data.visits.length);
ok(/均質秒數/.test(r.data.draft.found) && /尖峰人手不足/.test(r.data.draft.found), '草稿含異常與店家反饋', r.data.draft.found);
ok(/已催工務/.test(r.data.draft.issue), '草稿含催辦', r.data.draft.issue);
ok(/台北南京店/.test(r.data.draft.plan) || /台北信義店/.test(r.data.draft.plan), '草稿含下週巡店', r.data.draft.plan);
r = call('journal.save', { send: true, found: '' }, jill); ok(!r.ok, '必填未填不能送出', r);
r = call('journal.save', { found: 'A', issue: 'B', plan: 'C', needs: '需要工務支援' }, jill); ok(r.ok && r.data.saved.state === '草稿', '存草稿', r);
r = call('journal.board', {}, robert); ok(r.ok && r.data.rows.find(x => x.account === 'jill').needs === '', '草稿內容營運經理看不到');
r = call('journal.save', { send: true, found: 'A', issue: 'B', plan: 'C', needs: '需要工務支援' }, jill); ok(r.ok && r.data.saved.state === '已送出', '送出', r);
r = call('journal.board', {}, jill); ok(!r.ok && r.code === 'forbidden', '督導不能看審閱總表', r);
r = call('journal.board', {}, robert); ok(r.ok && r.data.rows.length === 6 && r.data.rows.find(x => x.account === 'jill').state === '已送出', '營運經理審閱總表', r);
r = call('journal.get', { who: 'jill' }, robert); ok(r.ok && r.data.saved.needs === '需要工務支援', '營運經理讀週誌');
r = call('journal.ack', { who: 'jill', reply: '收到，週三討論' }, robert); ok(r.ok, '營運經理回覆', r);
r = call('journal.get', {}, jill); ok(r.data.saved.reply === '收到，週三討論' && r.data.saved.readAt, '督導看到回覆');
r = call('journal.get', { who: 'jill' }, joyce); ok(r.ok && r.data.who.account === 'joyce', '督導帶別人的帳號只會拿到自己的', r.data && r.data.who);

// --- 行程 ---
r = call('events.add', { type: '巡店', place: '台北信義店', start: '2026-11-27' }, jill); ok(r.ok && r.data.added === 1, '新增行程', r);
r = call('events.add', { type: '巡店', place: 'x', start: '2026-11-27', whos: ['joyce'] }, jill);
r = call('events.list', { from: '2026-11-27', to: '2026-11-27' }, robert);
ok(r.data.events.filter(e => e.who === 'joyce').length === 0 && r.data.events.filter(e => e.who === 'jill').length === 2, '非營運經理指定別人時只會排到自己', r.data.events);
r = call('events.add', { type: '訓練', place: '加盟主訓練', start: '2026-12-10', end: '2026-12-13', whos: ['jill', 'joyce', 'lydia'] }, robert); ok(r.ok && r.data.added === 3, '營運經理批次排程（連續多天一筆）', r);
r = call('events.add', { type: '會議', place: '週會', start: '2026-12-01', end: '2026-12-31', weekdays: [1], whos: ['jill', 'joyce'] }, robert); ok(r.ok && r.data.added === 8, '每週一重複', r);
r = call('events.add', { type: '跳舞', place: 'x', start: '2026-12-01' }, jill); ok(!r.ok, '不合法的類型被拒', r);
r = call('events.list', { from: TODAY, to: '2026-12-31' }, jill);
ok(r.ok && r.data.events.every(e => ['jill', 'joyce', 'lydia', 'diana', 'ivory', 'benson'].includes(e.who)), '督導看得到督導群的行程，看不到其他部門');
const mine = r.data.events.find(e => e.who === 'jill' && e.start === '2026-11-27');
const other = r.data.events.find(e => e.who === 'joyce');
r = call('events.delete', { id: other.id }, jill); ok(!r.ok && r.code === 'forbidden', '不能刪別人的行程', r);
r = call('events.update', { id: mine.id, type: '外出', place: '總部開會', start: '2026-11-28' }, jill); ok(r.ok, '修改自己的行程', r);
r = call('events.delete', { id: mine.id }, jill); ok(r.ok, '刪除自己的行程', r);

r = call('events.list', { from: '2027-02-01', to: '2027-02-28' }, jill);
ok(r.ok && r.data.days.filter(x => x.kind !== '節日').length === 8 && r.data.days.some(x => x.date === '2027-02-06' && x.name === '春節初一') && !r.data.days.some(x => x.kind === '補班'), '月行事曆：2027 春節假期（2/4–2/10、2/28）且沒有補班日', r.data && r.data.days);
ok(env.gas.seedCalendar() === 0, '月行事曆：重複填寫不會產生重複的日子');
// --- 行事曆訂閱 ---
r = call('cal.url', {}, jill); const url = r.data.url; ok(r.ok && /\?cal=[0-9a-f]{64}$/.test(url), '取得訂閱網址');
ok(call('cal.url', {}, jill).data.url === url, '訂閱網址固定不變');
let ics = env.gas.doGet({ parameter: { cal: url.split('cal=')[1] } });
ok(ics.mime === 'text/calendar' && /BEGIN:VCALENDAR/.test(ics.content) && /加盟主訓練/.test(ics.content) && /DTSTART;VALUE=DATE:20261210\r\nDTEND;VALUE=DATE:20261214/.test(ics.content), 'ICS 內容正確（多日行程）', ics.content.slice(0, 300));
ok(!/特休/.test(ics.content), 'ICS 只有本人行程');
ok(env.gas.doGet({ parameter: { cal: 'a'.repeat(64) } }).mime === 'text/plain', '錯誤訂閱碼不回傳行程');
r = call('cal.reset', {}, jill); ok(r.ok && r.data.url !== url, '重設訂閱網址');
ok(env.gas.doGet({ parameter: { cal: url.split('cal=')[1] } }).mime === 'text/plain', '舊訂閱網址失效');

// --- 營運經理晨報 ---
r = call('brief', {}, jill); ok(!r.ok && r.code === 'forbidden', '督導不能看晨報', r);
r = call('brief', {}, robert);
ok(r.ok && r.data.kpi.stores === 18 && r.data.kpi.y > 0 && r.data.kpi.leave === 1, '晨報 KPI', r.data && r.data.kpi);
ok(r.data.need.some(x => x.store === '台北公館店') && r.data.need.some(x => x.store === '板橋府中店'), '晨報需關注門市', r.data.need.map(x => x.store));
ok(r.data.gap.some(x => x.store === '板橋府中店' && x.days === 20), '晨報未關心門市');
ok(r.data.kpi.jSent === 1 && r.data.kpi.jUnread === 0, '晨報週誌統計', r.data.kpi);

// --- 門市主檔連動（門店資料表_UG）---
{
  const e3 = seed(load({ props: { MASTER_SHEET_ID: 'MASTER' } }));
  const m = e3.books.MASTER.insertSheet('門店');
  m.appendRow(['門店資料表', '', '', '']);
  m.appendRow(['區域', '門 市', '直營/加盟', '督導']);
  m.appendRow(['北一', '台北信義', '直營', '劉靜蓮 Jill']);       // 沒有「店」字，要對得上儀表板的「台北信義店」
  m.appendRow(['北一', '台北信義', '加盟', '']);
  m.appendRow(['北一', '台北南京店', '加盟', '呂韋興 Robert']);
  m.appendRow(['北二', '板橋府中店', '加盟', '林凱琳 Liisa']);     // people 沒有這位
  const c3 = (action, data, token) => JSON.parse(e3.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
  const tj = c3('login', { account: 'jill', password: 'ugdemo1234' }).data.token, tr = c3('login', { account: 'robert', password: 'ugdemo1234' }).data.token;
  r = c3('home', {}, tj);
  ok(r.ok && r.data.cards.length === 1 && r.data.cards[0].store === '台北信義' && r.data.cards[0].m && r.data.cards[0].m.y > 0, '主檔連動：督導門市來自主檔，名稱少一個店字也對得到營收', r);
  r = c3('store', { store: '台北南京店' }, tj); ok(r.ok, '主檔連動：別人的門市也能開', r);
  r = c3('brief', {}, tr);
  ok(r.ok && r.data.kpi.stores === 3 && r.data.unassigned.length === 1 && r.data.unassigned[0].supName === '林凱琳 Liisa', '主檔連動：對不到帳號的督導會列出來', r.data && r.data.unassigned);
  ok(r.data.supervisors.some(p => p.account === 'robert'), '主檔連動：營運經理自己有門市時可切換檢視');
  r = c3('home', { as: 'robert' }, tr); ok(r.ok && r.data.cards.length === 1 && r.data.cards[0].store === '台北南京店', '主檔連動：營運經理看自己負責的門市', r);
}

// --- 既有系統的未結案案件（只讀）---
{
  const e4 = seed(load({ props: { REPAIR_SHEET_ID: 'REPAIR', ANOMALY_SHEET_ID: 'ANOMALY', PROMO_SHEET_ID: 'PROMO' } }), { sample: false });
  const rp = e4.books.REPAIR.insertSheet('repairs');
  rp.appendRow(['id', 'createdAt', 'store', 'supervisor', 'occurDate', 'equipment', 'description', 'status', 'handleUnit']);
  rp.appendRow(['R20261110-0001', '2026-11-10T02:00:00.000Z', '台北信義店', '劉靜蓮 Jill', '2026-11-10', '製冰機', '不製冰', '處理中', '採購']);
  rp.appendRow(['R20261120-0002', '2026-11-20T02:00:00.000Z', '台北信義', 'x', '2026-11-20', '招牌', '燈不亮', '已結案', '工務']);
  rp.appendRow(['R20261122-0003', '2026-11-22T18:30:00.000Z', '板橋府中店', 'x', '2026-11-22', '冷氣', '漏水', '待處理', '工務']);
  const an = e4.books.ANOMALY.insertSheet('cases');
  an.appendRow(['caseNo', 'date', 'store', 'name', 'mat', 'mfg', 'exp', 'qty', 'cls', 'desc', 'mediaUrls', 'handle', 'method', 'result', 'status', 'createdAt']);
  an.appendRow(['A001', '2026/11/23', '台北信義', '小明', '鮮乳', '', '', '2', '少送', '少兩箱', '', '', '', '', 'pend', '2026-11-23T01:00:00.000Z']);
  an.appendRow(['A000', '2026/10/20', '台北信義店', '小明', '珍珠', '', '', '1', '品質', '偏硬', '', '', '', '', 'doing', '2026-10-20T01:00:00.000Z']);
  an.appendRow(['A002', '2026/11/01', '台北南京店', '小華', '杯蓋', '', '', '1', '破損', '', '', '', '', '', 'done', '2026-11-01T01:00:00.000Z']);
  const pm = e4.books.PROMO.insertSheet('cases');
  pm.appendRow(['caseNo', 'applyDate', 'dept', 'region', 'store', 'supervisor', 'phone', 'items', 'pos', 'amount', 'status', 'quote', 'actual', 'adminNote', 'createdAt']);
  pm.appendRow(['PR001', '2026-11-15', '', '', '台北信義店', '', '', JSON.stringify([{ name: '冬季海報' }, { name: '立牌' }]), '', '', 1, '', '', '', '2026-11-15T03:00:00.000Z']);
  pm.appendRow(['PR002', '2026-11-16', '', '', '台北信義店', '', '', '[]', '', '', 2, '', '', '', '2026-11-16T03:00:00.000Z']);
  const c4 = (action, data, token) => JSON.parse(e4.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
  const tk = a => c4('login', { account: a, password: 'ugdemo1234' }).data.token;
  const tj = tk('jill'), tr = tk('robert'), tg = tk('gongwu'), tc = tk('caigou');
  r = c4('store', { store: '台北信義店' }, tj);
  const ids = r.ok ? r.data.todos.map(t => t.id).sort().join() : '';
  ok(ids === 'A000,PR001,R20261110-0001', '外部案件：門市頁看到未結案的單；當月物料異常不算待辦', r.data && r.data.todos);
  ok(r.data.anomaly.map(t => t.id).join() === 'A001' && !r.data.anomaly[0].late, '物料異常：當月新增的列在通報、不算逾期', r.data.anomaly);
  ok((r.data.todos.find(t => t.id === 'A000') || {}).late === true, '物料異常：跨月未處理列為逾期');
  ok((r.data.todos.find(t => t.id === 'PR001') || {}).late === true, '文宣：超過 7 天才算逾期（9 天）', r.data.todos.find(t => t.id === 'PR001'));
  const rep = r.data.todos.find(t => t.id === 'R20261110-0001') || {};
  ok(rep.ext && rep.sys === '修繕系統' && rep.dept === '採購' && rep.days === 14 && rep.late && /製冰機：不製冰/.test(rep.text), '外部案件：修繕單的單位、天數、逾期', rep);
  const pr1 = r.data.todos.find(t => t.id === 'PR001') || {};
  ok(pr1.text === '文宣申請：冬季海報、立牌' && pr1.status === '設計中', '外部案件：文宣品項與狀態', pr1);
  ok((r.data.anomaly.find(t => t.id === 'A001') || {}).status === '待處理', '外部案件：物料異常狀態中文');
  r = c4('home', {}, tj); ok(r.data.cards.find(x => x.store === '台北信義店').open === 3 && r.data.cards.find(x => x.store === '台北信義店').anomNew === 1, '外部案件：計入門市卡片的待辦數', r.data.cards.find(x => x.store === '台北信義店'));
  r = c4('todo.list', {}, tj); ok(r.data.todos.length === 3 && r.data.anomTotal === 1, '外部案件：督導只看到自己門市的', r.data.todos.map(t => t.id));
  r = c4('todo.list', {}, tg); ok(r.data.todos.map(t => t.id).join() === 'R20261122-0003', '外部案件：工務只看到指派給工務的', r.data.todos.map(t => t.id));
  r = c4('todo.list', {}, tc); ok(r.data.todos.map(t => t.id).sort().join() === 'A000,R20261110-0001' && r.data.anom[0].id === 'A001', '外部案件：採購看到指派給採購的', r.data.todos.map(t => t.id));
  r = c4('brief', {}, tr); ok(r.data.kpi.open === 4 && r.data.late.some(t => t.id === 'R20261110-0001') && r.data.anom.total === 1 && r.data.anom.stores[0].store === '台北信義店', '外部案件：進晨報；本月物料異常另列', r.data.anom);
  // 補充說明與請營運經理協助
  r = c4('ext.note', { id: 'R20261110-0001', text: '', help: true }, tj); ok(!r.ok, '補充說明：空白被拒');
  r = c4('ext.note', { id: 'R-not-exist', text: 'x' }, tj); ok(!r.ok, '補充說明：不存在的案件不能寫', r);
  r = c4('ext.note', { id: 'R20261110-0001', text: '廠商來兩次沒修好', help: true }, tj); ok(r.ok && r.data.todo.help === true && r.data.todo.notes[0].help, '補充說明：督導請營運經理協助', r);
  r = c4('ext.note', { id: 'A001', text: '採購已補寄' }, tc); ok(r.ok && !r.data.todo.help, '補充說明：處理單位也能補充（不帶協助請求）', r);
  r = c4('brief', {}, tr); ok(r.data.help.length === 1 && r.data.help[0].id === 'R20261110-0001', '補充說明：晨報列出待協助案件', r.data.help);
  const nid = r.data.help[0].notes[0].noteId;
  r = c4('ext.resolve', { noteId: nid, reply: 'x' }, tj); ok(!r.ok && r.code === 'forbidden', '補充說明：只有營運經理能回覆');
  r = c4('ext.resolve', { noteId: nid, reply: '已請採購主管處理' }, tr); ok(r.ok, '補充說明：營運經理回覆', r);
  r = c4('store', { store: '台北信義店' }, tj); const rr = r.data.todos.find(t => t.id === 'R20261110-0001');
  ok(rr.help === false && rr.notes[0].done && rr.notes[0].reply === '已請採購主管處理', '補充說明：督導看到營運經理回覆', rr);
  r = c4('brief', {}, tr); ok(r.data.help.length === 0, '補充說明：處理後從晨報消失');
  r = c4('todo.nudge', { id: 'R20261110-0001' }, tj); ok(!r.ok, '外部案件：不能在工作台催辦（不寫回原系統）', r);
  r = c4('todo.status', { id: 'R20261122-0003', status: '已完成' }, tg); ok(!r.ok, '外部案件：不能在工作台結案');
  r = c4('todo.add', { store: '台北信義店', text: '製冰機又壞了' }, tj); ok(r.ok && r.data.dupes && r.data.dupes[0].ext && r.data.dupes[0].id === 'R20261110-0001', '外部案件：回報時提醒修繕系統已有單', r);
  ok(e4.books.REPAIR._sheets.repairs._rows.length === 4 && e4.books.ANOMALY._sheets.cases._rows.length === 4 && e4.books.PROMO._sheets.cases._rows.length === 3, '外部案件：三套系統的資料沒有被改動');
}

// --- 版本公告 ---
{
  const e5 = seed(load({ props: { ANN_FOLDER_TRAINING: 'TRAIN' } }), { sample: false });
  const c5 = (action, data, token) => JSON.parse(e5.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
  const tk = a => c5('login', { account: a, password: 'ugdemo1234' }).data.token;
  const tj = tk('jill'), tr = tk('robert'), tm = tk('marketing');
  r = c5('post.add', { cat: '八卦', title: 'x' }, tm); ok(!r.ok, '公告：類別不對被拒');
  r = c5('post.add', { cat: '行銷', title: '冬季活動 DM', fileUrl: 'javascript:alert(1)' }, tm); ok(!r.ok, '公告：非 https 連結被拒', r);
  r = c5('post.add', { cat: '行銷', title: '冬季活動 DM', body: '12/1 起跑', fileUrl: 'https://drive.google.com/x', publish: true }, tm); ok(r.ok && r.data.published === false, '公告：非營運經理送出只會是待核定', r);
  r = c5('posts.list', {}, tj); ok(r.ok && r.data.posts.length === 0 && r.data.pending === undefined, '公告：未核定的同仁看不到', r);
  r = c5('posts.list', {}, tr); ok(r.data.pending.length === 1, '公告：營運經理看到待核定'); const pid = r.data.pending[0].id;
  r = c5('post.decide', { id: pid, approve: true }, tm); ok(!r.ok && r.code === 'forbidden', '公告：只有營運經理能核定');
  r = c5('post.decide', { id: pid, approve: true }, tr); ok(r.ok, '公告：營運經理核定', r);
  r = c5('posts.list', {}, tj); ok(r.data.posts.length === 1 && r.data.unread === 1 && !r.data.posts[0].acked, '公告：核定後同仁看到、未確認');
  r = c5('post.ack', { id: pid }, tj); c5('post.ack', { id: pid }, tj);
  r = c5('posts.list', {}, tj); ok(r.data.unread === 0 && r.data.posts[0].acked, '公告：確認後不再算未讀');
  r = c5('posts.list', {}, tr); ok(r.data.posts[0].ackN === 1 && r.data.posts[0].ackTotal === 10 && r.data.posts[0].waiting.length === 9, '公告：營運經理看到確認率', r.data.posts[0]);
  // 雲端資料夾：第一次掃描只記基準，之後有更新才產生待核定
  e5.folders.TRAIN = [{ id: 'F1', name: '開班 SOP.pdf', updated: Date.now() - 86400e3 }];
  ok(e5.gas.scanPostFolders_() === 0, '公告：第一次掃描不補發舊檔');
  e5.folders.TRAIN.push({ id: 'F2', name: '閉店 SOP v3.pdf', updated: Date.now() + 60e3 });
  ok(e5.gas.scanPostFolders_() === 1, '公告：資料夾有新檔自動產生待核定');
  e5.gas.Store.reset();
  r = c5('posts.list', {}, tr); ok(r.data.pending.length === 1 && r.data.pending[0].cat === '訓練' && /閉店 SOP v3/.test(r.data.pending[0].title) && r.data.pending[0].by === '雲端檔案更新', '公告：自動產生的待核定內容', r.data.pending);
  r = c5('post.decide', { id: r.data.pending[0].id, approve: false }, tr); ok(r.ok, '公告：營運經理退回');
  r = c5('posts.list', {}, tj); ok(r.data.posts.length === 1, '公告：退回的不會公告');
}
// --- 連回原系統的網址只給營運經理與處理單位 ---
{
  const e6 = seed(load({ props: { REPAIR_SHEET_ID: 'REPAIR', REPAIR_ADMIN_URL: 'https://example.com/repair/?m=KEY' } }), { sample: false });
  const rp = e6.books.REPAIR.insertSheet('repairs');
  rp.appendRow(['id', 'createdAt', 'store', 'supervisor', 'occurDate', 'equipment', 'description', 'status', 'handleUnit']);
  rp.appendRow(['R1', '2026-11-20T02:00:00.000Z', '台北信義店', 'x', '2026-11-20', '製冰機', '壞了', '處理中', '工務']);
  const c6 = (action, data, token) => JSON.parse(e6.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
  const tk = a => c6('login', { account: a, password: 'ugdemo1234' }).data.token;
  r = c6('todo.list', {}, tk('jill')); ok(r.data.todos[0].url === '', '管理網址：督導拿不到', r.data.todos[0]);
  r = c6('todo.list', {}, tk('gongwu')); ok(r.data.todos[0].url === 'https://example.com/repair/?m=KEY&case=R1', '管理網址：處理單位拿到並帶案件編號', r.data.todos[0].url);
  r = c6('todo.list', {}, tk('robert')); ok(/case=R1$/.test(r.data.todos[0].url), '管理網址：營運經理拿到');
}

// --- 回報寫回原系統（自動編號）---
{
  const e7 = seed(load({ props: { REPAIR_SHEET_ID: 'REPAIR', ANOMALY_SHEET_ID: 'ANOMALY', WRITEBACK: 'on', PHOTO_FOLDER_ID: 'PHOTOS' } }), { sample: false });
  const rp = e7.books.REPAIR.insertSheet('repairs');
  rp.appendRow(['id', 'createdAt', 'store', 'supervisor', 'occurDate', 'equipment', 'description', 'status', 'handleUnit', 'progressNote', 'repairConfirm', 'closeDate', 'supervisorConfirm', 'robertNote', 'statusHistory', 'updatedAt', 'zone', 'equipNo', 'contact', 'phone']);
  const an = e7.books.ANOMALY.insertSheet('cases');
  an.appendRow(['caseNo', 'date', 'store', 'name', 'mat', 'mfg', 'exp', 'qty', 'cls', 'desc', 'mediaUrls', 'handle', 'method', 'result', 'status', 'createdAt', 'supp', 'history']);
  an.appendRow(['台北信義店20261124001', '2026-11-24', '台北信義店', '小明', '鮮乳', '', '', '1', '少送', 'x', '[]', '', '', '', 'done', '2026-11-24T01:00:00.000Z', '', '']);
  const c7 = (action, data, token) => JSON.parse(e7.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
  const tk = a => c7('login', { account: a, password: 'ugdemo1234' }).data.token;
  const tj = tk('jill'), tg = tk('gongwu');
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  r = c7('todo.add', { store: '台北信義店', text: '=冷氣漏水', photo: { type: 'image/png', data: png } }, tj);
  const row = rp._rows[1] || [];
  ok(r.ok && /^R\d{8}-\d{4}$/.test(r.data.todo.id) && r.data.wroteTo === '修繕系統' && r.data.todo.ext, '寫回：修繕單開在修繕系統，案號自動產生', r);
  ok(row[0] === r.data.todo.id && row[2] === '台北信義店' && row[5] === '其他' && row[6] === '=冷氣漏水' && row[7] === '待處理' && row[8] === '工務' && /營運工作台回報/.test(row[14]) && row.length === 20, '寫回：欄位照修繕系統的格式', row);
  ok(e7.gas.Store.rows('todos').length === 0, '寫回：工作台不另外留一份');
  ok(r.data.todo.hasPhoto, '寫回：照片留在工作台，案件上看得到');
  const rid = r.data.todo.id;
  r = c7('photo.get', { id: rid }, tj); ok(r.ok && r.data.data === png, '寫回：督導可看照片', r);
  r = c7('photo.get', { id: rid }, tg); ok(r.ok, '寫回：處理單位可看照片');
  r = c7('photo.get', { id: rid }, tk('joyce')); ok(r.ok, '寫回：別的督導也能看照片');
  r = c7('store', { store: '台北信義店' }, tj); ok(r.data.todos.some(t => t.id === rid), '寫回：立刻出現在門市頁');
  r = c7('visit.add', { store: '台北信義店', mode: '現場', talk: 'x', todos: [rid] }, tj); ok(r.ok, '寫回：可記入訪店紀錄');
  r = c7('journal.get', {}, tj); ok(/回報修繕（工務）：台北信義店 其他：=冷氣漏水/.test(r.data.draft.issue), '寫回：進週誌草稿', r.data.draft.issue);
  r = c7('todo.add', { store: '台北信義店', text: '鮮乳少送兩箱' }, tj);
  ok(r.ok && r.data.todo.id === '台北信義店20261124002' && an._rows[2][14] === 'pend' && an._rows[2][9] === '鮮乳少送兩箱', '寫回：物料異常案號接續原系統當天序號', r.data && r.data.todo);
  r = c7('todo.add', { store: '台北信義店', text: '海報沒到' }, tj); ok(r.ok && /^PR-/.test(r.data.todo.id) && !r.data.wroteTo, '寫回：文宣與其他仍留在工作台');
}
// --- QSC 資料夾同步 ---
{
  const e8 = seed(load({ props: { QSC_FOLDER_ID: 'QSC' } }), { sample: false });
  e8.folders.QSC = [
    { id: 'Q0', name: 'QSC 範本', updated: 1, csv: '門市,日期,分數\n台北信義店,2026/1/1,10' },
    { id: 'Q1', name: '11月QSC.csv', updated: 1000, csv: '稽核報表,,,,\n門市,稽核日期,總分,稽核人,缺失項目\n台北信義,2026/11/20,88.5,王小美,冰箱溫度紀錄、茶湯濃度\n不存在店,2026/11/20,90,x,\n台北南京店,2026-11-21,95分,,' },
    { id: 'Q2', name: '照片.xlsx', updated: 1000, mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
  ];
  let rep = e8.gas.syncQsc_();
  ok(rep.files === 1 && rep.rows === 2 && rep.problems.length === 2, 'QSC：讀進兩筆，回報對不上的門市與不支援的檔案', rep);
  e8.gas.Store.reset();
  const c8 = (action, data, token) => JSON.parse(e8.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
  const tj = c8('login', { account: 'jill', password: 'ugdemo1234' }).data.token;
  r = c8('store', { store: '台北信義店' }, tj); ok(r.data.qsc.score === 88.5 && r.data.qsc.by === '王小美' && r.data.qsc.fails.length === 2, 'QSC：門市頁顯示（店名少一個店字也對得上）', r.data.qsc);
  ok(e8.gas.syncQsc_().files === 0, 'QSC：沒更新的檔案不重讀');
  e8.folders.QSC[1].updated = 2000; e8.folders.QSC[1].csv = '門市,日期,分數\n台北信義店,2026/11/20,91';
  e8.gas.syncQsc_(); e8.gas.Store.reset();
  const q20 = e8.gas.Store.rows('qsc').filter(q => q.store === '台北信義店' && q.date === '2026-11-20');
  ok(q20.length === 1 && q20[0].score === '91', 'QSC：同店同日重傳以最後一次為準', q20);
}

// --- 工作看板 ---
{
  r = call('board', {}, jill); ok(!r.ok && r.code === 'forbidden', '工作看板：督導看不到');
  r = call('board', {}, robert);
  const bj = r.ok ? r.data.sups.find(x => x.account === 'jill') : {};
  ok(r.ok && r.data.depts.length >= 2 && r.data.depts.every(x => x.open > 0) && bj.stores === 3 && typeof bj.site === 'number' && bj.journal, '工作看板：部門與督導的統計', r.data ? { depts: r.data.depts, bj } : r);
}
// --- LINE 通知與綁定 ---
{
  const e9 = seed(load({ props: { LINE_TOKEN: 'TESTTOKEN', REPAIR_SHEET_ID: 'REPAIR' } }), { sample: false });
  const rp = e9.books.REPAIR.insertSheet('repairs');
  rp.appendRow(['id', 'createdAt', 'store', 'supervisor', 'occurDate', 'equipment', 'description', 'status', 'handleUnit']);
  rp.appendRow(['R9', '2026-11-20T02:00:00.000Z', '台北信義店', 'x', '2026-11-20', '製冰機', '壞了', '處理中', '工務']);
  const post = body => JSON.parse(e9.gas.doPost({ postData: { contents: JSON.stringify(body) } }).content);
  const c9 = (action, data, token) => post({ action, data, token });
  const tk = a => c9('login', { account: a, password: 'ugdemo1234' }).data.token;
  const tj = tk('jill'), tr = tk('robert');
  const uid = 'U' + 'a'.repeat(32), bound = () => { e9.gas.Store.reset(); return e9.gas.Store.rows('people').filter(p => p.lineId); };
  const say = (u, text) => post({ destination: 'x', events: [{ type: 'message', replyToken: 'rt', source: { userId: u }, message: { type: 'text', text } }] });
  r = c9('line.status', {}, tr); ok(r.ok && r.data.enabled && !r.data.bound, 'LINE：未綁定狀態', r);
  r = say(uid, '綁定 000000'); ok(r.ok && !bound().length, 'LINE：錯的綁定碼綁不上');
  const code = c9('line.code', {}, tr).data.code;
  say('not-a-line-id', '綁定 ' + code); ok(!bound().length, 'LINE：格式不對的來源被忽略');
  say(uid, '綁定 ' + code); ok(bound().length === 1 && bound()[0].account === 'robert' && bound()[0].lineId === uid, 'LINE：正確綁定碼綁到本人');
  say('U' + 'b'.repeat(32), '綁定 ' + code); ok(bound().length === 1 && bound()[0].lineId === uid, 'LINE：綁定碼只能用一次');
  r = c9('me', {}, tr); ok(r.ok && JSON.stringify(r).indexOf(uid) < 0, 'LINE：LINE 識別碼不會傳到前端', r);
  e9.fetches.length = 0;
  r = c9('ext.note', { id: 'R9', text: '廠商沒來', help: true }, tj);
  const push = e9.fetches.find(f => /multicast$/.test(f.url));
  ok(r.ok && push && push.auth === 'Bearer TESTTOKEN' && push.body.to.join() === uid && /請協助/.test(push.body.messages[0].text) && /廠商沒來/.test(push.body.messages[0].text), 'LINE：請協助會推給已綁定的營運經理', r.ok ? push : r);
  e9.fetches.length = 0;
  r = c9('post.add', { cat: '營運', title: 'x', publish: true }, tr); ok(r.ok && e9.fetches.length === 0, 'LINE：沒有人綁定時不呼叫 LINE', r);
  r = c9('line.unbind', {}, tr); ok(r.ok && !bound().length, 'LINE：可以解除綁定');
  // 督導 LINE 對照同步給修繕系統（修繕／物料異常推播 @ 督導用）
  const uj = 'U' + 'c'.repeat(32), cj = c9('line.code', {}, tj).data.code;
  say(uj, '綁定 ' + cj);
  const sl = e9.books.REPAIR.getSheetByName('sup_line');
  const slRows = sl ? sl._rows.slice(1).filter(x => x[0]) : [];
  ok(sl && slRows.length === 1 && slRows[0][1] === uj && /jill|Jill/i.test(String(slRows[0][0]) + slRows[0][2]), '督導 LINE 對照：督導綁定後寫入修繕試算表 sup_line 分頁', sl ? sl._rows : 'no sheet');
  const rep9 = e9.gas.supLineReport_();
  ok(rep9.bound.length === 1 && rep9.unbound.length >= 1 && JSON.stringify(rep9).indexOf(uj) < 0, '督導 LINE 對照：報表只列姓名', rep9);
  r = c9('line.unbind', {}, tj); const sl2 = e9.books.REPAIR.getSheetByName('sup_line')._rows.slice(1).filter(x => x[0]);
  ok(r.ok && sl2.length === 0, '督導 LINE 對照：解除綁定後移除', sl2);
}

// --- 離職停用帳號 ---
{
  const eD = seed(load({ props: {} }), { sample: false });
  const cD = (action, data, token) => JSON.parse(eD.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
  const tJoyce = cD('login', { account: 'joyce', password: 'ugdemo1234' }).data.token;
  let threw = false; try { eD.gas.deactivateAccount('nobody-here'); } catch (e) { threw = true; }
  ok(threw, '停用帳號：找不到人時不動作');
  const msg = eD.gas.deactivateAccount('JOYCE');
  r = cD('home', {}, tJoyce); ok(/已停用/.test(msg) && !r.ok && r.code === 'auth', '停用帳號：已登入的憑證立即失效', r);
  r = cD('login', { account: 'joyce', password: 'ugdemo1234' }); ok(!r.ok, '停用帳號：無法再登入', r);
  r = cD('login', { account: 'jill', password: 'ugdemo1234' }); ok(r.ok, '停用帳號：其他人不受影響', r);
}

// --- 行程：同一天勾多間門市（含別人的店）---
{
  r = call('events.list', { from: '2026-12-07', to: '2026-12-13' }, jill);
  const st = r.data.stores, mineN = st.filter(x => x.mine).length, other = st.find(x => !x.mine);
  ok(mineN === 3 && st[0].mine && other && other.sup, '行程：門市清單自己的排前面，其他門市附督導', { mineN, other });
  r = call('events.add', { type: '巡店', start: '2026-12-08', places: ['台北信義店', other.store, '不存在的店', '台北信義店'] }, jill);
  ok(r.ok && r.data.added === 2 && r.data.places === 2, '行程：勾兩間店排成兩筆，不認得的店與重複的會略過', r);
  r = call('events.list', { from: '2026-12-08', to: '2026-12-08' }, jill);
  ok(r.data.events.filter(e => e.who === 'jill' && e.start === '2026-12-08').map(e => e.place).sort().join() === ['台北信義店', other.store].sort().join(), '行程：別人的店也有紀錄', r.data.events);
  r = call('events.add', { type: '巡店', start: '2026-12-08', places: ['不存在的店'] }, jill); ok(!r.ok, '行程：全部不認得的店會被擋');
}

// --- 試算表把文字自動變成日期／時間 ---
{
  const e2 = seed(load(), { sample: false });
  const N = e2.gas.Store.norm;
  const tw = (y, m, d, hh, mm, ss) => new Date(Date.UTC(y, m, d, (hh || 0) - 8, mm || 0, ss || 0));   // 台北時間
  ok(N(tw(2026, 10, 30), 'date') === '2026-11-30' && N(tw(2026, 10, 27, 16, 7, 5), 'createdAt') === '2026-11-27 16:07:05' && /^\d\d:\d\d$/.test(N(new Date(Date.UTC(1899, 11, 30, 1, 6)), 'time')), '格式：日期／時間格讀回原本的文字寫法', [N(tw(2026, 10, 30), 'date'), N(new Date(Date.UTC(1899, 11, 30, 1, 6)), 'time')]);
  ok(N(0.3833333333, 'time') === '09:12' && N(46356, 'date') === '2026-11-30' && N(85, 'score') === '85' && N(true, 'active') === 'Y', '格式：被改成數字的日期／時間也認得', [N(0.3833333333, 'time'), N(46356, 'date')]);
  const vs = e2.books.DATA._sheets.visits;
  vs._rows.push(['V-bad', tw(2026, 10, 30), 0.3833333333, 'jill', '台北信義店', '遠端']);
  e2.gas.Store.reset();
  const row = e2.gas.Store.rows('visits').find(v => v.id === 'V-bad');
  ok(row && row.date === '2026-11-30' && row.time === '09:12', '格式：壞掉的列讀出來是正常的', row);
  ok(e2.gas.checkFormats() >= 2 && e2.gas.repairText() >= 2 && e2.gas.checkFormats() === 0 && vs._rows[vs._rows.length - 1][2] === '09:12', '格式：修復後整張表回到純文字');
}

// --- 匯入月行事曆 ---
{
  const e0 = seed(load(), { sample: false });
  const items = [
    { who: 'jill', date: '2026-12-01', text: '信義/南京營運視察' }, { who: 'jill', date: '2026-12-01', text: 'with peggy 稽核' },
    { who: 'jill', date: '2026-12-02', text: '休1' }, { who: 'jill', date: '2026-12-03', text: 'HQ | 月報製作' }, { who: 'jill', date: '2026-12-04', text: '9-18 營運督導會議' },
    { who: 'jill', date: '2026-12-05', text: '板橋府中 | QSC' }, { who: 'jill', date: '2026-12-06', text: '台北公館內訓' }, { who: 'nobody', date: '2026-12-06', text: '台北公館' }];
  let x = e0.gas.importSchedule_(items, true, 'robert');
  const sig = x.events.map(e => e.date.slice(8) + e.type + e.place).join(',');
  ok(sig === '01巡店台北信義店,01巡店台北南京店,02請假休1,03內勤HQ | 月報製作,04會議9-18 營運督導會議,05巡店板橋府中店,06訓練台北公館店' && x.skipped.length === 2 && e0.gas.Store.rows('events').length === 0, '匯入行事曆：分類正確、預覽不寫入', { sig, sk: x.skipped });
  x = e0.gas.importSchedule_(items, false, 'robert'); ok(x.added === 7 && e0.gas.Store.rows('events').length === 7, '匯入行事曆：實際寫入');
  x = e0.gas.importSchedule_(items, false, 'robert'); ok(x.added === 0 && e0.gas.Store.rows('events').length === 7, '匯入行事曆：重複執行不會重複加');
}

// --- 不出現在系統的門市 ---
{
  const e1 = seed(load({ props: { STORE_HIDE: '板橋府中' } }));
  const c1 = (action, data, token) => JSON.parse(e1.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
  const t1 = a => c1('login', { account: a, password: 'ugdemo1234' }).data.token, tr = t1('robert'), ty = t1('joyce');
  ok(e1.gas.isHiddenStore_('大直店') && e1.gas.isHiddenStore_('台北大直') && e1.gas.isHiddenStore_('板橋府中店') && !e1.gas.isHiddenStore_('台北信義店') && !e1.gas.isHiddenStore_('直'), '排除門市：大直與屬性指定的店會被排除，其他不受影響');
  r = c1('home', {}, ty); ok(r.ok && !r.data.cards.some(x => x.store === '板橋府中店'), '排除門市：不在督導的門市清單');
  r = c1('store', { store: '板橋府中店' }, tr); ok(!r.ok, '排除門市：門市頁打不開');
  r = c1('todo.list', {}, tr); ok(r.ok && !r.data.todos.some(t => t.store === '板橋府中店'), '排除門市：它的待辦不顯示', r.ok ? r.data.todos.map(t => t.store) : r);
  r = c1('brief', {}, tr); ok(r.ok && JSON.stringify(r.data).indexOf('板橋府中') < 0, '排除門市：晨報裡完全沒有它');
  r = c1('events.list', {}, tr); ok(r.ok && !r.data.stores.some(x => x.store === '板橋府中店'), '排除門市：排行程時選不到');
}

// --- 自訂待辦 ---
{
  const e3 = seed(load(), { sample: false });
  const c3b = (action, data, token) => JSON.parse(e3.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
  const tk3 = a => c3b('login', { account: a, password: 'ugdemo1234' }).data.token, tj = tk3('jill'), ty = tk3('joyce'), tr = tk3('robert'), tg = tk3('gongwu');
  r = c3b('mytodo.add', { text: '跟加盟主確認排班', due: '2026-11-20', store: '台北信義店', owners: ['joyce'] }, tj); ok(r.ok && r.data.added === 1, '自訂待辦：督導可以新增給自己（指定別人會被忽略）', r);
  r = c3b('todo.list', {}, tj); const mine = r.data.my.items;
  ok(mine.length === 1 && mine[0].mine && mine[0].late && mine[0].store === '台北信義店' && r.data.my.people.length === 0, '自訂待辦：出現在自己的清單，過期會標逾期', mine);
  ok(c3b('todo.list', {}, ty).data.my.items.length === 0, '自訂待辦：別人看不到');
  ok(!c3b('mytodo.done', { id: mine[0].id }, ty).ok, '自訂待辦：別人不能幫我按完成');
  r = c3b('mytodo.done', { id: mine[0].id }, tj); ok(r.ok && c3b('todo.list', {}, tj).data.my.items[0].done, '自訂待辦：可以標為完成');
  r = c3b('mytodo.done', { id: mine[0].id, done: false }, tj); ok(r.ok && !c3b('todo.list', {}, tj).data.my.items[0].done, '自訂待辦：可以改回未完成');
  r = c3b('mytodo.add', { text: '月底前交盤點表', owners: ['jill', 'joyce', 'nobody'] }, tr); ok(r.ok && r.data.added === 2, '自訂待辦：營運經理可以一次交辦給多位', r);
  const jj = c3b('todo.list', {}, tj).data.my.items.find(t => t.text === '月底前交盤點表');
  ok(jj && jj.mine && jj.byName === 'Robert', '自訂待辦：被交辦的人看得到是誰交辦的', jj);
  ok(c3b('todo.list', {}, tr).data.my.items.filter(t => !t.mine).length === 2 && c3b('todo.list', {}, tr).data.my.people.length > 5, '自訂待辦：營運經理看得到自己交辦出去的');
  ok(!c3b('mytodo.delete', { id: jj.id }, tj).ok && c3b('mytodo.done', { id: jj.id }, tj).ok, '自訂待辦：被交辦的事不能刪，但可以完成');
  ok(c3b('mytodo.delete', { id: mine[0].id }, tj).ok && !c3b('todo.list', {}, tj).data.my.items.some(t => t.id === mine[0].id), '自訂待辦：自己建的可以刪');
  r = c3b('mytodo.add', { text: '叫料提醒' }, tg); ok(r.ok && c3b('todo.list', {}, tg).data.my.items.length === 1, '自訂待辦：部門窗口也能用');
  ok(!c3b('mytodo.add', { text: '' }, tj).ok && !c3b('mytodo.add', { text: 'x', store: '不存在的店' }, tj).ok, '自訂待辦：空白或不存在的門市會被擋');
}

// --- 客訴紀錄表 ---
{
  const e4 = seed(load({ props: { COMPLAINT_SHEET_ID: 'COMPLAINT', COMPLAINT_GID: '0' } }), { sample: false });
  const sh = e4.books.COMPLAINT.insertSheet('2026客訴');
  sh.appendRow(['督導填寫', '', '', '', '直營填寫']);
  sh.appendRow(['處理進度', '案號', '嚴重\n程度', '分類', '客訴是否成立', '門市', '負責\n督導', '月', '日期', '來源', '姓名', '連絡方式', '客訴類別', '客訴項目', '客訴內容 (簡要說明人、事、時、地、物)', '預定結案日\n (+3工作天)', '負責\n督導', '處理人員']);
  sh.appendRow(['已結案', 1, '--', '加盟', '--', '台北信義', 'Jill', 11, '11/2', '來電', '王小明', '0900000001', '服務態度及應對', '服務態度', '店員態度不佳', '2026/11/5']);
  sh.appendRow(['處理中', 2, '--', '加盟', '--', '信義', 'Jill', 11, '11/20', 'FB', '陳小美', '0900000002', '飲品風味與品質', '飲品做錯', '冰的做成熱的', '2026/11/25']);
  sh.appendRow(['', 3, '--', '直營', '', '板橋府中店', 'Joyce', 11, new Date(Date.UTC(2026, 10, 23, 4)), 'GOOGLE評論', '林先生', '0900000003', '其他', '包材異常', '提袋斷裂', '']);
  sh.appendRow(['處理中', 4, '--', '加盟', '--', '不存在分店', 'X', 8, '8/1', 'FB', '張', '0900000004', '其他', '其他', '很久以前', '']);
  const c4b = (action, data, token) => JSON.parse(e4.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
  const tj = c4b('login', { account: 'jill', password: 'ugdemo1234' }).data.token, tg = c4b('login', { account: 'gongwu', password: 'ugdemo1234' }).data.token;
  r = c4b('todo.list', {}, tj);
  const cs = r.ok ? r.data.todos.filter(t => t.source === '客訴') : [];
  ok(cs.length === 1 && cs[0].id === 'C2026-2' && cs[0].store === '台北信義店' && cs[0].dept === '客服' && /飲品做錯：冰的做成熱的/.test(cs[0].text) && cs[0].createdAt === '2026-11-20' && /^https:\/\/docs\.google\.com\/spreadsheets\/d\/COMPLAINT/.test(cs[0].url), '客訴：未結案的列成待辦，簡寫店名對回主檔，督導拿得到連結', cs);
  ok(!/陳小美|0900000002|王小明/.test(JSON.stringify(r)) && !/0900000002|陳小美/.test(JSON.stringify(e4.cache)), '客訴：顧客姓名與電話不進工作台');
  r = c4b('store', { store: '台北信義店' }, tj); ok(r.ok && r.data.complaints && r.data.complaints.m === 2 && r.data.complaints.open === 1 && r.data.complaints.d90 === 2, '客訴：門市頁有本月／近 90 天／未結案件數', r.ok ? r.data.complaints : r);
  r = c4b('todo.list', {}, tg); ok(r.ok && !r.data.todos.some(t => t.source === '客訴'), '客訴：部門窗口的待辦不會出現客訴');
  r = c4b('todo.add', { store: '台北信義店', text: '客人抱怨', source: '客訴', force: true }, tj); ok(r.ok && r.data.todo && r.data.todo.source !== '客訴', '客訴：不能在工作台自己開客訴單', r);
  r = c4b('ext.note', { id: 'C2026-2', text: '已致電顧客', help: true }, tj); ok(r.ok && r.data.todo.help, '客訴：可以補充說明並請營運經理協助', r);
}

// --- 營運後勤：所有門市、督導行程、週誌繳交統計 ---
{
  const hq = login('houqin');
  r = call('events.list', { from: '2026-11-23', to: '2026-11-29' }, hq); ok(r.ok && r.data.people.some(p => p.account === 'jill') && r.data.people.some(p => p.account === 'lydia') && !r.data.people.some(p => p.account === 'gongwu' || p.account === 'robert'), '營運後勤：行程看得到所有督導，看不到其他部門', r.ok ? r.data.people.map(p => p.account) : r);
  r = call('events.list', { from: '2026-11-23', to: '2026-11-29' }, gongwu); ok(r.ok && !r.data.people.some(p => p.role === 'supervisor'), '其他部門窗口：行程仍然只看得到自己部門');
  const jev = call('events.list', { from: '2026-11-01', to: '2026-12-31' }, hq).data.events.find(e => e.who === 'jill');
  ok(jev && !call('events.update', { id: jev.id, type: '巡店', place: 'x', start: jev.start }, hq).ok && !call('events.delete', { id: jev.id }, hq).ok, '營運後勤：督導的行程只能看不能改');
  r = call('stores.all', {}, hq); ok(r.ok && r.data.stores.length > 5 && r.data.stores.some(x => x.store === '台北信義店' && x.sup), '營運後勤：看得到所有門市清單', r.ok ? r.data.stores.length : r);
  r = call('store', { store: '台北信義店' }, hq); ok(r.ok && r.data.m !== undefined && r.data.todos, '營運後勤：可以打開任一門市頁', r.ok ? '' : r);
  ok(!call('visit.add', { store: '台北信義店', mode: '現場', talk: 'x' }, hq).ok, '營運後勤：不能寫訪店紀錄');
  ok(!call('stores.all', {}, gongwu).ok && !call('store', { store: '台北信義店' }, gongwu).ok && !call('journal.stats', {}, gongwu).ok && !call('journal.stats', {}, jill).ok, '其他部門窗口與督導不能用營運後勤的功能');
  r = call('journal.stats', {}, hq); const js = r.ok && r.data;
  ok(js && js.rows.length >= 5 && js.rows.every(x => x.cells.length === js.weeks.length) && js.sel.total === js.rows.length && !JSON.stringify(js).includes('found'), '營運後勤：週誌繳交統計只有狀態，沒有內容', r);
  ok(!call('journal.get', { who: 'jill' }, hq).ok && !call('journal.board', {}, hq).ok, '營運後勤：看不到週誌內容');
  ok(call('journal.stats', {}, robert).ok, '營運經理也看得到繳交統計');
  r = call('journal.remind', {}, hq); ok(!r.ok && /LINE/.test(r.error || r.message || JSON.stringify(r)), 'LINE 沒啟用時不能送提醒', r);
}
{
  const { TODAY } = require('./seed'), add = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10), mon = d => add(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7));
  const e11 = seed(load({ props: { LINE_TOKEN: 'tok', APP_URL: 'https://example.com/' } }), { sample: false });
  const c11 = (action, data, token) => JSON.parse(e11.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
  const S11 = e11.gas.Store, w0 = mon(TODAY), w1 = add(w0, -7), w2 = add(w0, -14);
  const J = (who, week, state, sentAt) => S11.append('journals', { id: 'J' + who + week, week, who, state, found: 'f', issue: '', plan: 'p', needs: '', sentAt, readAt: '', reply: '' });
  J('jill', w2, '已送出', add(w2, 6) + ' 20:00:00'); J('jill', w1, '已送出', add(w1, 9) + ' 09:00:00'); J('joyce', w2, '已送出', add(w2, 7) + ' 23:00:00'); J('joyce', w1, '草稿', '');
  S11.update('people', S11.rows('people', true).find(p => p.account === 'joyce')._row, { lineId: 'Ujoyce' });
  const hq = c11('login', { account: 'houqin', password: 'ugdemo1234' }).data.token;
  r = c11('journal.stats', { week: w1 }, hq); const d = r.ok && r.data, row = a => d.rows.find(x => x.account === a), cellOf = (a, w) => row(a).cells.find(c => c.week === w);
  ok(d && d.weeks.length === 3 && d.weeks[0].week === w0, '繳交統計：從系統第一份週誌那週開始算', d && d.weeks);
  ok(d && cellOf('jill', w2).status === 'ontime' && cellOf('jill', w1).status === 'late' && cellOf('jill', w1).lateDays === 2 && cellOf('joyce', w2).status === 'ontime' && cellOf('joyce', w1).status === 'missing' && cellOf('lydia', w2).status === 'missing', '繳交統計：準時、遲交天數、未交判斷正確', d && [cellOf('jill', w1), cellOf('joyce', w1)]);
  ok(d && cellOf('jill', w0).status === 'pending' && row('jill').ontime === 1 && row('jill').late === 1 && row('jill').missing === 0, '繳交統計：本週未到期不算未交，個人小計正確', d && row('jill'));
  ok(d && d.sel.week === w1 && d.sel.notYet.length === d.rows.length - 1 && d.sel.notYet.some(x => x.account === 'joyce' && x.line), '繳交統計：列出那一週還沒交的人');
  const before = e11.fetches.length; r = c11('journal.remind', { week: w1 }, hq);
  ok(r.ok && r.data.sent.length === 1 && r.data.sent[0] === 'Joyce' && r.data.noLine.length === d.sel.notYet.length - 1 && e11.fetches.length === before + 1, '週誌提醒：只送給還沒交且有綁 LINE 的人，並回報誰沒綁', r);
  ok(!c11('journal.remind', { week: w1 }, hq).ok && e11.fetches.length === before + 1, '週誌提醒：同一週一天只能提醒一次');
}

// --- 門市活動時程 ---
r = call('promo.add', { title: '造型磁鐵會員回饋', start: '2026-12-01', end: '2026-12-14', scope: '全門市', note: '滿額贈' }, jill); ok(r.ok && r.data.id, '督導可以新增門市活動', r);
{ const pid = r.data.id;
  r = call('events.list', { from: '2026-12-07', to: '2026-12-13' }, gongwu); ok(r.ok && r.data.promos.length === 1 && r.data.promos[0].title === '造型磁鐵會員回饋' && r.data.promos[0].by, '部門窗口也看得到門市活動', r.ok ? r.data.promos : r);
  r = call('events.list', { from: '2026-12-15', to: '2026-12-21' }, jill); ok(r.ok && r.data.promos.length === 0, '期間外不會列出門市活動');
  r = call('promo.update', { id: pid, title: '造型磁鐵會員回饋', start: '2026-12-01', end: '2026-12-20', scope: '直營店' }, gongwu); ok(r.ok, '別人建立的門市活動，其他人也可以調整', r);
  r = call('events.list', { from: '2026-12-15', to: '2026-12-21' }, robert); ok(r.ok && r.data.promos.length === 1 && r.data.promos[0].end === '2026-12-20' && r.data.promos[0].scope === '直營店', '調整後的期間與適用門市有更新', r.ok ? r.data.promos : r);
  ok(!call('promo.add', { title: '', start: '2026-12-01' }, jill).ok && !call('promo.add', { title: 'x', start: '12/1' }, jill).ok && !call('promo.add', { title: 'x', start: '2026-01-01', end: '2026-12-31' }, jill).ok && !call('promo.add', { title: 'x', start: '2026-12-01' }).ok, '門市活動：沒名稱、日期錯、期間太長、未登入都會被擋');
  r = call('promo.add', { title: '單日活動', start: '2026-12-05', end: '2026-12-01' }, jill); ok(r.ok && call('events.list', { from: '2026-12-05', to: '2026-12-05' }, jill).data.promos.some(p => p.title === '單日活動' && p.end === '2026-12-05'), '門市活動：結束日早於開始日時當成單日');
  r = call('promo.delete', { id: pid }, joyce); ok(r.ok && !call('events.list', { from: '2026-12-07', to: '2026-12-13' }, jill).data.promos.some(p => p.id === pid), '門市活動可以刪除', r);
  ok(!call('promo.update', { id: pid, title: 'x', start: '2026-12-01' }, jill).ok && !call('promo.delete', { id: pid }, jill).ok, '已刪除的門市活動不能再改');
}

// --- Google 評論（評論監測的資料） ---
{
  const U = 'https://raw.githubusercontent.com/johney8590-svg/ug-review-monitor/main/docs/data/dashboard.json';
  const sec = d => Date.parse(d + 'T04:00:00Z') / 1000, { TODAY } = require('./seed'), add = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const web = {}; web[U] = { stores: [{ name: 'UG台北信義店', rating: 4.1, reviews: 909 }, { name: 'UG台北南京店', rating: 4.6, reviews: 120 }, { name: 'UG台北公館店', rating: 4.4, reviews: 50 }, { name: 'UG不存在店', rating: 3, reviews: 5 }, { name: 'UG中山大直店', rating: 4, reviews: 9 }],
    gReviews: [{ store: 'UG台北信義店', stars: 1, ts: sec(add(TODAY, -2)), id: 'R1', author: '王小明', text: '等很久 態度不佳' }, { store: 'UG台北信義店', stars: 2, ts: sec(add(TODAY, -20)), id: 'R2', author: '陳小美', text: '飲料太甜' },
      { store: 'UG台北信義店', stars: 1, ts: sec(add(TODAY, -60)), id: 'R3', author: 'x', text: '很久以前' }, { store: 'UG台北信義店', stars: 5, ts: sec(add(TODAY, -1)), id: 'R4', author: 'y', text: '好喝' },
      { store: 'UG台北南京店', stars: 3, ts: sec(add(TODAY, -1)), id: 'R5', author: 'z', text: '普通' },
      { store: 'UG台北公館店', stars: 1, ts: sec(add(TODAY, -1)), id: null, author: '林小華', text: '沒有編號的負評' }, { store: 'UG台北公館店', stars: 1, ts: sec(add(TODAY, -1)), id: null, author: '林小華', text: '沒有編號的負評' }] };
  const e9 = seed(load({ web }), { sample: false });
  const c9 = (action, data, token) => JSON.parse(e9.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
  e9.gas.Store.append('ratings', { date: add(TODAY, -6), data: JSON.stringify({ '台北信義店': [4.3, 900] }) });
  e9.gas.Store.append('ratings', { date: add(TODAY, -60), data: '{}' });
  const s1 = e9.gas.syncReviews_();
  ok(s1.stores === 3 && s1.neg === 3 && s1.miss.length === 1 && s1.miss[0] === 'UG不存在店' && s1.base === add(TODAY, -6), 'Google 評論：同步後對到門市、隱藏門市不算對不到', s1);
  ok(e9.gas.Store.rows('ratings', true).length === 2 && !e9.gas.Store.rows('ratings', true).some(x => x.date === add(TODAY, -60)), 'Google 評論：每天記一筆星等，太舊的會清掉');
  e9.gas.syncReviews_(); ok(e9.gas.Store.rows('ratings', true).filter(x => x.date === TODAY).length === 1, 'Google 評論：同一天重跑不會重複記');
  const tj = c9('login', { account: 'jill', password: 'ugdemo1234' }).data.token, tg = c9('login', { account: 'gongwu', password: 'ugdemo1234' }).data.token;
  r = c9('store', { store: '台北信義店' }, tj); const rv = r.ok && r.data.reviews;
  ok(rv && rv.rating === 4.1 && rv.reviews === 909 && rv.wk === -0.2 && rv.wkNew === 9 && rv.wkFrom === add(TODAY, -6), 'Google 評論：門市頁有目前星等與跟一週前比的變化', rv);
  ok(rv && rv.neg.length === 2 && rv.neg[0].id === 'R1' && rv.neg[0].fresh && !rv.neg[1].fresh && rv.neg[0].status === '待處理' && rv.open === 2 && rv.canEdit, 'Google 評論：只列近 30 天的 1～2 星，預設待處理', rv);
  ok(!/王小明|陳小美/.test(JSON.stringify(r)) && !/王小明|陳小美/.test(JSON.stringify(e9.cache)), 'Google 評論：評論者名稱不進工作台');
  ok(!(r.data.todos || []).some(t => /等很久/.test(t.text)) && !c9('todo.list', {}, tj).data.todos.some(t => /等很久|飲料太甜/.test(t.text)), 'Google 評論：不會混進待辦／客訴');
  r = c9('store', { store: '台北南京店' }, tj); ok(r.ok && r.data.reviews.rating === 4.6 && r.data.reviews.wk === null && r.data.reviews.neg.length === 0, 'Google 評論：沒有一週前紀錄的店，變化先留空', r.ok ? r.data.reviews : r);
  r = c9('home', {}, tj); const cd = r.data.cards.find(c => c.store === '台北信義店');
  ok(cd && cd.reasons.some(x => x[1] === 'Google 新負評 1'), 'Google 評論：門市卡片標出近 7 天未處理的新負評', cd && cd.reasons);
  r = c9('review.set', { store: '台北信義店', id: 'R1', status: '處理中', note: '已回覆評論' }, tj);
  ok(r.ok && r.data.reviews.neg[0].status === '處理中' && r.data.reviews.neg[0].note === '已回覆評論' && r.data.reviews.neg[0].by, 'Google 評論：督導可以標記處理狀況', r);
  r = c9('review.set', { store: '台北信義店', id: 'R1', status: '已處理', note: '' }, tj); ok(r.ok && r.data.reviews.open === 1 && e9.gas.Store.rows('reviewlog', true).length === 1, 'Google 評論：再改一次是更新同一筆', r);
  r = c9('home', {}, tj); ok(!r.data.cards.find(c => c.store === '台北信義店').reasons.some(x => /新負評/.test(x[1])), 'Google 評論：處理後卡片就不再提醒');
  ok(!c9('review.set', { store: '台北信義店', id: 'R1', status: '亂填' }, tj).ok && !c9('review.set', { store: '台北信義店', id: 'NOPE', status: '已處理' }, tj).ok && !c9('review.set', { store: '台北信義店', id: 'R2', status: '已處理' }, tg).ok, 'Google 評論：亂填狀態、不存在的評論、部門窗口都會被擋');
  e9.gas.syncReviews_(); r = c9('store', { store: '台北信義店' }, tj); ok(r.data.reviews.neg[0].status === '已處理', 'Google 評論：重新同步後處理狀況還在');
  r = c9('store', { store: '台北公館店' }, tj); const nid = r.ok && r.data.reviews.neg[0] && r.data.reviews.neg[0].id;
  ok(r.ok && r.data.reviews.neg.length === 1 && /^h-[0-9a-f]{32}$/.test(nid) && !/林小華/.test(JSON.stringify(r)), 'Google 評論：沒有編號的負評也會列出（重複的只列一次）', r.ok ? r.data.reviews.neg : r);
  ok(c9('review.set', { store: '台北公館店', id: nid, status: '已處理' }, tj).ok && (e9.gas.syncReviews_(), c9('store', { store: '台北公館店' }, tj).data.reviews.neg[0].status === '已處理'), 'Google 評論：沒有編號的負評，處理狀況重新同步後還在');
  const e10 = seed(load({ props: { REVIEW_JSON_URL: 'off' } }), { sample: false });
  ok(e10.gas.syncReviews_() === null, 'Google 評論：可以用 off 關掉');
}

// --- 去別人的店巡訪 ---
{
  const e5 = seed(load({ props: { PHOTO_FOLDER_ID: 'PHOTOS' } }));
  const c5 = (action, data, token) => JSON.parse(e5.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
  const tj = c5('login', { account: 'jill', password: 'ugdemo1234' }).data.token;
  r = c5('home', {}, tj); ok(r.ok && r.data.guest.length === 0 && r.data.others.some(x => x.store === '板橋府中店' && x.sup === 'Joyce') && !r.data.others.some(x => x.store === '台北信義店'), '別人的店：首頁附上其他門市清單', r.ok ? r.data.others.slice(0, 3) : r);
  c5('events.add', { type: '巡店', start: TODAY, places: ['板橋府中店'] }, tj);
  r = c5('home', {}, tj); ok(r.data.guest.length === 1 && r.data.guest[0].store === '板橋府中店' && r.data.guest[0].today && r.data.guest[0].sup === 'Joyce' && r.data.cards.length === 3, '別人的店：今天排了就出現在首頁', r.data.guest);
  r = c5('visit.add', { store: '板橋府中店', mode: '現場', talk: '協助新人訓練' }, tj); ok(r.ok, '別人的店：可以填訪店紀錄', r);
  r = c5('journal.get', {}, tj); ok(r.ok && /板橋府中店/.test(r.data.draft.found), '別人的店：紀錄會帶進自己的週誌', r.ok ? r.data.draft.found : r);
  r = c5('home', {}, tj); ok(r.data.week.site >= 1, '別人的店：算進自己本週現場次數');
}

// --- 速度：一次查多個畫面、暫存 ---
{
  r = call('batch', { calls: [{ action: 'todo.list', data: {} }, { action: 'todo.add', data: { store: '台北信義店', text: 'x' } }, { action: 'board', data: {} }, { action: 'posts.list', data: {} }] }, jill);
  ok(r.ok && r.data.length === 4 && r.data[0].ok && !r.data[1].ok && !r.data[2].ok && r.data[2].code === 'forbidden' && r.data[3].ok, '批次查詢：只收查詢類，權限照舊，互不影響', r.ok ? r.data.map(x => x.ok + ':' + (x.code || '')) : r);
  r = call('batch', { calls: [] }, 'bogus'); ok(!r.ok && r.code === 'auth', '批次查詢：一樣要登入');
  const e8 = seed(load(), { sample: false });
  const big = e8.books.DATA._sheets.visits;
  for (let i = 0; i < 900; i++) e8.gas.Store.append('visits', { id: 'V' + i, date: '2026-11-01', who: 'jill', store: '台北信義店', mode: '遠端', note: '測試備註內容'.repeat(12) });
  const n1 = e8.gas.Store.rows('visits').length; e8.gas.Store.reset;
  const chunks = Object.keys(e8.cache).filter(k => /^tab:visits:\d+$/.test(k)).length;
  const e8b = e8.gas.Store; const before = big._rows.length;
  ok(n1 >= 900 && chunks >= 2 && /^#\d+$/.test(e8.cache['tab:visits']), '暫存：大的分頁會切段存', { n1, chunks });
  e8.gas.Store.append('visits', { id: 'VX', date: '2026-11-02', who: 'jill', store: '台北信義店', mode: '遠端' });
  ok(!('tab:visits' in e8.cache) && e8.gas.Store.rows('visits').some(v => v.id === 'VX'), '暫存：寫入後立刻清掉並讀到新資料');
  big.appendRow(['VM', '2026-11-03']); ok(!e8.gas.Store.rows('visits').some(v => v.id === 'VM'), '暫存：手動改試算表不會立刻生效');
  e8.gas.warmCache(); ok(e8.gas.Store.rows('visits').some(v => v.id === 'VM'), '暫存：排程重讀後生效');
}

// --- 一次設定臨時密碼 ---
{
  const e7 = seed(load({ props: {} }), { sample: false });
  const c7 = (action, data, token) => JSON.parse(e7.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
  const old = c7('login', { account: 'jill', password: 'ugdemo1234' }).data.token;
  let threw = false; try { e7.gas.setAllPasswords(); } catch (x) { threw = true; }
  ok(threw, '臨時密碼：沒設屬性不會執行');
  e7.props.TEMP_PASSWORD = 'Temp-pass-01';
  const n = e7.gas.setAllPasswords();
  ok(n >= 10 && !('TEMP_PASSWORD' in e7.props), '臨時密碼：全部帳號都設好，屬性用完即刪', n);
  ok(!c7('home', {}, old).ok && !c7('login', { account: 'jill', password: 'ugdemo1234' }).ok, '臨時密碼：舊密碼與舊登入都失效');
  r = c7('login', { account: 'jill', password: 'Temp-pass-01' });
  ok(r.ok && r.data.me.mustChange === true && c7('home', {}, r.data.token).code === 'must_change', '臨時密碼：登入後必須先改密碼', r);
  ok(!JSON.stringify(e7.books.DATA._sheets.people._rows).includes('Temp-pass-01'), '臨時密碼：資料表不存明碼');
}

{
  const e6 = seed(load({ props: { TEMP_PASSWORD: 'Temp-pass-02' } }), { sample: false });
  const c6 = (action, data, token) => JSON.parse(e6.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
  e6.gas.setAllPasswordsKeep();
  r = c6('login', { account: 'jill', password: 'Temp-pass-02' });
  ok(r.ok && !r.data.me.mustChange && c6('home', {}, r.data.token).ok && !('TEMP_PASSWORD' in e6.props), '共用密碼（不強制變更）：登入後可直接使用', r);
}

{
  const e8 = seed(load({ props: { TEMP_PASSWORD: 'Temp-pass-03' } }), { sample: false });
  const c8 = (action, data, token) => JSON.parse(e8.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
  e8.gas.Store.append('people', { account: 'pike', name: 'Pike', role: 'supervisor', active: 'Y' });
  const done = e8.gas.setNewPasswords();
  r = c8('login', { account: 'pike', password: 'Temp-pass-03' });
  ok(done.length === 1 && done[0] === 'pike' && r.ok && !r.data.me.mustChange && c8('home', {}, r.data.token).ok && !('TEMP_PASSWORD' in e8.props), '新帳號設共用密碼：只動還沒有密碼的帳號，登入後可直接使用', { done, r });
  ok(c8('login', { account: 'jill', password: 'ugdemo1234' }).ok && !c8('login', { account: 'jill', password: 'Temp-pass-03' }).ok, '新帳號設共用密碼：原本有密碼的人不受影響');
}

// --- 初始密碼流程 ---
const env2 = seed(load(), { passwords: false, sample: false });
env2.gas.issuePasswords();
const hand = env2.books.DATA._sheets['初始密碼']._rows;
ok(hand.length === 12, '每個帳號都有初始密碼', hand.length);
const c2 = (action, data, token) => JSON.parse(env2.gas.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).content);
const row = hand.find(x => x[0] === 'jill');
r = c2('login', { account: 'jill', password: row[2] }); ok(r.ok && r.data.me.mustChange === true, '初始密碼可登入且需改密碼', r);
const t2 = r.data.token;
r = c2('home', {}, t2); ok(!r.ok && r.code === 'must_change', '未改密碼不能使用功能', r);
r = c2('password.change', { oldPassword: row[2], newPassword: 'short' }, t2); ok(!r.ok, '密碼太短被拒', r);
r = c2('password.change', { oldPassword: row[2], newPassword: 'newpassword1' }, t2); ok(r.ok, '改密碼', r);
r = c2('home', {}, t2); ok(r.ok, '改完可使用', r);
r = c2('logout', {}, t2); r = c2('home', {}, t2); ok(!r.ok && r.code === 'auth', '登出後 token 失效', r);
r = JSON.parse(env2.gas.doPost({ postData: { contents: 'not json' } }).content); ok(!r.ok, '壞掉的請求被拒');
r = c2('constructor', {}, c2('login', { account: 'jill', password: 'newpassword1' }).data.token); ok(!r.ok && r.code === 'bad_request', '不存在的操作被拒', r);

console.log(`\n${pass} 通過，${fail} 失敗`);
process.exit(fail ? 1 : 0);
