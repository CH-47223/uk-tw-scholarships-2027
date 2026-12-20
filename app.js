(function () {
  'use strict';

  var PROGRAMS = {};
  var DATA = null;
  var LOG = [];
  var state = { region: 'all', program: 'all', q: '', open: false, fresh: false, sure: false };
  var STORE = 'ukmsc_scholarship_progress_v1';
  var progress = loadProgress();

  var REGIONS = [
    ['all', '全部'],
    ['uk-university', '英國五校校內'],
    ['uk-external', '英國全國與國際'],
    ['tw-scholarship', '台灣政府與民間'],
    ['tw-loan', '台灣留學貸款']
  ];
  var STATUS_TEXT = { open: '目前可申請', upcoming: '尚未開放', rolling: '隨到隨審', closed: '本輪已截止' };
  var MODE_TEXT = { separate: '需另外申請', automatic: '申請課程時自動審核', loan: '向銀行申貸' };

  function loadProgress() {
    try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { return {}; }
  }
  function saveProgress() {
    try { localStorage.setItem(STORE, JSON.stringify(progress)); } catch (e) { /* ignore */ }
  }
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function safeUrl(u) { return /^https:\/\//i.test(u) ? u : '#'; }
  function fmtDateTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d)) return iso;
    return d.toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }) + '（台北）';
  }
  function fmtDate(s) { return s || '—'; }
  function daysUntil(dateStr) {
    if (!dateStr) return null;
    var d = new Date(dateStr + 'T23:59:59+08:00');
    if (isNaN(d)) return null;
    return Math.ceil((d.getTime() - Date.now()) / 86400000);
  }

  function getJSON(path, fallback) {
    return fetch(path + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .catch(function () { return fallback; });
  }

  Promise.all([
    getJSON('data/scholarships.json', window.SCHOLARSHIP_DATA),
    getJSON('data/update-log.json', window.UPDATE_LOG_DATA)
  ]).then(function (res) {
    DATA = res[0];
    LOG = (res[1] && res[1].entries) || [];
    if (!DATA) { $('ledger').innerHTML = '<p class="empty">資料載入失敗，請稍後重新整理。</p>'; return; }
    DATA.meta.targetPrograms.forEach(function (p) { PROGRAMS[p.id] = p; });
    init();
  });

  function init() {
    var m = DATA.meta;
    $('last-check').textContent = fmtDateTime(m.lastAutoCheckAt);
    $('next-check').textContent = fmtDateTime(m.nextScheduledCheckAt);
    $('deid-note').textContent = m.deidentificationNotice;
    $('scope-list').innerHTML = m.targetPrograms.map(function (p) {
      return '<li>' + esc(p.short) + '</li>';
    }).join('');

    $('region-tabs').innerHTML = REGIONS.map(function (r, i) {
      return '<button type="button" class="tab" role="tab" data-region="' + r[0] + '" aria-selected="' + (i === 0) + '">' + r[1] + '</button>';
    }).join('');
    $('region-tabs').addEventListener('click', function (e) {
      var b = e.target.closest('.tab'); if (!b) return;
      state.region = b.getAttribute('data-region');
      Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
        t.setAttribute('aria-selected', String(t === b));
      });
      render();
    });

    $('program-filter').innerHTML = '<option value="all">全部五校課程</option>' + m.targetPrograms.map(function (p) {
      return '<option value="' + esc(p.id) + '">' + esc(p.short) + '</option>';
    }).join('');
    $('program-filter').addEventListener('change', function (e) { state.program = e.target.value; render(); });
    $('search').addEventListener('input', function (e) { state.q = e.target.value.trim().toLowerCase(); render(); });
    $('f-open').addEventListener('change', function (e) { state.open = e.target.checked; render(); });
    $('f-new').addEventListener('change', function (e) { state.fresh = e.target.checked; render(); });
    $('f-sure').addEventListener('change', function (e) { state.sure = e.target.checked; render(); });

    $('ledger').addEventListener('click', onLedgerClick);
    $('ledger').addEventListener('change', onLedgerChange);
    $('mismatch-ledger').addEventListener('click', onLedgerClick);
    $('mismatch-ledger').addEventListener('change', onLedgerChange);

    renderIneligible();
    renderLog();
    renderWhatsNew();
    renderRunway();
    render();
  }

  function isActive(s) { return s.status === 'open' || s.status === 'rolling'; }
  function matches(s) {
    if (state.region !== 'all' && s.region !== state.region) return false;
    if (state.program !== 'all') {
      var ep = s.eligiblePrograms;
      if (ep !== 'all' && (!Array.isArray(ep) || ep.indexOf(state.program) === -1)) return false;
    }
    if (state.open && !isActive(s)) return false;
    if (state.fresh && !s.isRecentlyUpdated) return false;
    if (state.sure && s.taiwanEligibility.level !== 'eligible') return false;
    if (state.q) {
      var hay = [s.nameZh, s.nameEn, s.provider, s.amountDisplay, (s.tips || []).join(' ')].join(' ').toLowerCase();
      if (hay.indexOf(state.q) === -1) return false;
    }
    return true;
  }

  function isMismatch(s) { return s.matchesCurrentStatus === false; }
  function render() {
    var all = DATA.scholarships.filter(matches);
    var active = all.filter(function (s) { return !isMismatch(s); });
    var mismatch = all.filter(isMismatch);
    $('result-count').textContent = '符合目前狀態 ' + active.length + ' 項' + (mismatch.length ? '，另列不符合目前申請狀態 ' + mismatch.length + ' 項於頁面最下方' : '') + '（共 ' + DATA.scholarships.length + ' 項）';
    if (!active.length) {
      $('ledger').innerHTML = '<p class="empty">' + (mismatch.length ? '此篩選條件下沒有符合目前申請狀態的項目；下方另列 ' + mismatch.length + ' 項不符合目前狀態的項目。' : '沒有符合條件的項目，試著放寬篩選。') + '</p>';
    } else {
      $('ledger').innerHTML = active.map(card).join('');
    }
    if (mismatch.length) {
      $('mismatch-section').hidden = false;
      $('mismatch-ledger').innerHTML = mismatch.map(card).join('');
    } else {
      $('mismatch-section').hidden = true;
      $('mismatch-ledger').innerHTML = '';
    }
  }

  function programTags(s) {
    if (s.eligiblePrograms === 'all') return '<span class="badge">適用全部五校課程</span>';
    return s.eligiblePrograms.map(function (id) {
      return '<span class="badge">' + esc(PROGRAMS[id] ? PROGRAMS[id].short : id) + '</span>';
    }).join('');
  }

  function deadlineText(s) {
    var t = s.timeline || {};
    var d = t.deadlineDate;
    if (!d) return esc(t.deadlineNote || '依官方公告');
    var left = daysUntil(d);
    var extra = left === null ? '' : (left < 0 ? '（已截止）' : '（剩 ' + left + ' 天）');
    return esc(d) + extra + (t.deadlineNote ? '<br><small>' + esc(t.deadlineNote) + '</small>' : '');
  }

  function checklist(s) {
    var docs = s.requiredDocuments || [];
    if (!docs.length) return '';
    var saved = (progress[s.id] && progress[s.id].docs) || {};
    var done = docs.filter(function (_, i) { return saved[i]; }).length;
    return '<h4>應備文件（可自行勾選，只存在你的瀏覽器）</h4><ul class="docs">' + docs.map(function (d, i) {
      return '<li><label><input type="checkbox" data-doc="' + esc(s.id) + '|' + i + '"' + (saved[i] ? ' checked' : '') + '><span>' + esc(d) + '</span></label></li>';
    }).join('') + '</ul><p class="docs-progress" id="dp-' + esc(s.id) + '">已備妥 ' + done + ' / ' + docs.length + '</p>';
  }

  function card(s) {
    var lvl = s.taiwanEligibility.level;
    var st = (progress[s.id] && progress[s.id].status) || '';
    var links = (s.officialLinks || []);
    var primary = links[0];
    var t = s.timeline || {};
    var mm = isMismatch(s);
    var lb = (mm ? '<span class="badge mismatch">不符合目前申請狀態</span>' : '') +
      '<span class="badge ' + (s.status === 'closed' ? 'closed' : 'open') + '">' + STATUS_TEXT[s.status] + '</span>' +
      '<span class="badge ' + (lvl === 'eligible' ? 'open' : 'cond') + '">' + (lvl === 'eligible' ? '台灣一般碩士適用' : '有條件或限定身分') + '</span>' +
      '<span class="badge">' + esc(MODE_TEXT[s.applicationMode] || '') + '</span>';
    if (s.isRecentlyUpdated) lb = '<span class="badge new">最新更新 ' + esc((s.lastChangedAt || '').slice(0, 10)) + '</span>' + lb;
    return '<article class="card' + (mm ? ' mismatch' : '') + '" id="s-' + esc(s.id) + '">' +
      '<div class="card-head"><div class="card-title-row"><h3>' + esc(s.nameZh) + '</h3><span class="en">' + esc(s.nameEn) + '</span></div>' +
      '<p class="provider">' + esc(s.provider) + '</p><div class="badges">' + lb + programTags(s) + '</div></div>' +
      (mm && s.mismatchReason ? '<p class="mismatch-banner"><strong>不符原因：</strong>' + esc(s.mismatchReason) + '</p>' : '') +
      '<dl class="facts">' +
      '<div><dt>金額</dt><dd>' + esc(s.amountDisplay) + '</dd></div>' +
      '<div><dt>開放申請</dt><dd>' + esc(fmtDate(t.openDate)) + '</dd></div>' +
      '<div><dt>截止</dt><dd>' + deadlineText(s) + '</dd></div>' +
      '<div><dt>結果通知</dt><dd>' + esc(t.resultDate || '依官方公告') + '</dd></div></dl>' +
      '<div class="card-actions">' +
      (primary ? '<a class="btn" href="' + esc(safeUrl(primary.url)) + '" target="_blank" rel="noopener noreferrer">官方申請連結</a>' : '') +
      '<button type="button" class="toggle" data-toggle="' + esc(s.id) + '" aria-expanded="false" aria-controls="d-' + esc(s.id) + '">展開詳細條件與文件</button>' +
      '<label>我的進度 <select class="status-pick" data-status="' + esc(s.id) + '">' +
      ['', '準備中', '已送出', '已獲獎', '不申請'].map(function (o) { return '<option value="' + o + '"' + (o === st ? ' selected' : '') + '>' + (o || '未標記') + '</option>'; }).join('') +
      '</select></label></div>' +
      '<div class="detail" id="d-' + esc(s.id) + '" hidden>' +
      '<h4>台灣申請者適用性</h4><p>' + esc(s.taiwanEligibility.note) + '</p>' +
      '<h4>申請資格與條件</h4><ul>' + (s.eligibilityDetails || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
      checklist(s) +
      ((s.tips && s.tips.length) ? '<h4>實用提醒</h4><ul>' + s.tips.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
      '<h4>相關官方連結</h4><ul>' + links.map(function (l) { return '<li><a href="' + esc(safeUrl(l.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(l.label) + '</a></li>'; }).join('') + '</ul>' +
      (s.isRecentlyUpdated && s.latestChangeNote ? '<p class="change-note"><strong>最新異動：</strong>' + esc(s.latestChangeNote) + '</p>' : '') +
      '<p class="verified">資料查證：' + esc((s.lastCheckedAt || '').slice(0, 10)) + '。以官方頁面為準。</p>' +
      '</div></article>';
  }

  function onLedgerClick(e) {
    var b = e.target.closest('[data-toggle]');
    if (!b) return;
    var d = $('d-' + b.getAttribute('data-toggle'));
    var open = d.hidden;
    d.hidden = !open;
    b.setAttribute('aria-expanded', String(open));
    b.textContent = open ? '收合詳細內容' : '展開詳細條件與文件';
  }
  function onLedgerChange(e) {
    var t = e.target;
    if (t.matches('[data-status]')) {
      var id = t.getAttribute('data-status');
      progress[id] = progress[id] || {}; progress[id].status = t.value; saveProgress();
    } else if (t.matches('[data-doc]')) {
      var p = t.getAttribute('data-doc').split('|');
      progress[p[0]] = progress[p[0]] || {}; progress[p[0]].docs = progress[p[0]].docs || {};
      progress[p[0]].docs[p[1]] = t.checked; saveProgress();
      var s = DATA.scholarships.filter(function (x) { return x.id === p[0]; })[0];
      var total = (s.requiredDocuments || []).length;
      var done = Object.keys(progress[p[0]].docs).filter(function (k) { return progress[p[0]].docs[k]; }).length;
      $('dp-' + p[0]).textContent = '已備妥 ' + done + ' / ' + total;
    }
  }

  function jumpTo(id) {
    state.region = 'all'; state.program = 'all'; state.q = ''; state.open = false; state.fresh = false; state.sure = false;
    $('program-filter').value = 'all'; $('search').value = '';
    $('f-open').checked = false; $('f-new').checked = false; $('f-sure').checked = false;
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
      t.setAttribute('aria-selected', String(t.getAttribute('data-region') === 'all'));
    });
    render();
    var el = $('s-' + id);
    if (!el) return;
    var d = $('d-' + id); d.hidden = false;
    var tg = el.querySelector('[data-toggle]'); tg.setAttribute('aria-expanded', 'true'); tg.textContent = '收合詳細內容';
    el.scrollIntoView({ block: 'start' });
    el.classList.add('flash');
    tg.focus({ preventScroll: true });
  }

  function renderWhatsNew() {
    var fresh = DATA.scholarships.filter(function (s) { return s.isRecentlyUpdated; });
    if (!fresh.length) return;
    $('whatsnew').hidden = false;
    $('whatsnew-list').innerHTML = fresh.map(function (s) {
      return '<li><a href="#s-' + esc(s.id) + '" data-jump="' + esc(s.id) + '">' + esc(s.nameZh) + '</a>（' + esc((s.lastChangedAt || '').slice(0, 10)) + '）' + esc(s.latestChangeNote || '') + '</li>';
    }).join('');
    $('whatsnew-list').addEventListener('click', function (e) {
      var a = e.target.closest('[data-jump]'); if (!a) return;
      e.preventDefault(); jumpTo(a.getAttribute('data-jump'));
    });
  }

  function renderRunway() {
    var active = DATA.scholarships.filter(function (s) { return !isMismatch(s); });
    var mismatch = DATA.scholarships.filter(isMismatch);
    var items = active.filter(function (s) { return s.timeline && s.timeline.deadlineDate; })
      .sort(function (a, b) { return a.timeline.deadlineDate < b.timeline.deadlineDate ? -1 : 1; });
    var rolling = active.filter(function (s) { return !(s.timeline && s.timeline.deadlineDate); });
    var html = items.map(function (s) {
      var left = daysUntil(s.timeline.deadlineDate);
      var cls = left !== null && left < 0 ? 'passed' : (left !== null && left <= 30 ? 'urgent' : '');
      var txt = left === null ? '' : (left < 0 ? '已截止' : '剩 ' + left + ' 天');
      return '<li class="' + cls + '"><button type="button" data-jump="' + esc(s.id) + '"><span class="rw-date">' + esc(s.timeline.deadlineDate) + '</span><span class="rw-name">' + esc(s.nameZh) + '</span><span class="rw-left">' + txt + '</span></button></li>';
    }).join('');
    html += rolling.map(function (s) {
      return '<li><button type="button" data-jump="' + esc(s.id) + '"><span class="rw-date">無固定截止</span><span class="rw-name">' + esc(s.nameZh) + '</span><span class="rw-left">' + esc((s.timeline && s.timeline.deadlineNote) || '依官方公告') + '</span></button></li>';
    }).join('');
    html += mismatch.map(function (s) {
      var d = (s.timeline && s.timeline.deadlineDate) ? s.timeline.deadlineDate : '不適用';
      return '<li class="passed mismatch"><button type="button" data-jump="' + esc(s.id) + '"><span class="rw-date">' + esc(d) + '</span><span class="rw-name">' + esc(s.nameZh) + '</span><span class="rw-left">不符合目前狀態</span></button></li>';
    }).join('');
    $('runway-list').innerHTML = html;
    $('runway-list').addEventListener('click', function (e) {
      var b = e.target.closest('[data-jump]'); if (!b) return;
      jumpTo(b.getAttribute('data-jump'));
    });
  }

  function renderIneligible() {
    var n = DATA.ineligibleNotes || [];
    if (!n.length) return;
    $('ineligible').hidden = false;
    $('ineligible-list').innerHTML = n.map(function (x) {
      return '<li><strong>' + esc(x.title) + '</strong>：' + esc(x.note) + (x.url ? ' <a href="' + esc(safeUrl(x.url)) + '" target="_blank" rel="noopener noreferrer">官方來源</a>' : '') + '</li>';
    }).join('');
  }

  function renderLog() {
    if (!LOG.length) { $('log-list').innerHTML = '<li>尚無紀錄。</li>'; return; }
    $('log-list').innerHTML = LOG.slice(0, 60).map(function (e) {
      return '<li><time datetime="' + esc(e.at) + '">' + esc(fmtDateTime(e.at)) + '</time><p>' + esc(e.summary) + '</p>' +
        ((e.changes && e.changes.length) ? '<ul>' + e.changes.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul>' : '') + '</li>';
    }).join('');
  }
})();
