/**
 * Google 評論（只讀）：資料來自「UG Google 評論監測」每小時更新的公開資料檔，工作台不自己爬。
 *  - 每間店目前星等、評論數，以及跟一週前比的變化（工作台每天記一筆星等，所以要累積幾天才看得到變化）
 *  - 近 30 天的 1～2 星負評；處理狀況記在工作台自己的 reviewlog 分頁，跟公司接到的客訴（客訴紀錄表）完全分開
 * 個資最小化：評論者名稱不讀進工作台。
 * 指令碼屬性 REVIEW_JSON_URL：不設就用預設網址；設成 off 可整個關掉。
 */
const REVIEW_URL = 'https://raw.githubusercontent.com/johney8590-svg/ug-review-monitor/main/docs/data/dashboard.json';
const REVIEW_STATUS = ['待處理', '處理中', '已處理'];
const REVIEW_DAYS = 30, REVIEW_NEW = 7, REVIEW_PARTS = 4;

function reviewUrl_() {
  const u = String(prop_('REVIEW_JSON_URL') || '').trim();
  if (u.toLowerCase() === 'off') return '';
  return /^https:\/\//.test(u) ? u : REVIEW_URL;
}
/** 由 warmCache 每 30 分鐘呼叫一次：抓資料、記今天的星等、把每間店的摘要放進快取。 */
function syncReviews_() {
  const url = reviewUrl_();
  if (!url) return null;
  const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('HTTP ' + res.getResponseCode());
  const d = JSON.parse(res.getContentText());
  const resolve = storeResolver_(), today = today_(), from = addDays_(today, -REVIEW_DAYS), fresh = addDays_(today, -REVIEW_NEW);
  const nameOf = function (x) { return resolve(String(x || '').replace(/^UG\s*/i, '').trim()); };
  const stores = {}, miss = [];
  (d.stores || []).forEach(function (s) {
    const k = nameOf(s.name), rating = Number(s.rating);
    if (!k) { if (!isHiddenStore_(String(s.name || '').replace(/^UG\s*/i, ''))) miss.push(String(s.name)); return; }
    if (!(rating > 0)) return;
    stores[k] = { rating: Math.round(rating * 10) / 10, reviews: Number(s.reviews) || 0, wk: null, wkNew: null, wkFrom: '', neg: [] };
  });
  (d.gReviews || []).forEach(function (r) {
    const stars = Number(r.stars), ts = Number(r.ts);
    if (!(stars >= 1 && stars <= 2) || !ts) return;
    const s = stores[nameOf(r.store)];
    if (!s) return;
    const date = Utilities.formatDate(new Date(ts * 1000), TZ, 'yyyy-MM-dd');
    if (date < from) return;
    // 監測那邊有時抓不到評論編號（id 是空的）：改用「門市＋星數＋評論者＋內容」算出固定的代號，處理狀況才記得住。評論者名稱只拿來算代號，不存。
    const id = r.id ? String(r.id).slice(0, 120) : 'h-' + sha_([r.store, stars, r.author || '', r.text || ''].join('|')).slice(0, 32);
    if (s.neg.some(function (n) { return n.id === id; })) return;
    s.neg.push({ id: id, stars: stars, date: date, fresh: date >= fresh, text: String(r.text || '').replace(/\s+/g, ' ').trim().slice(0, 300) });
  });
  Object.keys(stores).forEach(function (k) { stores[k].neg.sort(function (a, b) { return b.date.localeCompare(a.date); }); stores[k].neg = stores[k].neg.slice(0, 20); });

  // 每天記一筆各店星等（一列一天），用來算「跟一週前比」
  const snap = {}; Object.keys(stores).forEach(function (k) { snap[k] = [stores[k].rating, stores[k].reviews]; });
  withLock_(function () {
    const rows = Store.rows('ratings', true), mine = rows.filter(function (x) { return x.date === today; })[0];
    if (mine) Store.update('ratings', mine._row, { data: JSON.stringify(snap) }); else Store.append('ratings', { date: today, data: JSON.stringify(snap) });
    const old = Store.rows('ratings', true).filter(function (x) { return x.date < addDays_(today, -45); })[0];   // 一次清一列就夠（一天只多一列）
    if (old) Store.remove('ratings', old._row);
  });
  const base = Store.rows('ratings', true).filter(function (x) { return x.date < today && x.date >= addDays_(today, -REVIEW_NEW); })
    .sort(function (a, b) { return a.date.localeCompare(b.date); })[0];
  if (base) {
    const b = J_(base.data, {});
    Object.keys(stores).forEach(function (k) {
      if (!b[k]) return;
      stores[k].wk = Math.round((stores[k].rating - Number(b[k][0])) * 10) / 10; stores[k].wkNew = stores[k].reviews - Number(b[k][1]); stores[k].wkFrom = base.date;
    });
  }
  const parts = {}, keys = Object.keys(stores), at = nowStamp_();
  for (let i = 0; i < REVIEW_PARTS; i++) parts['ext:reviews:' + i] = {};
  keys.forEach(function (k, i) { parts['ext:reviews:' + (i % REVIEW_PARTS)][k] = stores[k]; });
  const put = { 'ext:reviews:at': at };
  Object.keys(parts).forEach(function (k) { put[k] = JSON.stringify(parts[k]); });
  CacheService.getScriptCache().putAll(put, 21600);   // 留 6 小時：監測那邊偶爾抓不到時，畫面先沿用上一份
  REVIEWS_ = null;
  return { stores: keys.length, neg: keys.reduce(function (a, k) { return a + stores[k].neg.length; }, 0), miss: miss, base: base ? base.date : '', at: at };
}

let REVIEWS_ = null;
/** 這次請求用的評論摘要（整包從快取拿一次）。沒有資料時回 null。 */
function reviewsAll_() {
  if (REVIEWS_) return REVIEWS_.at ? REVIEWS_ : null;
  const keys = ['ext:reviews:at']; for (let i = 0; i < REVIEW_PARTS; i++) keys.push('ext:reviews:' + i);
  let got = {};
  try { got = CacheService.getScriptCache().getAll(keys) || {}; } catch (e) { got = {}; }
  const stores = {};
  for (let i = 0; i < REVIEW_PARTS; i++) { const p = J_(got['ext:reviews:' + i], null); if (p) Object.keys(p).forEach(function (k) { stores[k] = p[k]; }); }
  const log = {};
  if (got['ext:reviews:at']) Store.rows('reviewlog').forEach(function (x) { log[x.id] = x; });
  REVIEWS_ = { at: got['ext:reviews:at'] || '', stores: stores, log: log };
  return REVIEWS_.at ? REVIEWS_ : null;
}
function reviewState_(all, id) { const x = all.log[id]; return x && REVIEW_STATUS.indexOf(x.status) >= 0 ? x.status : REVIEW_STATUS[0]; }
/** 門市卡片用：近 7 天新增、還沒人處理的負評數。 */
function reviewNewCount_(store) {
  const all = reviewsAll_(), s = all && all.stores[store];
  return s ? s.neg.filter(function (n) { return n.fresh && reviewState_(all, n.id) === REVIEW_STATUS[0]; }).length : 0;
}
/** 門市頁用。 */
function reviewStats_(me, store) {
  const all = reviewsAll_(), s = all && all.stores[store];
  if (!s) return null;
  const neg = s.neg.map(function (n) {
    const x = all.log[n.id] || {};
    return { id: n.id, stars: n.stars, date: n.date, fresh: n.fresh, text: n.text, status: reviewState_(all, n.id), note: x.note || '', by: x.by ? nameOf_(x.by) : '', at: String(x.at || '').slice(0, 10) };
  });
  return { rating: s.rating, reviews: s.reviews, wk: s.wk, wkNew: s.wkNew, wkFrom: s.wkFrom, at: all.at, days: REVIEW_DAYS, neg: neg,
    open: neg.filter(function (n) { return n.status !== '已處理'; }).length, statuses: REVIEW_STATUS, canEdit: isSupervisor_(me) || isDirector_(me) };
}
/** 督導／營運經理標記一則負評的處理狀況。 */
function reviewSet_(me, d) {
  if (!isSupervisor_(me) && !isDirector_(me)) fail_('沒有權限', 'forbidden');
  const store = str_(d.store, 60), id = str_(d.id, 120), status = str_(d.status, 10);
  assertStore_(me, store);
  if (REVIEW_STATUS.indexOf(status) < 0) fail_('處理狀況不正確');
  const all = reviewsAll_(), s = all && all.stores[store];
  if (!s || !s.neg.some(function (n) { return n.id === id; })) fail_('找不到這則評論，請重新整理');
  const patch = { store: store, status: status, note: str_(d.note, 300), by: me.account, at: nowStamp_() };
  withLock_(function () {
    const cur = Store.rows('reviewlog', true).filter(function (x) { return x.id === id; })[0];
    if (cur) Store.update('reviewlog', cur._row, patch); else Store.append('reviewlog', Object.assign({ id: id }, patch));
  });
  REVIEWS_ = null;
  audit_(me.account, 'review.set', store + ' ' + status);
  return { reviews: reviewStats_(me, store) };
}
/** 管理者從編輯器執行：立刻同步一次並列出對不到門市的名稱。 */
function checkReviews() {
  Store.reset();
  const r = syncReviews_();
  console.log(r ? '已同步 ' + r.stores + ' 間門市、近 ' + REVIEW_DAYS + ' 天負評 ' + r.neg + ' 則；一週前的比較基準：' + (r.base || '尚無（要累積幾天）') + (r.miss.length ? '\n對不到門市：' + r.miss.join('、') : '\n全部門市都對得上') : 'Google 評論已關閉（REVIEW_JSON_URL=off）');
}
