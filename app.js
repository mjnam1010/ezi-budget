/* Ezi 가계부 — 부부 공용 가계부 SPA
 * 모든 데이터는 이 브라우저의 localStorage에 저장됩니다.
 * 구글 시트 연동은 설정에서 사용자가 직접 넣은 Apps Script 웹 앱 URL로만 이뤄집니다.
 */
(function () {
  'use strict';

  /* ───────────────────────── 상수 ───────────────────────── */
  var STORE_KEY = 'ezi.budget.v1';
  // 결제수단·사용자 이름의 실제 값은 시트의 '설정' 탭이나 앱 설정에서 옵니다.
  // 이 저장소는 공개되므로 기본값에 실제 카드명·이름을 넣지 않습니다.
  var DEFAULT_METHODS = ['체크카드', '신용카드', '현금·계좌', '기타'];
  var DEFAULT_ACCOUNTS = [
    { name: '고정지출 통장', role: '공과금·구독·보험·주거비', ratio: 35, target: 0, doneMonth: '', memo: '매달 자동이체용' },
    { name: '생활비 통장', role: '식비·교통·마트·부부 공용 지출', ratio: 30, target: 0, doneMonth: '', memo: '체크·신용카드 연결' },
    { name: '저축·투자 통장', role: '청약·적금·ETF·예금', ratio: 25, target: 0, doneMonth: '', memo: '선저축 후지출' },
    { name: '비상금 통장', role: '경조사·병원·예비비', ratio: 10, target: 0, doneMonth: '', memo: '파킹통장(CMA) 권장' }
  ];
  var CATEGORIES = {
    '지출': ['식비', '카페·간식', '교통', '주거·공과금', '통신', '구독', '쇼핑', '의료', '교육', '문화·여가', '경조사', '저축·투자', '기타'],
    '수입': ['급여', '상여', '부수입', '이자·배당', '기타']
  };
  var PALETTE = ['#2f6feb', '#12a59b', '#f4a259', '#e0483e', '#8e6bd8', '#5c6b7a', '#d9a53b', '#3fa3d9'];

  /* ───────────────────────── 상태 ───────────────────────── */
  var state = {
    tx: [],
    fixed: [],
    accounts: DEFAULT_ACCOUNTS.slice(),
    settings: { salary: 0, users: ['나', '배우자'], methods: DEFAULT_METHODS.slice(), sheetUrl: '', lastSync: null, lastPull: null }
  };

  var ui = {
    view: 'dashboard',
    user: 'all',
    month: monthOf(todayStr()),
    editingTx: null,
    editingFx: null
  };

  /* ───────────────────────── 유틸 ───────────────────────── */
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function monthOf(dateStr) { return String(dateStr || '').slice(0, 7); }
  function currentMonth() { return monthOf(todayStr()); }
  function monthLabel(m) {
    var p = String(m).split('-');
    return p[0] + '년 ' + Number(p[1]) + '월';
  }
  function shiftMonth(m, delta) {
    var p = String(m).split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1 + delta, 1);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }
  function num(v) {
    var n = Number(String(v == null ? '' : v).replace(/[^0-9.-]/g, ''));
    return isFinite(n) ? n : 0;
  }
  function won(n) { return num(n).toLocaleString('ko-KR') + '원'; }
  function comma(n) { return num(n).toLocaleString('ko-KR'); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uid(prefix) {
    return prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function weekday(dateStr) {
    var p = String(dateStr).split('-');
    if (p.length !== 3) return '';
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return ['일', '월', '화', '수', '목', '금', '토'][d.getDay()] || '';
  }
  function monthDay(dateStr) {
    var p = String(dateStr).split('-');
    return p.length === 3 ? Number(p[1]) + '.' + p[2] : dateStr;
  }
  function toast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('show'); }, 1900);
  }
  function $(id) { return document.getElementById(id); }

  /* ───────────────────────── 저장 ───────────────────────── */
  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      var d = JSON.parse(raw);
      if (Array.isArray(d.tx)) state.tx = d.tx.map(normalizeTx);
      if (Array.isArray(d.fixed)) state.fixed = d.fixed.map(normalizeFixed);
      if (Array.isArray(d.accounts) && d.accounts.length) state.accounts = d.accounts.map(normalizeAccount);
      if (d.settings && typeof d.settings === 'object') {
        state.settings.salary = num(d.settings.salary);
        if (Array.isArray(d.settings.users) && d.settings.users.length === 2) state.settings.users = d.settings.users.map(String);
        if (Array.isArray(d.settings.methods) && d.settings.methods.length) state.settings.methods = d.settings.methods.map(String);
        state.settings.sheetUrl = typeof d.settings.sheetUrl === 'string' ? d.settings.sheetUrl : '';
        state.settings.lastSync = d.settings.lastSync || null;
        state.settings.lastPull = d.settings.lastPull || null;
      }
    } catch (e) {
      console.warn('저장된 데이터를 읽지 못했습니다.', e);
    }
  }
  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) {
      toast('저장 공간을 쓸 수 없어요. 사파리 일반 창에서 열어 주세요.');
    }
  }
  function normalizeTx(t) {
    return {
      id: t.id || uid('TX'),
      date: /^\d{4}-\d{2}-\d{2}$/.test(t.date) ? t.date : todayStr(),
      kind: t.kind === '수입' ? '수입' : '지출',
      category: t.category || '',
      title: t.title || '',
      amount: Math.abs(num(t.amount)),
      method: t.method || '기타',
      user: t.user || state.settings.users[0] || '나',
      memo: t.memo || ''
    };
  }
  function normalizeFixed(f) {
    return {
      id: f.id || uid('FIX'),
      name: f.name || '',
      amount: Math.abs(num(f.amount)),
      day: num(f.day) || null,
      method: f.method || '기타',
      owner: f.owner || '공용',
      checkedMonth: f.checkedMonth || '',
      note: f.note || ''
    };
  }
  function normalizeAccount(a) {
    return {
      name: a.name || '통장',
      role: a.role || '',
      ratio: num(a.ratio),
      target: num(a.target),
      doneMonth: a.doneMonth || '',
      memo: a.memo || ''
    };
  }

  /* ───────────────────────── 계산 ───────────────────────── */
  function txInMonth(month) {
    return state.tx.filter(function (t) { return monthOf(t.date) === month; });
  }
  function filterUser(list) {
    if (ui.user === 'all') return list;
    return list.filter(function (t) { return t.user === ui.user; });
  }
  function sums(list) {
    var income = 0, expense = 0;
    list.forEach(function (t) {
      if (t.kind === '수입') income += t.amount;
      else expense += t.amount;
    });
    return { income: income, expense: expense, net: income - expense };
  }
  function byMethod(list) {
    var map = {}, order = [];
    list.forEach(function (t) {
      if (t.kind !== '지출') return;
      var k = t.method || '기타';
      if (!map[k]) { map[k] = 0; order.push(k); }
      map[k] += t.amount;
    });
    return order.map(function (k) { return { label: k, value: map[k] }; })
      .sort(function (a, b) { return b.value - a.value; });
  }
  function fixedTotals() {
    var total = 0, paid = 0;
    state.fixed.forEach(function (f) {
      total += f.amount;
      if (f.checkedMonth === ui.month) paid += f.amount;
    });
    return { total: total, paid: paid, left: total - paid };
  }
  function salaryBase() {
    return state.settings.salary || 0;
  }

  /* ───────────────────────── 렌더: 공통 ───────────────────────── */
  function renderUserFilter() {
    var el = $('user-filter');
    var opts = [{ key: 'all', label: '전체' }].concat(state.settings.users.map(function (u) {
      return { key: u, label: u };
    }));
    el.innerHTML = opts.map(function (o) {
      return '<button type="button" role="tab" aria-selected="' + (ui.user === o.key) +
        '" class="' + (ui.user === o.key ? 'on' : '') + '" data-user="' + esc(o.key) + '">' + esc(o.label) + '</button>';
    }).join('');
  }
  function renderMonth() {
    $('month-label').textContent = monthLabel(ui.month);
  }
  function renderSyncState() {
    updateLinkState();
  }
  function isScriptUrl(u) {
    return /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_\-]+\/exec/.test(String(u || '').trim());
  }
  function updateLinkState() {
    var v = (state.settings.sheetUrl || '').trim();
    var ok = isScriptUrl(v);
    var stamp = todayStr().slice(5).replace('-', '.');
    $('sync-dot').className = 'dot ' + (ok ? 'on' : (v ? 'warn' : 'off'));
    $('sync-label').textContent = ok ? ('LIVE · ' + stamp) : (v ? '주소 확인' : ('LOCAL · ' + stamp));
    $('sync-state').classList.toggle('live', ok);
    $('link-badge').textContent = ok ? '연결됨' : (v ? '주소 확인' : '미연결');
    $('link-badge').className = 'badge' + (ok ? ' on' : (v ? ' warn' : ''));
  }
  function renderNav() {
    document.querySelectorAll('.nav-btn').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-view') === ui.view);
    });
    document.querySelectorAll('.view').forEach(function (v) {
      v.hidden = v.getAttribute('data-view') !== ui.view;
    });
  }

  /* ───────────────────────── 렌더: 대시보드 ───────────────────────── */
  // 요약 스트립용 짧은 금액: 123만원, 1.2억원, 48,500원
  function wonShort(n) {
    var v = num(n);
    var sign = v < 0 ? '-' : '';
    var a = Math.abs(v);
    if (a >= 100000000) {
      var eok = a / 100000000;
      return sign + (eok >= 10 ? Math.round(eok) : Math.round(eok * 10) / 10) + '억원';
    }
    if (a >= 10000) {
      var man = a / 10000;
      return sign + (man >= 100 ? Math.round(man) : Math.round(man * 10) / 10) + '만원';
    }
    return sign + a.toLocaleString('ko-KR') + '원';
  }

  var METHOD_COLORS = ['#6FA9DD', '#C98BA4', '#7FBF9F', '#E0B970', '#9C8FD0'];
  var BANK_COLORS = ['#6FA9DD', '#E0B970', '#7FBF9F', '#C98BA4'];

  function renderDashboard() {
    var monthList = filterUser(txInMonth(ui.month));
    var s = sums(monthList);
    var ft = fixedTotals();

    $('sum-income').textContent = wonShort(s.income);
    $('sum-expense').textContent = wonShort(s.expense);
    $('sum-net').textContent = wonShort(s.net);
    $('sum-net').className = 'sv net ' + (s.net < 0 ? 'neg' : 'pos');
    $('dash-fixed-left').textContent = wonShort(ft.left);

    renderHeroBubble(s);
    renderSpendSummary();
    renderExpenseCard(monthList, s);
    renderMethodCard(monthList);
    renderUserCard();
    renderBankCard();
    $('recent-list').innerHTML = recentHTML(monthList);
  }

  // 캐릭터 말풍선: 이번 달 실제 숫자로 문구를 만듭니다.
  function renderHeroBubble(s) {
    var leftCount = state.fixed.filter(function (f) { return f.checkedMonth !== ui.month; }).length;
    var nothing = !state.tx.length && !state.fixed.length;
    var html;
    if (nothing) {
      html = '이번 달 기록이 아직 없어요. <b>첫 지출</b>을 남겨 볼까요?';
    } else if (s.net < 0) {
      html = '이번 달은 수입보다 <b class="neg">' + won(-s.net) + '</b> 더 썼어요. ' +
        (leftCount ? '고정지출 <b>' + leftCount + '건</b> 남았어요!' : '고정지출은 다 챙겼어요.');
    } else if (!s.income && !s.expense) {
      html = '이번 달 지출 기록이 비어 있어요. ' +
        (leftCount ? '고정지출 <b>' + leftCount + '건</b> 남았어요!' : '고정지출은 모두 챙겼어요.');
    } else {
      html = '이번 달 잔액 <b>' + won(s.net) + '</b>, ' +
        (leftCount ? '고정지출 <b>' + leftCount + '건</b> 남았어요!' : '고정지출은 모두 챙겼어요!');
    }
    $('hero-text').innerHTML = html;
  }

  /* 월 통합 지출: 사용자 필터와 상관없이 두 사람 지출을 합쳐서 봅니다. */
  var CAT_COLORS = ['#6FA9DD', '#C98BA4', '#7FBF9F', '#E0B970', '#9C8FD0', '#D98E73', '#8FB6C9', '#B9A57F'];

  function catColor(name) {
    var i = CATEGORIES['지출'].indexOf(name);
    if (i >= 0) return CAT_COLORS[i % CAT_COLORS.length];
    var h = 0;
    String(name).split('').forEach(function (c) { h = (h * 31 + c.charCodeAt(0)) % 997; });
    return CAT_COLORS[h % CAT_COLORS.length];
  }

  function renderSpendSummary() {
    var monthName = Number(String(ui.month).split('-')[1]) + '월';
    $('spend-title').textContent = monthName + ' 통합 지출';
    $('spend-note').textContent = state.settings.users.join(' · ') + ' 합산';

    var exps = txInMonth(ui.month).filter(function (t) { return t.kind === '지출'; });
    var total = exps.reduce(function (a, t) { return a + t.amount; }, 0);
    $('spend-chip').textContent = exps.length + '건';
    $('spend-total').textContent = won(total);

    var bar = $('spend-bar');
    var list = $('spend-list');
    var empty = $('spend-empty');

    if (!total) {
      bar.innerHTML = '';
      bar.hidden = true;
      list.innerHTML = '';
      list.hidden = true;
      empty.hidden = false;
      return;
    }
    bar.hidden = false;
    list.hidden = false;
    empty.hidden = true;

    var map = {}, order = [];
    exps.forEach(function (t) {
      var k = t.category || '기타';
      if (!map[k]) { map[k] = { value: 0, count: 0 }; order.push(k); }
      map[k].value += t.amount;
      map[k].count += 1;
    });
    var rows = order.map(function (k) { return { label: k, value: map[k].value, count: map[k].count }; })
      .sort(function (a, b) { return b.value - a.value; });

    bar.innerHTML = rows.map(function (r) {
      return '<i style="flex:' + Math.max(1, r.value) + ' 1 0%;background:' + catColor(r.label) + '"></i>';
    }).join('');

    list.innerHTML = rows.map(function (r) {
      var share = total ? r.value / total * 100 : 0;
      var pctLabel = share > 0 && share < 1 ? '1% 미만' : Math.round(share) + '%';
      var color = catColor(r.label);
      return '<li class="sp-row">' +
        '<span class="sp-dot" style="background:' + color + '"></span>' +
        '<span class="sp-name">' + esc(r.label) + '</span>' +
        '<span class="sp-count">' + r.count + '건</span>' +
        '<span class="sp-extra"></span>' +
        '<span class="sp-amt">' + won(r.value) + '</span>' +
        '<span class="sp-pct">' + pctLabel + '</span>' +
        '<span class="sp-track"><i style="width:' + Math.max(2, Math.round(share)) + '%;background:' + color + '"></i></span>' +
        '</li>';
    }).join('');
  }

  function renderExpenseCard(list, s) {
    var exps = list.filter(function (t) { return t.kind === '지출'; });
    $('card-expense-chip').textContent = exps.length + '건';
    var body = $('card-expense');
    if (!exps.length) {
      body.innerHTML = '<p class="mcard-empty">이번 달 지출이 아직 없어요.<br>첫 기록을 남겨 볼까요?</p>';
      return;
    }
    var recent = exps.slice().sort(function (a, b) {
      return a.date === b.date ? String(b.id).localeCompare(String(a.id)) : (a.date < b.date ? 1 : -1);
    })[0];
    var catMap = {}, catTop = '기타', catVal = 0;
    exps.forEach(function (t) {
      var k = t.category || '기타';
      catMap[k] = (catMap[k] || 0) + t.amount;
      if (catMap[k] > catVal) { catVal = catMap[k]; catTop = k; }
    });
    var pct = s.expense ? Math.round(catVal / s.expense * 100) : 0;
    body.innerHTML =
      '<strong class="mbig">' + comma(s.expense) + '<span class="u">원</span></strong>' +
      '<div class="mline"><span class="n">최근 · ' + esc(recent.title || recent.category) + '</span>' +
      '<span class="v">' + comma(recent.amount) + '원</span></div>' +
      '<div class="mline"><span class="n">최다 · ' + esc(catTop) + '</span><span class="pct">' + pct + '%</span></div>';
  }

  function renderMethodCard(list) {
    var methods = byMethod(list);
    var total = methods.reduce(function (a, m) { return a + m.value; }, 0);
    $('card-method-chip').textContent = methods.length + '개';
    var body = $('card-method');
    if (!total) {
      body.innerHTML = '<p class="mcard-empty">결제수단별 지출이<br>여기에 모여요.</p>';
      return;
    }
    var top = methods[0];
    var bar = '<div class="mbar">' + methods.slice(0, 4).map(function (m, i) {
      return '<i style="flex:' + m.value + ' 1 0%;background:' + METHOD_COLORS[i % METHOD_COLORS.length] + '"></i>';
    }).join('') + '</div>';
    var rows = methods.slice(0, 2).map(function (m) {
      return '<div class="mline"><span class="n">' + esc(m.label) + '</span>' +
        '<span class="v">' + Math.round(m.value / total * 100) + '%</span></div>';
    }).join('');
    body.innerHTML =
      '<strong class="mbig">' + esc(top.label) + '</strong>' +
      '<div class="msub">' + comma(top.value) + '원 · ' + Math.round(top.value / total * 100) + '%</div>' +
      bar + rows;
  }

  function renderUserCard() {
    var byUser = {}, order = state.settings.users.slice();
    order.forEach(function (u) { byUser[u] = 0; });
    txInMonth(ui.month).forEach(function (t) {
      if (t.kind !== '지출') return;
      if (byUser[t.user] == null) { byUser[t.user] = 0; order.push(t.user); }
      byUser[t.user] += t.amount;
    });
    $('card-user-title').textContent = state.settings.users.join(' · ');
    $('card-user-chip').textContent = ui.user === 'all' ? '이번 달' : ui.user;
    var body = $('card-user');
    var entries = order.map(function (u) { return { user: u, value: byUser[u] || 0 }; })
      .sort(function (a, b) { return b.value - a.value; });
    var total = entries.reduce(function (a, e) { return a + e.value; }, 0);
    if (!total) {
      body.innerHTML = '<p class="mcard-empty">두 사람의 지출을<br>나란히 보여 드려요.</p>';
      return;
    }
    var top = entries[0];
    var bar = '<div class="mbar">' + entries.map(function (e, i) {
      return '<i style="flex:' + Math.max(1, e.value) + ' 1 0%;background:' + (i === 0 ? '#6FA9DD' : '#C98BA4') + '"></i>';
    }).join('') + '</div>';
    var rows = entries.slice(0, 2).map(function (e, i) {
      return '<div class="mline"><span class="uvatar' + (i ? ' alt' : '') + '">' + esc(e.user.slice(0, 1)) + '</span>' +
        '<span class="n">' + esc(e.user) + '</span>' +
        '<span class="v">' + comma(e.value) + '</span></div>';
    }).join('');
    body.innerHTML =
      '<strong class="mbig">' + esc(top.user) + '</strong>' +
      '<div class="msub">이번 달 지출 1위 · ' + Math.round(top.value / total * 100) + '%</div>' +
      bar + rows;
  }

  function renderBankCard() {
    var base = salaryBase();
    var amounts = bankAmounts();
    var ratioSum = state.accounts.reduce(function (s, a) { return s + num(a.ratio); }, 0);
    var allocSum = amounts.reduce(function (s, v) { return s + v; }, 0);
    var done = state.accounts.filter(function (a) { return a.doneMonth === ui.month; }).length;
    $('card-bank-chip').textContent = done + '/' + state.accounts.length;
    var body = $('card-bank');
    if (!base) {
      body.innerHTML = '<p class="mcard-empty">월급을 넣으면 통장별로<br>자동으로 나눠 드려요.</p>';
      return;
    }
    var bar = '<div class="mbar">' + state.accounts.map(function (a, i) {
      return '<i style="flex:' + Math.max(0.01, num(a.ratio)) + ' 1 0%;background:' + BANK_COLORS[i % BANK_COLORS.length] + '"></i>';
    }).join('') + '</div>';
    var rows = state.accounts.slice(0, 2).map(function (a) {
      return '<div class="mline"><span class="n">' + esc(a.name) + '</span>' +
        '<span class="v">' + num(a.ratio) + '%</span></div>';
    }).join('');
    body.innerHTML =
      '<strong class="mbig">' + comma(allocSum) + '<span class="u">원</span></strong>' +
      '<div class="msub">월급의 ' + ratioSum + '% 배분</div>' +
      bar + rows;
  }

  function recentHTML(list) {
    var sorted = list.slice().sort(function (a, b) {
      return a.date === b.date ? String(b.id).localeCompare(String(a.id)) : (a.date < b.date ? 1 : -1);
    }).slice(0, 5);
    if (!sorted.length) return '<li><p class="empty">내역 탭에서 첫 기록을 남겨 보세요.</p></li>';
    return sorted.map(txRowHTML).join('');
  }

  function txRowHTML(t) {
    var isIn = t.kind === '수입';
    var sub = [monthDay(t.date) + ' (' + weekday(t.date) + ')', t.category, t.method, t.user];
    if (t.memo) sub.push(t.memo);
    return '<li class="tx-row" data-id="' + esc(t.id) + '">' +
      '<span class="tx-icon' + (isIn ? ' in' : '') + '">' + esc((t.category || t.kind).slice(0, 1)) + '</span>' +
      '<div class="tx-main"><div class="tx-title">' + esc(t.title || t.category || '내역') + '</div>' +
      '<div class="tx-sub">' + esc(sub.filter(Boolean).join(' · ')) + '</div></div>' +
      '<span class="tx-amt' + (isIn ? ' in' : '') + '">' + (isIn ? '+' : '−') + comma(t.amount) + '</span>' +
      '<button type="button" class="tx-del" data-del-tx="' + esc(t.id) + '" aria-label="삭제">×</button>' +
      '</li>';
  }

  /* ───────────────────────── 렌더: 내역 ───────────────────────── */
  function renderList() {
    var list = filterUser(txInMonth(ui.month)).slice().sort(function (a, b) {
      return a.date === b.date ? String(b.id).localeCompare(String(a.id)) : (a.date < b.date ? 1 : -1);
    });
    $('list-count').textContent = list.length ? list.length + '건' : '';
    $('tx-list').innerHTML = list.map(txRowHTML).join('');
    $('tx-empty').hidden = list.length > 0;
  }

  function renderFormOptions() {
    var cat = $('category-list');
    var cats = CATEGORIES['지출'].concat(CATEGORIES['수입']);
    cat.innerHTML = cats.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('');

    var methodSel = $('tx-method');
    methodSel.innerHTML = state.settings.methods.map(function (m) {
      return '<option value="' + esc(m) + '">' + esc(m) + '</option>';
    }).join('');

    var userSel = $('tx-user');
    userSel.innerHTML = state.settings.users.map(function (u) {
      return '<option value="' + esc(u) + '">' + esc(u) + '</option>';
    }).join('');
    userSel.value = ui.user === 'all' ? state.settings.users[0] : ui.user;

    var fxMethod = $('fx-method');
    fxMethod.innerHTML = state.settings.methods.map(function (m) {
      return '<option value="' + esc(m) + '">' + esc(m) + '</option>';
    }).join('');
    var fxOwner = $('fx-owner');
    fxOwner.innerHTML = ['공용'].concat(state.settings.users).map(function (u) {
      return '<option value="' + esc(u) + '">' + esc(u) + '</option>';
    }).join('');
  }

  /* ───────────────────────── 렌더: 고정지출 ───────────────────────── */
  function renderFixed() {
    var t = fixedTotals();
    $('fixed-total').textContent = won(t.total);
    $('fixed-paid').textContent = won(t.paid);
    $('fixed-left').textContent = won(t.left);

    var list = state.fixed.slice().sort(function (a, b) {
      return (a.day || 99) - (b.day || 99);
    });
    $('fixed-list').innerHTML = list.map(function (f) {
      var done = f.checkedMonth === ui.month;
      var sub = [(f.day ? '매월 ' + f.day + '일' : '결제일 미지정'), f.method, f.owner];
      if (f.note) sub.push(f.note);
      return '<li class="fx-row">' +
        '<label class="check"><input type="checkbox" data-fx-check="' + esc(f.id) + '"' + (done ? ' checked' : '') + ' aria-label="' + esc(f.name) + ' 납부 완료">' +
        '<span class="box"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span></label>' +
        '<div class="fx-main"><div class="fx-name' + (done ? ' done' : '') + '">' + esc(f.name) + '</div>' +
        '<div class="fx-sub">' + esc(sub.filter(Boolean).join(' · ')) + '</div></div>' +
        '<span class="fx-amt">' + comma(f.amount) + '</span>' +
        '<button type="button" class="fx-edit" data-fx-edit="' + esc(f.id) + '">수정</button>' +
        '</li>';
    }).join('');
    $('fixed-empty').hidden = list.length > 0;
  }

  /* ───────────────────────── 렌더: 통장 ───────────────────────── */
  function bankAmounts() {
    var base = salaryBase();
    return state.accounts.map(function (a) {
      return Math.round(base * (num(a.ratio) / 100));
    });
  }
  function renderBank() {
    var base = salaryBase();
    $('salary-input').value = base ? comma(base) : '';

    var amounts = bankAmounts();
    var ratioSum = state.accounts.reduce(function (s, a) { return s + num(a.ratio); }, 0);
    var allocSum = amounts.reduce(function (s, v) { return s + v; }, 0);
    var rest = base - allocSum;
    var doneCount = state.accounts.filter(function (a) { return a.doneMonth === ui.month; }).length;

    $('bank-summary').innerHTML =
      bsItem('비율 합계', ratioSum + '%') +
      bsItem('배분 합계', won(allocSum)) +
      bsItem('남는 금액', won(rest)) +
      bsItem('이체 완료', doneCount + '/' + state.accounts.length);
    $('bank-rest').textContent = won(rest);

    $('bank-list').innerHTML = state.accounts.map(function (a, i) {
      var amt = amounts[i];
      var done = a.doneMonth === ui.month;
      var progress = num(a.target) > 0
        ? '<div class="bar-track" style="margin-top:2px"><div class="bar-fill" style="width:' +
          Math.min(100, Math.round(amt / num(a.target) * 100)) + '%;background:' + BANK_COLORS[i % BANK_COLORS.length] + '"></div></div>'
        : '';
      return '<div class="bank-card' + (done ? ' done' : '') + '" style="border-left-color:' + BANK_COLORS[i % BANK_COLORS.length] + '">' +
        '<div class="bank-head"><div><div class="bank-name">' + esc(a.name) + '</div>' +
        '<div class="bank-role">' + esc(a.role) + '</div></div>' +
        '<div class="bank-amt">' + comma(amt) + '원</div></div>' +
        progress +
        '<div class="bank-row">' +
        '<span class="ratio-box"><input type="number" inputmode="decimal" step="1" min="0" max="100" value="' + num(a.ratio) +
        '" data-ratio="' + i + '" aria-label="' + esc(a.name) + ' 비율"><span>%</span></span>' +
        '<span class="ratio-box">목표 <input type="text" inputmode="numeric" value="' + (num(a.target) ? comma(a.target) : '') +
        '" placeholder="0" data-target="' + i + '" aria-label="' + esc(a.name) + ' 목표금액"><span>원</span></span>' +
        '<button type="button" class="pill' + (done ? ' on' : '') + '" data-done="' + i + '">' +
        (done ? '✓ 이체 완료' : '이체 체크') + '</button>' +
        '</div>' +
        '<input type="text" class="bank-memo" style="border:0;background:transparent;padding:0;font-size:11.5px;color:#A19785" ' +
        'value="' + esc(a.memo) + '" placeholder="메모" data-memo="' + i + '" maxlength="40" aria-label="' + esc(a.name) + ' 메모">' +
        '</div>';
    }).join('');
  }
  function bsItem(k, v) {
    return '<div class="bs-item"><span class="k">' + esc(k) + '</span><span class="v">' + esc(v) + '</span></div>';
  }

  /* ───────────────────────── 렌더: 설정 ───────────────────────── */
  function renderSettings() {
    var s = state.settings;
    $('sheet-url').value = s.sheetUrl || '';
    updateLinkState();
    $('set-salary').value = s.salary ? comma(s.salary) : '';
    $('set-user1').value = s.users[0];
    $('set-user2').value = s.users[1];
    $('set-labels').textContent = s.users.join(', ');
    $('sync-info').textContent = '마지막 동기화: ' + (s.lastSync ? formatTime(s.lastSync) : '없음');
  }
  function formatTime(iso) {
    try {
      var d = new Date(iso);
      return d.getFullYear() + '.' + pad(d.getMonth() + 1) + '.' + pad(d.getDate()) + ' ' +
        pad(d.getHours()) + ':' + pad(d.getMinutes());
    } catch (e) { return iso; }
  }

  /* ───────────────────────── 전체 렌더 ───────────────────────── */
  function render() {
    renderUserFilter();
    renderMonth();
    renderSyncState();
    renderNav();
    renderFormOptions();
    if (ui.view === 'dashboard') renderDashboard();
    else if (ui.view === 'list') renderList();
    else if (ui.view === 'fixed') renderFixed();
    else if (ui.view === 'bank') renderBank();
    else if (ui.view === 'settings') renderSettings();
  }

  /* ───────────────────────── 화면 전환 ───────────────────────── */
  function go(view) {
    ui.view = view;
    render();
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }

  /* ───────────────────────── 금액 입력 ───────────────────────── */
  function bindMoney(input) {
    input.addEventListener('input', function () {
      var digits = input.value.replace(/[^0-9]/g, '');
      input.value = digits ? comma(Number(digits)) : '';
    });
    input.addEventListener('blur', function () {
      var digits = input.value.replace(/[^0-9]/g, '');
      input.value = digits ? comma(Number(digits)) : '';
    });
  }

  /* ───────────────────────── 내역 추가/삭제 ───────────────────────── */
  function addTx(e) {
    e.preventDefault();
    var amount = num($('tx-amount').value);
    if (!amount) { formMsg('tx-msg', '금액을 입력해 주세요.', true); $('tx-amount').focus(); return; }
    var title = $('tx-title').value.trim();
    if (!title) { formMsg('tx-msg', '내용을 입력해 주세요.', true); $('tx-title').focus(); return; }

    var kind = document.querySelector('#tx-kind button.on').getAttribute('data-kind');
    var tx = normalizeTx({
      id: uid('TX'),
      date: $('tx-date').value || todayStr(),
      kind: kind,
      category: $('tx-category').value.trim() || (kind === '수입' ? '기타' : '기타'),
      title: title,
      amount: amount,
      method: $('tx-method').value,
      user: $('tx-user').value,
      memo: $('tx-memo').value.trim()
    });

    state.tx.push(tx);
    save();
    ui.editingTx = null;

    $('tx-title').value = '';
    $('tx-amount').value = '';
    $('tx-memo').value = '';
    formMsg('tx-msg', (tx.kind === '수입' ? '수입' : '지출') + ' ' + comma(tx.amount) + '원을 기록했어요.', false);

    if (monthOf(tx.date) !== ui.month) {
      ui.month = monthOf(tx.date);
    }
    render();
  }
  function deleteTx(e) {
    var id = e.currentTarget.getAttribute('data-del-tx');
    var t = state.tx.find(function (x) { return x.id === id; });
    if (!t) return;
    if (!confirm('"' + (t.title || t.category) + '" ' + comma(t.amount) + '원 내역을 삭제할까요?')) return;
    state.tx = state.tx.filter(function (x) { return x.id !== id; });
    save();
    render();
    toast('삭제했어요');
  }
  function formMsg(id, text, isErr) {
    var el = $(id);
    if (!el) return;
    el.textContent = text;
    el.className = 'form-msg' + (isErr ? ' err' : '');
  }

  /* ───────────────────────── 고정지출 ───────────────────────── */
  function toggleFixed(input) {
    var id = input.getAttribute('data-fx-check');
    var f = state.fixed.find(function (x) { return x.id === id; });
    if (!f) return;
    f.checkedMonth = input.checked ? ui.month : '';
    save();
    renderFixed();
  }
  function openFixedForm(id) {
    var form = $('fixed-form');
    form.hidden = false;
    ui.editingFx = id || null;
    $('fixed-delete').hidden = !id;
    if (id) {
      var f = state.fixed.find(function (x) { return x.id === id; });
      if (!f) return;
      $('fixed-form-title').textContent = '고정지출 수정';
      $('fx-id').value = f.id;
      $('fx-name').value = f.name;
      $('fx-amount').value = comma(f.amount);
      $('fx-day').value = f.day || '';
      $('fx-method').value = f.method;
      $('fx-owner').value = f.owner;
      $('fx-note').value = f.note;
    } else {
      $('fixed-form-title').textContent = '고정지출 추가';
      $('fixed-form').reset();
      $('fx-id').value = '';
    }
    $('fx-name').focus();
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function saveFixed(e) {
    e.preventDefault();
    var name = $('fx-name').value.trim();
    var amount = num($('fx-amount').value);
    if (!name) { $('fx-name').focus(); return; }
    if (!amount) { $('fx-amount').focus(); return; }
    var id = $('fx-id').value;
    var payload = normalizeFixed({
      id: id || uid('FIX'),
      name: name,
      amount: amount,
      day: $('fx-day').value,
      method: $('fx-method').value,
      owner: $('fx-owner').value,
      note: $('fx-note').value.trim(),
      checkedMonth: id ? (state.fixed.find(function (x) { return x.id === id; }) || {}).checkedMonth || '' : ''
    });
    if (id) {
      var idx = state.fixed.findIndex(function (x) { return x.id === id; });
      if (idx >= 0) state.fixed[idx] = payload;
    } else {
      state.fixed.push(payload);
    }
    save();
    $('fixed-form').hidden = true;
    ui.editingFx = null;
    renderFixed();
    toast(id ? '수정했어요' : '고정지출을 추가했어요');
  }
  function deleteFixed() {
    var id = $('fx-id').value;
    if (!id) return;
    var f = state.fixed.find(function (x) { return x.id === id; });
    if (!f) return;
    if (!confirm('"' + f.name + '" 고정지출을 삭제할까요?')) return;
    state.fixed = state.fixed.filter(function (x) { return x.id !== id; });
    save();
    $('fixed-form').hidden = true;
    ui.editingFx = null;
    renderFixed();
    toast('삭제했어요');
  }

  /* ───────────────────────── 통장 ───────────────────────── */
  function updateBankValues() {
    var amounts = bankAmounts();
    var ratioSum = state.accounts.reduce(function (s, a) { return s + num(a.ratio); }, 0);
    var allocSum = amounts.reduce(function (s, v) { return s + v; }, 0);
    var rest = salaryBase() - allocSum;
    var doneCount = state.accounts.filter(function (a) { return a.doneMonth === ui.month; }).length;
    $('bank-summary').innerHTML =
      bsItem('비율 합계', ratioSum + '%') +
      bsItem('배분 합계', won(allocSum)) +
      bsItem('남는 금액', won(rest)) +
      bsItem('이체 완료', doneCount + '/' + state.accounts.length);
    $('bank-rest').textContent = won(rest);
    document.querySelectorAll('.bank-amt').forEach(function (el, i) {
      el.textContent = comma(amounts[i]) + '원';
    });
    document.querySelectorAll('.bank-card').forEach(function (card, i) {
      var track = card.querySelector('.bar-fill');
      if (track && num(state.accounts[i].target) > 0) {
        track.style.width = Math.min(100, Math.round(amounts[i] / num(state.accounts[i].target) * 100)) + '%';
      }
    });
  }

  /* ───────────────────────── CSV ───────────────────────── */
  var CSV_HEAD = ['ID', '날짜', '구분', '카테고리', '내용', '금액', '결제수단', '사용자', '메모'];

  function csvEscape(v) {
    var s = String(v == null ? '' : v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function exportCSV() {
    if (!state.tx.length) { toast('내보낼 내역이 없어요'); return; }
    var rows = [CSV_HEAD.join(',')];
    state.tx.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (t) {
      rows.push([t.id, t.date, t.kind, t.category, t.title, t.amount, t.method, t.user, t.memo].map(csvEscape).join(','));
    });
    var blob = new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var d = new Date();
    var name = '가계부_' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '.csv';
    download(blob, name);
    toast('CSV 파일을 만들었어요');
  }
  function download(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1000);
  }
  function parseCSV(text) {
    var rows = [], row = [], cur = '', q = false;
    text = text.replace(/^\ufeff/, '');
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { cur += '"'; i++; } else { q = false; }
        } else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (c === '\r') { /* skip */ }
      else cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (v) { return String(v).trim() !== ''; }); });
  }
  function importCSV(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var rows = parseCSV(String(reader.result || ''));
        if (rows.length < 2) { toast('가져올 행이 없어요'); return; }
        var head = rows[0].map(function (h) { return String(h).trim(); });
        var idx = {};
        CSV_HEAD.forEach(function (h) {
          var at = head.indexOf(h);
          if (at < 0) {
            var alias = { 'ID': ['id'], '날짜': ['date'], '구분': ['kind', 'type'], '카테고리': ['category'],
              '내용': ['title', 'memo', 'description'], '금액': ['amount'], '결제수단': ['method', 'payment'],
              '사용자': ['user', 'owner'], '메모': ['note'] }[h] || [];
            for (var k = 0; k < alias.length && at < 0; k++) at = head.findIndex(function (x) { return x.toLowerCase() === alias[k]; });
          }
          idx[h] = at;
        });
        if (idx['날짜'] < 0 || idx['금액'] < 0) { toast('날짜·금액 열을 찾지 못했어요'); return; }
        var added = 0;
        rows.slice(1).forEach(function (r) {
          var date = String(r[idx['날짜']] || '').trim().replace(/[./]/g, '-');
          var m = date.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
          if (!m) return;
          var amount = num(r[idx['금액']]);
          if (!amount) return;
          var kindRaw = idx['구분'] >= 0 ? String(r[idx['구분']] || '').trim() : '지출';
          state.tx.push(normalizeTx({
            id: idx['ID'] >= 0 && r[idx['ID']] ? String(r[idx['ID']]).trim() : uid('TX'),
            date: m[1] + '-' + pad(Number(m[2])) + '-' + pad(Number(m[3])),
            kind: /수입|income|in/i.test(kindRaw) ? '수입' : '지출',
            category: idx['카테고리'] >= 0 ? String(r[idx['카테고리']] || '').trim() : '',
            title: idx['내용'] >= 0 ? String(r[idx['내용']] || '').trim() : '',
            amount: amount,
            method: idx['결제수단'] >= 0 && r[idx['결제수단']] ? String(r[idx['결제수단']]).trim() : state.settings.methods[0],
            user: idx['사용자'] >= 0 && r[idx['사용자']] ? String(r[idx['사용자']]).trim() : state.settings.users[0],
            memo: idx['메모'] >= 0 ? String(r[idx['메모']] || '').trim() : ''
          }));
          added++;
        });
        save();
        render();
        toast(added + '건을 가져왔어요');
      } catch (err) {
        console.error(err);
        toast('CSV를 읽지 못했어요');
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  /* ───────────────────────── 구글 시트 연동 ───────────────────────── */
  function sheetUrl() {
    var u = (state.settings.sheetUrl || '').trim();
    return isScriptUrl(u) ? u : '';
  }
  function urlHelp() {
    return (state.settings.sheetUrl || '').trim()
      ? 'https://script.google.com/macros/s/…/exec 형식의 웹 앱 URL을 넣어 주세요.'
      : '먼저 웹 앱 URL을 저장해 주세요.';
  }
  async function sheetRequest(payload) {
    var url = sheetUrl();
    if (!url) throw new Error('웹 앱 URL이 없습니다.');
    var res;
    if (payload) {
      res = await fetch(url, {
        method: 'POST',
        // text/plain keeps this a simple request (Apps Script can't answer a CORS preflight)
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        redirect: 'follow'
      });
    } else {
      res = await fetch(url + (url.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now(), {
        method: 'GET',
        redirect: 'follow'
      });
    }
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var data = await res.json();
    if (!data || data.ok !== true) throw new Error((data && data.error) || '시트 응답이 올바르지 않습니다.');
    return data.data || {};
  }

  async function pullFromSheet() {
    state.settings.sheetUrl = ($('sheet-url').value || '').trim();
    save();
    var url = sheetUrl();
    if (!url) { formMsg('sheet-msg', urlHelp(), true); return; }
    if (!confirm('시트의 데이터로 이 기기의 데이터를 바꿀까요?\n이 기기에만 있던 내역은 사라집니다.')) return;
    formMsg('sheet-msg', '불러오는 중…', false);
    try {
      var d = await sheetRequest(null);
      if (Array.isArray(d.transactions)) state.tx = d.transactions.map(normalizeTx);
      if (Array.isArray(d.fixed)) state.fixed = d.fixed.map(normalizeFixed);
      if (Array.isArray(d.accounts) && d.accounts.length) state.accounts = d.accounts.map(normalizeAccount);
      if (d.settings) {
        if (d.settings.salary != null) state.settings.salary = num(d.settings.salary);
        if (Array.isArray(d.settings.users) && d.settings.users.length === 2) state.settings.users = d.settings.users.map(String);
        if (Array.isArray(d.settings.methods) && d.settings.methods.length) state.settings.methods = d.settings.methods.map(String);
      }
      state.settings.lastPull = new Date().toISOString();
      state.settings.lastSync = state.settings.lastPull;
      save();
      render();
      formMsg('sheet-msg', '시트에서 ' + state.tx.length + '건 내역, 고정지출 ' + state.fixed.length + '건을 불러왔어요.', false);
      toast('불러왔어요');
    } catch (e) {
      console.error(e);
      formMsg('sheet-msg', '불러오지 못했어요: ' + e.message + ' — 배포 액세스가 "모든 사용자"인지 확인해 주세요.', true);
    }
  }

  async function pushToSheet() {
    state.settings.sheetUrl = ($('sheet-url').value || '').trim();
    save();
    var url = sheetUrl();
    if (!url) { formMsg('sheet-msg', urlHelp(), true); return; }
    if (!confirm('이 기기의 데이터로 구글 시트를 덮어쓸까요?\n시트에만 있던 내역은 사라집니다.')) return;
    formMsg('sheet-msg', '저장하는 중…', false);
    try {
      var payload = {
        action: 'replaceAll',
        transactions: state.tx.map(function (t) {
          return { id: t.id, date: t.date, kind: t.kind, category: t.category, title: t.title, amount: t.amount, method: t.method, user: t.user, memo: t.memo };
        }),
        fixed: state.fixed.map(function (f) {
          return { id: f.id, name: f.name, amount: f.amount, day: f.day, method: f.method, owner: f.owner,
            checked: f.checkedMonth === ui.month, note: f.note };
        }),
        accounts: state.accounts.map(function (a) {
          return { name: a.name, role: a.role, ratio: a.ratio, target: a.target, done: a.doneMonth === ui.month, memo: a.memo };
        }),
        settings: { salary: state.settings.salary, users: state.settings.users, methods: state.settings.methods, month: ui.month }
      };
      await sheetRequest(payload);
      state.settings.lastSync = new Date().toISOString();
      save();
      renderSettings();
      formMsg('sheet-msg', '시트에 저장했어요.', false);
      toast('시트에 저장했어요');
    } catch (e) {
      console.error(e);
      formMsg('sheet-msg', '저장하지 못했어요: ' + e.message, true);
    }
  }

  /* ───────────────────────── 백업 ───────────────────────── */
  function backupJSON() {
    var blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    var d = new Date();
    download(blob, '가계부_백업_' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '.json');
    toast('백업 파일을 만들었어요');
  }
  function restoreJSON(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var d = JSON.parse(String(reader.result || '{}'));
        if (!Array.isArray(d.tx) && !Array.isArray(d.fixed)) { toast('백업 파일이 아니에요'); return; }
        if (!confirm('이 기기의 데이터를 백업 파일 내용으로 바꿀까요?')) return;
        state.tx = Array.isArray(d.tx) ? d.tx.map(normalizeTx) : [];
        state.fixed = Array.isArray(d.fixed) ? d.fixed.map(normalizeFixed) : [];
        if (Array.isArray(d.accounts) && d.accounts.length) state.accounts = d.accounts.map(normalizeAccount);
        if (d.settings) {
          state.settings.salary = num(d.settings.salary);
          if (Array.isArray(d.settings.users) && d.settings.users.length === 2) state.settings.users = d.settings.users.map(String);
          if (Array.isArray(d.settings.methods) && d.settings.methods.length) state.settings.methods = d.settings.methods.map(String);
          if (typeof d.settings.sheetUrl === 'string') state.settings.sheetUrl = d.settings.sheetUrl;
        }
        save();
        render();
        toast('복원했어요');
      } catch (e) { toast('파일을 읽지 못했어요'); }
    };
    reader.readAsText(file, 'utf-8');
  }

  /* ───────────────────────── 이벤트 ───────────────────────── */
  function bind() {
    // 하단 탭
    document.querySelectorAll('.nav-btn').forEach(function (b) {
      b.addEventListener('click', function () { go(b.getAttribute('data-view')); });
    });
    document.addEventListener('click', function (e) {
      var goto = e.target.closest('[data-goto]');
      if (goto) { go(goto.getAttribute('data-goto')); }
    });

    // 사용자 필터
    $('user-filter').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-user]');
      if (!b) return;
      ui.user = b.getAttribute('data-user');
      render();
    });

    // 월 이동
    $('month-prev').addEventListener('click', function () { ui.month = shiftMonth(ui.month, -1); render(); });
    $('month-next').addEventListener('click', function () { ui.month = shiftMonth(ui.month, 1); render(); });
    $('month-label').addEventListener('click', function () { ui.month = currentMonth(); render(); toast('이번 달로 이동'); });

    // 내역 폼
    $('tx-kind').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-kind]');
      if (!b) return;
      this.querySelectorAll('button').forEach(function (x) {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-checked', x === b ? 'true' : 'false');
      });
    });
    bindMoney($('tx-amount'));
    $('tx-form').addEventListener('submit', addTx);
    $('tx-list').addEventListener('click', function (e) {
      var del = e.target.closest('[data-del-tx]');
      if (del) deleteTx({ currentTarget: del });
    });
    $('recent-list').addEventListener('click', function (e) {
      var del = e.target.closest('[data-del-tx]');
      if (del) deleteTx({ currentTarget: del });
    });

    // CSV
    $('csv-export').addEventListener('click', exportCSV);
    $('csv-import-btn').addEventListener('click', function () { $('csv-file').click(); });
    $('csv-file').addEventListener('change', function () {
      if (this.files && this.files[0]) importCSV(this.files[0]);
      this.value = '';
    });

    // 고정지출
    $('fixed-list').addEventListener('change', function (e) {
      if (e.target.matches('[data-fx-check]')) toggleFixed(e.target);
    });
    $('fixed-list').addEventListener('click', function (e) {
      var ed = e.target.closest('[data-fx-edit]');
      if (ed) openFixedForm(ed.getAttribute('data-fx-edit'));
    });
    $('fixed-add-btn').addEventListener('click', function () { openFixedForm(null); });
    $('fixed-form').addEventListener('submit', saveFixed);
    $('fixed-form-cancel').addEventListener('click', function () {
      $('fixed-form').hidden = true;
      ui.editingFx = null;
    });
    $('fixed-delete').addEventListener('click', deleteFixed);
    bindMoney($('fx-amount'));

    // 통장
    bindMoney($('salary-input'));
    $('salary-input').addEventListener('input', function () {
      state.settings.salary = num(this.value);
      save();
      updateBankValues();
    });
    $('bank-list').addEventListener('input', function (e) {
      var t = e.target;
      if (t.matches('[data-ratio]')) {
        var i = Number(t.getAttribute('data-ratio'));
        var v = Math.max(0, Math.min(100, num(t.value)));
        state.accounts[i].ratio = v;
        save();
        updateBankValues();
      } else if (t.matches('[data-target]')) {
        var ti = Number(t.getAttribute('data-target'));
        state.accounts[ti].target = num(t.value);
        save();
        updateBankValues();
      } else if (t.matches('[data-memo]')) {
        var mi = Number(t.getAttribute('data-memo'));
        state.accounts[mi].memo = t.value;
        save();
      }
    });
    $('bank-list').addEventListener('blur', function (e) {
      if (e.target.matches('[data-target]')) {
        var v = num(e.target.value);
        e.target.value = v ? comma(v) : '';
      }
    }, true);
    $('bank-list').addEventListener('click', function (e) {
      var b = e.target.closest('[data-done]');
      if (!b) return;
      var i = Number(b.getAttribute('data-done'));
      state.accounts[i].doneMonth = state.accounts[i].doneMonth === ui.month ? '' : ui.month;
      save();
      renderBank();
    });

    // 설정: 시트
    var urlTimer;
    $('sheet-url').addEventListener('input', function () {
      var v = this.value.trim();
      clearTimeout(urlTimer);
      urlTimer = setTimeout(function () {
        state.settings.sheetUrl = v;
        save();
        updateLinkState();
      }, 400);
    });
    $('sheet-pull').addEventListener('click', pullFromSheet);
    $('sheet-push').addEventListener('click', pushToSheet);

    // 설정: 기본
    bindMoney($('set-salary'));
    $('set-salary').addEventListener('change', function () {
      state.settings.salary = num(this.value);
      save();
      $('salary-input').value = state.settings.salary ? comma(state.settings.salary) : '';
      toast('월급 기준액을 저장했어요');
    });
    ['set-user1', 'set-user2'].forEach(function (id, i) {
      $(id).addEventListener('change', function () {
        var v = this.value.trim();
        if (!v) { this.value = state.settings.users[i]; return; }
        var oldName = state.settings.users[i];
        var newName = v.slice(0, 8);
        state.settings.users[i] = newName;
        if (oldName !== newName) {
          // 이미 기록된 내역의 사용자 이름도 함께 옮깁니다.
          state.tx.forEach(function (t) { if (t.user === oldName) t.user = newName; });
          state.fixed.forEach(function (f) { if (f.owner === oldName) f.owner = newName; });
          if (ui.user === oldName) ui.user = newName;
        }
        save();
        $('set-labels').textContent = state.settings.users.join(', ');
        render();
        toast('사용자 이름을 저장했어요');
      });
    });

    // 설정: 데이터
    $('data-backup').addEventListener('click', backupJSON);
    $('data-restore-btn').addEventListener('click', function () { $('data-restore').click(); });
    $('data-restore').addEventListener('change', function () {
      if (this.files && this.files[0]) restoreJSON(this.files[0]);
      this.value = '';
    });
    $('data-reset').addEventListener('click', function () {
      if (!confirm('이 기기의 가계부 데이터를 모두 지울까요? 되돌릴 수 없어요.')) return;
      state.tx = [];
      state.fixed = [];
      state.accounts = DEFAULT_ACCOUNTS.map(function (a) { return Object.assign({}, a); });
      state.settings.salary = 0;
      save();
      render();
      toast('이 기기 데이터를 비웠어요');
    });
  }

  /* ───────────────────────── 시작 ───────────────────────── */
  function init() {
    load();
    $('tx-date').value = todayStr();
    bind();
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // 서비스 워커 (홈 화면 앱으로 쓸 때 오프라인 캐시)
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* 무시 */ });
    });
  }
})();
