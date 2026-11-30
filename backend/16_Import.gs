/**
 * 把同仁原本寫在月行事曆試算表上的行程，一次匯入工作台的行程（只在需要時由管理者從編輯器執行）。
 * items：[{ who: 帳號, date: 'yyyy-MM-dd', text: 行事曆格子裡的一行字 }]
 * 判斷方式：
 *   - 「休1」「特休」→ 請假
 *   - 文字裡找得到門市 → 每間門市一筆「巡店」（有「內訓／考核／訓練」字樣的算「訓練」）
 *   - 找不到門市：有「會議／月會」→ 會議；有「行政／週報／月報／庶務／報銷／HQ／總公司」→ 內勤
 *   - 其餘（多半是上一行的補充說明，例如「營運視察」「with xxx」）略過，並列在結果裡
 * 已經有同一人、同一天、同類型、同地點的行程就不重複加。dry=true 只回報不寫入。
 */
function importSchedule_(items, dry, by) {
  const res = storeResolver_(), people = {}; Store.rows('people').forEach(function (p) { if (yes_(p.active)) people[p.account] = 1; });
  const STRIP = /(QSC稽核|營運視察|經營分析|新址開幕|跨年協助營運|協助營運|大種子考核|試營運|QSC|稽核|視察|開幕|支援|內訓|考核|訓練|營運|\d+月|[()（）])/g;
  const out = [], skipped = [], seen = {};
  Store.rows('events').forEach(function (e) { seen[[e.who, e.start, e.type, e.place].join('|')] = 1; });
  const add = function (it, type, place) {
    const k = [it.who, it.date, type, place].join('|');
    if (seen[k]) return;
    seen[k] = 1; out.push({ who: it.who, date: it.date, type: type, place: place });
  };
  (items || []).forEach(function (it) {
    const t = String(it.text || '').trim();
    if (!t || !people[it.who] || !isDate_(it.date)) { skipped.push((it.who || '?') + ' ' + (it.date || '?') + '：' + t + '（帳號或日期不對）'); return; }
    if (/^(休\d*|特休|補休|例休|年假|排休)$/.test(t)) return add(it, '請假', t);
    const stores = [];
    t.split(/[\/／、,，.．&＆|｜\s]+/).forEach(function (tok) {
      const c = tok.replace(STRIP, '').trim();
      if (c.length < 2 || /^[\x00-\x7f]+$/.test(c)) return;
      const m = res(c);
      if (m && stores.indexOf(m) < 0) stores.push(m);
    });
    if (stores.length) { const type = /內訓|訓練|考核|課程/.test(t) ? '訓練' : '巡店'; stores.forEach(function (s) { add(it, type, s); }); return; }
    if (/會議|月會/.test(t)) return add(it, '會議', cut_(t, 60));
    if (/行政|週報|周報|月報|庶務|報銷|HQ|總公司/i.test(t)) return add(it, '內勤', cut_(t, 60));
    skipped.push(it.who + ' ' + it.date.slice(5) + '：' + t);
  });
  if (!dry && out.length) {
    const now = nowStamp_();
    withLock_(function () { out.forEach(function (r) { Store.append('events', { id: uid_('E'), who: r.who, start: r.date, end: r.date, type: r.type, place: r.place, todoId: '', createdBy: by || 'import', updatedAt: now }); }); });
    audit_(by || 'import', 'events.import', out.length + ' 筆');
  }
  return { added: out.length, events: out, skipped: skipped };
}
