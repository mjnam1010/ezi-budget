/**
 * Ezi 가계부 — Google Apps Script 백엔드
 * ------------------------------------------------------------
 * 구글 시트 4개 탭(거래내역 / 고정지출 / 통장쪼개기 / 설정)을 읽고 쓰는 웹 앱입니다.
 *
 * 설치
 *  1) 가계부로 쓸 구글 시트에서 [확장 프로그램 → Apps Script]를 엽니다.
 *  2) 이 파일 내용을 전부 붙여 넣고 저장합니다.
 *  3) 편집기에서 setup()을 한 번 실행해 4개 탭과 헤더를 만듭니다. (탭이 이미 있으면 그대로 둡니다)
 *  4) [배포 → 새 배포] → 유형 '웹 앱', 실행 계정 '나', 액세스 '모든 사용자'로 배포합니다.
 *  5) 나온 웹 앱 URL(.../exec)을 가계부 앱의 [설정 → 구글 시트 연동]에 붙여 넣습니다.
 *
 * 이 파일에는 시트 ID나 금액이 들어 있지 않습니다. 시트는 getActiveSpreadsheet()로
 * 스크립트가 붙은 시트를 그대로 사용합니다.
 */

var TZ = 'Asia/Seoul';

var TAB_NAME = {
  tx: '거래내역',
  fixed: '고정지출',
  accounts: '통장쪼개기',
  settings: '설정'
};

var HEADERS = {
  tx: ['ID', '날짜', '구분', '카테고리', '내용', '금액', '결제수단', '사용자', '메모'],
  fixed: ['ID', '항목명', '금액', '결제일', '결제수단', '담당', '이번달체크', '비고'],
  accounts: ['통장명', '역할', '비율(%)', '목표금액', '이체완료', '메모'],
  settings: ['키', '값']
};

/* ───────────────────────── 진입점 ───────────────────────── */

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    if (params.action === 'ping') {
      return json_({ ok: true, data: { pong: true, time: new Date().toISOString() } });
    }
    return json_({ ok: true, data: readAll_() });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var body = parseBody_(e);
    var action = body.action || '';
    var data;

    lock.waitLock(20000);

    switch (action) {
      case 'replaceAll':
        replaceAll_(body);
        data = { replaced: true };
        break;
      case 'addTx':
        data = { transaction: addTx_(body.transaction || body.tx || {}) };
        break;
      case 'deleteTx':
        data = { deleted: deleteTx_(body.id) };
        break;
      case 'addFixed':
        data = { fixed: addFixed_(body.fixed || {}) };
        break;
      case 'updateFixed':
        data = { updated: updateFixed_(body.fixed || {}) };
        break;
      case 'deleteFixed':
        data = { deleted: deleteFixed_(body.id) };
        break;
      case 'setFixedChecked':
        data = { updated: setFixedChecked_(body.id, !!body.checked) };
        break;
      case 'saveAccounts':
        writeAccounts_(body.accounts || []);
        data = { saved: true };
        break;
      case 'saveSettings':
        writeSettings_(body.settings || {});
        data = { saved: true };
        break;
      default:
        return json_({ ok: false, error: '알 수 없는 action: ' + action });
    }

    return json_({ ok: true, data: data });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}

/** 편집기에서 한 번 실행: 4개 탭·헤더·서식을 준비합니다. */
function setup() {
  Object.keys(TAB_NAME).forEach(function (key) {
    var sh = ensureSheet_(key);
    formatHeader_(sh, key);
  });
  return '준비 완료: ' + Object.keys(TAB_NAME).map(function (k) { return TAB_NAME[k]; }).join(', ');
}

/* ───────────────────────── 읽기 ───────────────────────── */

function readAll_() {
  return {
    transactions: readTx_(),
    fixed: readFixed_(),
    accounts: readAccounts_(),
    settings: readSettings_(),
    timezone: TZ,
    syncedAt: new Date().toISOString()
  };
}

function readTx_() {
  var rows = readRows_('tx');
  return rows.map(function (r) {
    return {
      id: str_(r[0]) || '',
      date: toDateStr_(r[1]),
      kind: str_(r[2]) === '수입' ? '수입' : '지출',
      category: str_(r[3]),
      title: str_(r[4]),
      amount: num_(r[5]),
      method: str_(r[6]),
      user: str_(r[7]),
      memo: str_(r[8])
    };
  }).filter(function (t) { return t.date && t.amount; });
}

function readFixed_() {
  var rows = readRows_('fixed');
  return rows.map(function (r) {
    return {
      id: str_(r[0]) || '',
      name: str_(r[1]),
      amount: num_(r[2]),
      day: num_(r[3]) || null,
      method: str_(r[4]),
      owner: str_(r[5]) || '공용',
      checked: bool_(r[6]),
      note: str_(r[7])
    };
  }).filter(function (f) { return f.name; });
}

function readAccounts_() {
  var rows = readRows_('accounts');
  return rows.map(function (r) {
    return {
      name: str_(r[0]),
      role: str_(r[1]),
      ratio: num_(r[2]),
      target: num_(r[3]),
      done: bool_(r[4]),
      memo: str_(r[5])
    };
  }).filter(function (a) { return a.name; });
}

function readSettings_() {
  var rows = readRows_('settings');
  var map = {};
  rows.forEach(function (r) {
    var k = str_(r[0]);
    if (k) map[k] = r[1];
  });

  function split(v) {
    return str_(v).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  }

  return {
    salary: num_(map['월급기준액']),
    users: split(map['공용라벨']).length ? split(map['공용라벨']) : ['사용자1', '사용자2'],
    methods: split(map['결제수단']),
    month: str_(map['기준월']),
    raw: map
  };
}

/** 헤더 다음 행부터 값만 읽습니다. */
function readRows_(key) {
  var sh = ensureSheet_(key);
  var lastRow = sh.getLastRow();
  var width = HEADERS[key].length;
  if (lastRow < 2) return [];
  return sh.getRange(2, 1, lastRow - 1, width).getValues().filter(function (row) {
    return row.some(function (v) { return String(v).trim() !== ''; });
  });
}

/* ───────────────────────── 쓰기 ───────────────────────── */

function replaceAll_(body) {
  writeTx_(body.transactions || []);
  writeFixed_(body.fixed || []);
  writeAccounts_(body.accounts || []);
  writeSettings_(body.settings || {});
}

function writeTx_(list) {
  var sh = ensureSheet_('tx');
  clearData_(sh, HEADERS.tx.length);
  if (!list.length) return;
  var values = list.map(function (t) {
    return [t.id || newId_('TX'), t.date || '', t.kind === '수입' ? '수입' : '지출',
      t.category || '', t.title || '', num_(t.amount), t.method || '', t.user || '', t.memo || ''];
  });
  sh.getRange(2, 1, values.length, HEADERS.tx.length).setValues(values);
  sh.getRange(2, 6, values.length, 1).setNumberFormat('#,##0');
  sh.getRange(2, 2, values.length, 1).setNumberFormat('@'); // 날짜를 문자열로 유지
}

function writeFixed_(list) {
  var sh = ensureSheet_('fixed');
  clearData_(sh, HEADERS.fixed.length);
  if (!list.length) return;
  var values = list.map(function (f) {
    return [f.id || newId_('FIX'), f.name || '', num_(f.amount), f.day || '', f.method || '',
      f.owner || '공용', f.checked === true, f.note || ''];
  });
  sh.getRange(2, 1, values.length, HEADERS.fixed.length).setValues(values);
  sh.getRange(2, 3, values.length, 1).setNumberFormat('#,##0');
}

function writeAccounts_(list) {
  var sh = ensureSheet_('accounts');
  clearData_(sh, HEADERS.accounts.length);
  if (!list || !list.length) return;
  var values = list.map(function (a) {
    return [a.name || '', a.role || '', num_(a.ratio), num_(a.target), a.done === true, a.memo || ''];
  });
  sh.getRange(2, 1, values.length, HEADERS.accounts.length).setValues(values);
  sh.getRange(2, 3, values.length, 2).setNumberFormat('0.##');
}

function writeSettings_(s) {
  var sh = ensureSheet_('settings');
  clearData_(sh, HEADERS.settings.length);
  var rows = [
    ['월급기준액', num_(s.salary)],
    ['공용라벨', Array.isArray(s.users) ? s.users.join(',') : str_(s.users)],
    ['결제수단', Array.isArray(s.methods) ? s.methods.join(',') : str_(s.methods)],
    ['기준월', s.month || '']
  ];
  sh.getRange(2, 1, rows.length, 2).setValues(rows);
  sh.getRange('B2').setNumberFormat('#,##0');
}

function addTx_(t) {
  var sh = ensureSheet_('tx');
  var id = t.id || newId_('TX');
  var row = [id, t.date || todayStr_(), t.kind === '수입' ? '수입' : '지출',
    t.category || '', t.title || '', num_(t.amount), t.method || '', t.user || '', t.memo || ''];
  sh.appendRow(row);
  sh.getRange(sh.getLastRow(), 2).setNumberFormat('@');
  sh.getRange(sh.getLastRow(), 6).setNumberFormat('#,##0');
  return { id: id, date: row[1], kind: row[2], category: row[3], title: row[4], amount: row[5], method: row[6], user: row[7], memo: row[8] };
}

function deleteTx_(id) {
  if (!id) throw new Error('id가 없습니다.');
  var sh = ensureSheet_('tx');
  var last = sh.getLastRow();
  if (last < 2) return false;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === String(id).trim()) {
      sh.deleteRow(i + 2);
      return true;
    }
  }
  return false;
}

function addFixed_(f) {
  var sh = ensureSheet_('fixed');
  var id = f.id || newId_('FIX');
  sh.appendRow([id, f.name || '', num_(f.amount), f.day || '', f.method || '', f.owner || '공용', f.checked === true, f.note || '']);
  sh.getRange(sh.getLastRow(), 3).setNumberFormat('#,##0');
  return { id: id };
}

function updateFixed_(f) {
  var at = findRowById_(ensureSheet_('fixed'), f.id);
  if (!at) throw new Error('고정지출을 찾지 못했습니다: ' + f.id);
  var sh = ensureSheet_('fixed');
  sh.getRange(at, 1, 1, HEADERS.fixed.length).setValues([[
    f.id, f.name || '', num_(f.amount), f.day || '', f.method || '', f.owner || '공용',
    f.checked === true, f.note || ''
  ]]);
  sh.getRange(at, 3).setNumberFormat('#,##0');
  return true;
}

function deleteFixed_(id) {
  var at = findRowById_(ensureSheet_('fixed'), id);
  if (!at) return false;
  ensureSheet_('fixed').deleteRow(at);
  return true;
}

function setFixedChecked_(id, checked) {
  var at = findRowById_(ensureSheet_('fixed'), id);
  if (!at) throw new Error('고정지출을 찾지 못했습니다: ' + id);
  ensureSheet_('fixed').getRange(at, 7).setValue(!!checked);
  return true;
}

/* ───────────────────────── 도우미 ───────────────────────── */

function parseBody_(e) {
  if (!e || !e.postData || !e.postData.contents) throw new Error('요청 본문이 비어 있습니다.');
  var raw = e.postData.contents;
  try {
    return JSON.parse(raw);
  } catch (ignore) {
    // form 인코딩으로 온 경우
    var out = {};
    String(raw).split('&').forEach(function (pair) {
      var kv = pair.split('=');
      if (kv[0]) out[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || '');
    });
    if (!Object.keys(out).length) throw new Error('JSON 본문을 해석하지 못했습니다.');
    return out;
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function ss_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function ensureSheet_(key) {
  var name = TAB_NAME[key];
  var sh = ss_().getSheetByName(name);
  if (!sh) {
    sh = ss_().insertSheet(name);
  }
  var needHeader = sh.getLastRow() === 0 || String(sh.getRange(1, 1).getValue()).trim() === '';
  if (needHeader) formatHeader_(sh, key);
  return sh;
}

function formatHeader_(sh, key) {
  var headers = HEADERS[key];
  sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  sh.getRange(1, 1, 1, headers.length)
    .setFontWeight('bold')
    .setBackground('#eef3ff')
    .setFontColor('#1a2b4a')
    .setVerticalAlignment('middle');
  sh.setFrozenRows(1);
}

function clearData_(sh, width) {
  var last = sh.getLastRow();
  if (last >= 2) sh.getRange(2, 1, last - 1, Math.max(width, sh.getLastColumn())).clearContent();
}

function findRowById_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2 || !id) return 0;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === String(id).trim()) return i + 2;
  }
  return 0;
}

function str_(v) {
  return v == null ? '' : String(v).trim();
}

function num_(v) {
  if (v == null || v === '') return 0;
  var n = Number(String(v).replace(/[^0-9.\-]/g, ''));
  return isFinite(n) ? n : 0;
}

function bool_(v) {
  if (v === true) return true;
  if (v === false || v == null || v === '') return false;
  return /^(true|y|yes|o|1|체크|완료)$/i.test(String(v).trim());
}

function toDateStr_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  var s = str_(v);
  var m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (m) return m[1] + '-' + pad_(Number(m[2])) + '-' + pad_(Number(m[3]));
  return s;
}

function todayStr_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
}

function pad_(n) {
  return (n < 10 ? '0' : '') + n;
}

function newId_(prefix) {
  return prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
