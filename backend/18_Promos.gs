/**
 * 門市活動時程：行事曆最上面那一列。跟個人行程分開存（promos 分頁），
 * 登入的每個人都看得到，也都可以新增、修改、刪除；誰最後改的會記下來。
 */
function promoView_(p) {
  return { id: p.id, title: p.title, start: p.start, end: p.end, scope: p.scope || '', note: p.note || '', by: nameOf_(p.updatedBy || p.createdBy), at: String(p.updatedAt || '').slice(0, 10) };
}
function promosIn_(from, to) {
  return Store.rows('promos').filter(function (p) { return p.start <= to && p.end >= from; }).map(promoView_)
    .sort(function (a, b) { return a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.title.localeCompare(b.title); });
}
function promoFields_(d) {
  const title = str_(d.title, 60);
  if (!title) fail_('請填寫活動名稱');
  if (!isDate_(d.start)) fail_('開始日期不正確');
  const end = isDate_(d.end) && d.end >= d.start ? d.end : d.start;
  if (diffDays_(d.start, end) > 180) fail_('活動期間最長 180 天');
  return { title: title, start: d.start, end: end, scope: str_(d.scope, 100), note: str_(d.note, 300) };
}
function promoAdd_(me, d) {
  const f = promoFields_(d), id = uid_('pm');
  withLock_(function () {
    Store.append('promos', Object.assign({ id: id, createdBy: me.account, updatedBy: me.account, updatedAt: nowStamp_() }, f));
  });
  audit_(me.account, 'promo.add', id + ' ' + f.title + ' ' + f.start);
  return { id: id };
}
function findPromo_(id) {
  const p = Store.rows('promos', true).filter(function (x) { return x.id === id; })[0];
  if (!p) fail_('找不到這個活動，可能已被刪除', 'not_found');
  return p;
}
function promoUpdate_(me, d) {
  const f = promoFields_(d), id = str_(d.id, 40);
  withLock_(function () { Store.update('promos', findPromo_(id)._row, Object.assign({ updatedBy: me.account, updatedAt: nowStamp_() }, f)); });
  audit_(me.account, 'promo.update', id + ' ' + f.title + ' ' + f.start);
  return {};
}
function promoDelete_(me, d) {
  const id = str_(d.id, 40);
  let p;
  withLock_(function () { p = findPromo_(id); Store.remove('promos', p._row); });
  audit_(me.account, 'promo.delete', id + ' ' + p.title + ' ' + p.start);
  return {};
}
