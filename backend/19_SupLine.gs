/**
 * 督導 LINE 對照 → 同步給修繕系統（修繕、物料異常系統在群組推播時用來 @ 該門市的督導）。
 * 來源：people 分頁的 lineId（同仁在「我的帳號」用綁定碼綁定的）＋門店資料表的督導文字（supName）。
 * 寫到修繕系統後台試算表的隱藏分頁 sup_line：supervisor（門店資料表上的督導文字）、lineId、name、updatedAt。
 * 綁定／解除綁定時自動同步；也可以在編輯器選 syncSupLine 手動執行一次。指令碼屬性 REPAIR_SHEET_ID 沒填就不做。
 */
function supLineSync_() {
  const id = prop_('REPAIR_SHEET_ID');
  if (!id) return { synced: 0, reason: '未設定 REPAIR_SHEET_ID' };
  Store.reset();
  const byAcc = {};
  Store.rows('people').forEach(function (p) { if (yes_(p.active) && p.lineId) byAcc[p.account] = p; });
  const seen = {}, rows = [], iso = new Date().toISOString();
  activeStores_().forEach(function (s) {
    const p = byAcc[s.supervisor], name = String(s.supName || (p && p.name) || '').trim();   // 沒接門店資料表時，用工作台上的姓名
    if (!name || !p || seen[name]) return;
    seen[name] = 1; rows.push([name, p.lineId, p.name, iso]);
  });
  const ss = SpreadsheetApp.openById(id);
  let sh = ss.getSheetByName('sup_line');
  if (!sh) { sh = ss.insertSheet('sup_line'); try { sh.hideSheet(); } catch (e) {} }
  sh.clearContents();
  sh.getRange(1, 1, 1, 4).setValues([['supervisor', 'lineId', 'name', 'updatedAt']]);
  if (rows.length) sh.getRange(2, 1, rows.length, 4).setValues(rows);
  return { synced: rows.length };
}
/** 綁定流程裡呼叫：同步失敗不能影響綁定本身。 */
function supLineSyncSafe_() { try { return supLineSync_(); } catch (e) { console.error('督導 LINE 對照同步失敗：' + e.message); return { synced: 0, reason: e.message }; } }
/** 在編輯器手動執行：把目前已綁定的督導同步給修繕系統，結果看執行紀錄。 */
function syncSupLine() {
  const r = supLineSync_();
  console.log('督導 LINE 對照已同步 ' + r.synced + ' 位' + (r.reason ? '（' + r.reason + '）' : ''));
  const rep = supLineReport_();
  console.log('已綁定：' + (rep.bound.join('、') || '（無）'));
  console.log('尚未綁定：' + (rep.unbound.join('、') || '（無）'));
  if (rep.noAccount.length) console.log('門店資料表的督導對不到工作台帳號：' + rep.noAccount.join('、'));
  return r;
}
/** 各督導（門店資料表上的寫法）是否已綁定 LINE；只回姓名，不含 LINE 識別碼。 */
function supLineReport_() {
  Store.reset();
  const has = {};
  Store.rows('people').forEach(function (p) { if (yes_(p.active) && p.lineId) has[p.account] = 1; });
  const seen = {}, out = { bound: [], unbound: [], noAccount: [] };
  activeStores_().forEach(function (s) {
    const name = String(s.supName || (s.supervisor ? nameOf_(s.supervisor) : '') || '').trim();
    if (!name || seen[name]) return;
    seen[name] = 1;
    (!s.supervisor ? out.noAccount : has[s.supervisor] ? out.bound : out.unbound).push(name);
  });
  return out;
}
