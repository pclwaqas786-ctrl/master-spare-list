/* Master Spare List — RM Electrical (Naveena Group)
   READ-ONLY dashboard. It only reads the public Google Sheet via the
   gviz JSONP endpoint; it never writes to the sheet.
   Item list: the 25 EQUIPMENT TABS of "Master Spare List RM-Elec"
   (every tab except "Chart of Inventory" — the store's mixed list of
   refractory / raw material / mechanical / general items — and
   "Store physical Quantity sheet", a 2-row verification list).
   The Chart is used ONLY for on-hand quantity + locator per item code
   (it is the store's source of truth for stock); the PR sheet for
   PR status. The equipment tabs' own quantity/PR columns are NOT
   trusted — the original sheet's VLOOKUPs there are partly broken
   (#REF! / wrong refs), so qty, locator and PR status are always
   recomputed here from the Chart + PR sheet.
   Fallback: equipment-snapshot.json (built 2 Dec 2026 from the same
   25 tabs + Chart + PR sheet).
   Note: gviz sends no CORS header, so fetch() is blocked in the browser.
   We load it as a <script> (JSONP) instead — that is the standard way to
   read a public sheet client-side without auth. */
'use strict';

var SHEET_ID = '1JeJnZPkDVePPoTe5A3aVmeb1mZMYFBFcdzAwMPOxFg4';
var PR_SHEET_ID = '19Xcr0iqNyz1tOVwbkHtqkj9vSB0FK_6JOpWWwilCZf4';
var PAGE_SIZE = 50;

/* Equipment tabs: [gviz sheet name, display name, desc col (0-based), code col (0-based)].
   Exact sheet names matter — gviz silently falls back to the first sheet
   when the name does not match. Layouts verified 2 Dec 2026 from the live sheet.
   Sheet30 has no header row; every other tab's row 1 is a header. */
var TABS = [
  ['Sheet30', 'General Electrical', 0, 1],
  ['PT MOTORS UPDATED', 'PT Motors', 0, 3],
  ['PT DRIVES UPDATED', 'PT Drives', 0, 2],
  ['PT INSTRUMENTS', 'PT Instruments', 0, 2],
  ['ELIND IH', 'ELIND IH', 0, 2],
  ['Sheet32', 'Drawing Items (IT-UK)', 1, 6],
  ['ET IH UPDATED', 'ET IH', 1, 3],
  ['RHF KATHURIYA DRIVES', 'RHF Kathuriya Drives', 0, 2],
  ['RHF INSTRUMENTS', 'RHF Instruments', 0, 3],
  ['RHF PLC CARDS', 'RHF PLC Cards', 0, 2],
  ['RHF MCC', 'RHF MCC', 0, 2],
  ['CRANES SPARES', 'Crane Spares', 0, 2],
  ['Sheet31', 'Crane Spares (Working)', 0, 2],
  ['CRANES MAGNET PANEL', 'Crane Magnet Panel', 0, 2],
  ['CRANE NEWSHED MAGNET', 'Crane Newshed Magnet', 0, 2],
  ['COMPRESSOR SPARES', 'Compressor Spares', 0, 2],
  ['Chiller Area', 'Chiller Area', 0, 2],
  ['BM SUN BISTRA', 'BM Sun Bistra', 0, 2],
  ['BM BOLONG', 'BM Bolong', 0, 2],
  ['CNC/LATHE', 'CNC / Lathe', 0, 2],
  ['Water Complex', 'Water Complex', 0, 2],
  ['WTP', 'WTP', 0, 2],
  ['Scale Pit Panel', 'Scale Pit Panel', 0, 2],
  ['AC Items List', 'AC Items', 0, 2],
  ['GENERAL SPARES', 'General Spares', 0, 2]
];

var CODE_RE = /^\d{5}-\d{10}-\d{2}-\d{4}-\d{4}$/;

var state = {
  items: [],          // {code, desc, qty, loc, area, status} — one row per code+area pair
  source: 'loading',  // 'live' | 'cached'
  updatedAt: null,
  q: '', tab: 'all', status: 'all', stock: 'all',
  sort: 'desc-asc', page: 1
};

/* ---------- gviz JSONP ---------- */
var reqSeq = 0;
var pending = {};
function ensureGVizHook() {
  window.google = window.google || {};
  window.google.visualization = window.google.visualization || {};
  window.google.visualization.Query = window.google.visualization.Query || {};
  window.google.visualization.Query.setResponse = function (resp) {
    var id = resp && resp.reqId;
    var p = pending[id];
    if (!p) return;
    delete pending[id];
    if (p.script.parentNode) p.script.parentNode.removeChild(p.script);
    clearTimeout(p.timer);
    if (resp.status === 'ok') p.resolve(resp.table);
    else p.reject(new Error((resp.errors && resp.errors[0] && resp.errors[0].detailed_message) || 'gviz error'));
  };
}
function gviz(sheetId, sheet, headers, tq) {
  ensureGVizHook();
  return new Promise(function (resolve, reject) {
    var id = String(++reqSeq);
    var url = 'https://docs.google.com/spreadsheets/d/' + sheetId +
      '/gviz/tq?tqx=out:json&reqId=' + id +
      '&sheet=' + encodeURIComponent(sheet) + '&headers=' + headers +
      (tq ? '&tq=' + encodeURIComponent(tq) : '');
    var s = document.createElement('script');
    var timer = setTimeout(function () {
      delete pending[id];
      if (s.parentNode) s.parentNode.removeChild(s);
      reject(new Error('gviz timeout: ' + sheet));
    }, 60000);
    pending[id] = { resolve: resolve, reject: reject, script: s, timer: timer };
    s.onerror = function () {
      delete pending[id]; clearTimeout(timer);
      reject(new Error('gviz load failed: ' + sheet));
    };
    s.src = url;
    document.head.appendChild(s);
  });
}
function cellVal(row, i) {
  var c = row.c && row.c[i];
  return c ? c.v : null;
}
function num(v) {
  var n = parseFloat(v);
  return isNaN(n) ? 0 : n;
}
function validCode(code) {
  if (!code) return false;
  var c = String(code).trim();
  var low = c.toLowerCase();
  if (low.indexOf('need') !== -1 || low.indexOf('item code') !== -1 ||
      low.indexOf('not found') !== -1 || low === 'nf') return false;
  return CODE_RE.test(c);
}

/* ---------- PR status ---------- */
function prStatusFor(qty, code, prMap) {
  if (qty >= 5) return 'Stock OK';
  var s = prMap.get((code || '').trim());
  if (s === 'Approved & Received' || s === 'Approved & Recieved') return 'PR Done';
  if (s === 'Approved & Pending') return 'PR Pending';
  return 'PR Needed';
}

/* ---------- Chart map: code -> qty (summed), locators (merged), desc ---------- */
function buildChartMap(chartRows) {
  var qty = new Map(), locs = new Map(), desc = new Map();
  (chartRows || []).forEach(function (r) {
    var code = (cellVal(r, 0) || '').toString().trim();
    if (!CODE_RE.test(code)) return;
    qty.set(code, (qty.get(code) || 0) + num(cellVal(r, 2)));
    var loc = (cellVal(r, 3) || '').toString().trim();
    if (loc && loc.toLowerCase() !== 'none' && loc.toLowerCase() !== 'no locator') {
      var arr = locs.get(code);
      if (!arr) { arr = []; locs.set(code, arr); }
      if (arr.indexOf(loc) === -1) arr.push(loc);
    }
    var d = (cellVal(r, 1) || '').toString().trim();
    if (d && !desc.has(code)) desc.set(code, d);
  });
  return { qty: qty, locs: locs, desc: desc };
}

/* ---------- build (code, area) rows from the equipment tabs ---------- */
function buildItemsFromTabs(tabResults, chartMap, prMap) {
  var items = [];
  tabResults.forEach(function (tr) {
    if (!tr) return;
    var seen = new Set();
    (tr.table.rows || []).forEach(function (r) {
      var code = (cellVal(r, tr.codeCol) || '').toString().trim();
      if (!validCode(code)) return;
      if (seen.has(code)) return; // dedupe within this tab
      seen.add(code);
      var desc = (cellVal(r, tr.descCol) || '').toString().trim();
      if (!desc && tr.sheet === 'Sheet32') desc = (cellVal(r, 2) || '').toString().trim(); // UK desc fallback
      if (!desc) desc = chartMap.desc.get(code) || code;
      desc = desc.replace(/\s+/g, ' ').trim();
      var qty = chartMap.qty.get(code) || 0;
      var locs = chartMap.locs.get(code) || [];
      items.push({
        code: code, desc: desc, qty: qty,
        loc: locs.join('; '), area: tr.display,
        status: prStatusFor(qty, code, prMap)
      });
    });
  });
  return items;
}

/* ---------- load live data, fall back to snapshot ---------- */
function loadPRMap() {
  return gviz(PR_SHEET_ID, 'PR', 1).then(function (table) {
    var m = new Map();
    (table.rows || []).forEach(function (r) {
      var code = (cellVal(r, 1) || '').toString().trim();
      var st = (cellVal(r, 5) || '').toString().trim();
      if (code && st && !m.has(code)) m.set(code, st);
    });
    return m;
  }).catch(function () { return new Map(); });
}

function loadTabsLive() {
  return new Promise(function (resolve) {
    var results = new Array(TABS.length);
    var idx = 0, done = 0;
    function next() {
      if (idx >= TABS.length) {
        if (done === TABS.length) resolve(results);
        return;
      }
      var i = idx++;
      var t = TABS[i];
      var headers = (t[0] === 'Sheet30') ? 0 : 1; // Sheet30 has no header row
      gviz(SHEET_ID, t[0], headers).then(function (table) {
        results[i] = { sheet: t[0], display: t[1], descCol: t[2], codeCol: t[3], table: table };
      }).catch(function () { results[i] = null; })
        .finally(function () {
          done++;
          if (done === TABS.length) resolve(results);
          else next();
        });
    }
    for (var k = 0; k < 6; k++) next();
  });
}

function loadSnapshot() {
  return fetch('equipment-snapshot.json').then(function (res) {
    if (!res.ok) throw new Error('snapshot missing');
    return res.json();
  }).then(function (snap) {
    state.items = (snap.rows || []).map(function (r) {
      return {
        code: String(r[0]), desc: String(r[1] || ''), qty: num(r[2]),
        loc: String(r[3] || ''), area: String(r[4] || ''),
        status: String(r[5] || 'PR Needed')
      };
    });
    state.source = 'cached';
    state.updatedAt = snap.generated ? new Date(snap.generated + 'T00:00:00+05:00') : null;
    populateAreas();
    return true;
  });
}

function loadLive() {
  return Promise.all([gviz(SHEET_ID, 'Chart of Inventory', 1), loadPRMap(), loadTabsLive()])
    .then(function (res) {
      var chartMap = buildChartMap(res[0].rows || []);
      var prMap = res[1];
      state.items = buildItemsFromTabs(res[2], chartMap, prMap);
      state.source = 'live';
      state.updatedAt = new Date();
      populateAreas();
      return true;
    });
}

function setLivePill() {
  var pill = document.getElementById('livePill');
  var txt = document.getElementById('liveText');
  var upd = document.getElementById('updatedAt');
  if (state.source === 'live') {
    pill.className = 'live-pill live';
    txt.textContent = 'Live · Google Sheet';
  } else {
    pill.className = 'live-pill cached';
    txt.textContent = 'Cached snapshot · 2 Dec 2026';
  }
  if (state.updatedAt) {
    var d = state.updatedAt;
    upd.textContent = 'Last updated: ' + d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
}

/* ---------- equipment-area filter options (from the items actually loaded) ---------- */
function populateAreas() {
  var sel = document.getElementById('fTab');
  var counts = {};
  state.items.forEach(function (it) {
    counts[it.area] = (counts[it.area] || 0) + 1;
  });
  var cur = state.tab;
  sel.innerHTML = '<option value="all">All areas</option>';
  // Sheet order, so the list reads like the workbook. Tabs with no usable
  // item codes (e.g. Sheet32 until its codes are opened) are left out.
  TABS.forEach(function (t) {
    var display = t[1];
    var n = counts[display] || 0;
    if (n === 0) return;
    var opt = document.createElement('option');
    opt.value = display;
    opt.textContent = display + ' (' + n + ')';
    sel.appendChild(opt);
  });
  if (cur !== 'all' && !counts[cur]) state.tab = 'all';
  sel.value = state.tab;
}

/* ---------- filtering / sorting / pagination ---------- */
function stockLevel(it) {
  if (it.qty >= 5) return 'in';
  if (it.qty > 0) return 'low'; // fractional stock (e.g. 0.32 t) still counts as low, not out
  return 'out';
}
function filtered() {
  var q = state.q.trim().toLowerCase();
  var out = state.items.filter(function (it) {
    if (state.tab !== 'all' && it.area !== state.tab) return false;
    if (state.status !== 'all' && it.status !== state.status) return false;
    if (state.stock !== 'all' && stockLevel(it) !== state.stock) return false;
    if (q && it.desc.toLowerCase().indexOf(q) === -1 && it.code.toLowerCase().indexOf(q) === -1) return false;
    return true;
  });
  var s = state.sort;
  out.sort(function (a, b) {
    if (s === 'qty-desc') return b.qty - a.qty;
    if (s === 'qty-asc') return a.qty - b.qty;
    if (s === 'status') return a.status.localeCompare(b.status) || a.desc.localeCompare(b.desc);
    if (s === 'code') return a.code.localeCompare(b.code);
    return a.desc.localeCompare(b.desc);
  });
  return out;
}
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function badgeClass(st) {
  return st === 'Stock OK' ? 'ok' : st === 'PR Done' ? 'done' : st === 'PR Pending' ? 'pending' : 'needed';
}
function render() {
  // summary cards
  var tot = state.items.length, inn = 0, low = 0, out = 0, pn = 0, pd = 0, pp = 0;
  state.items.forEach(function (it) {
    if (it.qty >= 5) inn++; else if (it.qty > 0) low++; else out++;
    if (it.status === 'PR Needed') pn++;
    else if (it.status === 'PR Done') pd++;
    else if (it.status === 'PR Pending') pp++;
  });
  document.getElementById('cTotal').textContent = tot.toLocaleString('en-US');
  document.getElementById('cIn').textContent = inn.toLocaleString('en-US');
  document.getElementById('cLow').textContent = low.toLocaleString('en-US');
  document.getElementById('cOut').textContent = out.toLocaleString('en-US');
  document.getElementById('cPrNeeded').textContent = pn.toLocaleString('en-US');
  document.getElementById('cPrDone').textContent = pd.toLocaleString('en-US');
  document.getElementById('cPrPending').textContent = pp.toLocaleString('en-US');

  var list = filtered();
  var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  if (state.page > pages) state.page = pages;
  var start = (state.page - 1) * PAGE_SIZE;
  var slice = list.slice(start, start + PAGE_SIZE);
  var maxQty = 0;
  state.items.forEach(function (it) { if (it.qty > maxQty) maxQty = it.qty; });
  if (maxQty <= 0) maxQty = 1;

  var tb = document.getElementById('tbody');
  if (!slice.length) {
    tb.innerHTML = '<tr class="empty-row"><td colspan="6">No items match these filters. Try clearing the search or a filter.</td></tr>';
  } else {
    tb.innerHTML = slice.map(function (it) {
      var pct = Math.min(100, (it.qty / Math.max(5, Math.min(maxQty, 50))) * 100);
      var barCls = it.qty >= 5 ? 'ok' : it.qty > 0 ? 'low' : 'out';
      return '<tr>' +
        '<td class="desc">' + esc(it.desc) + '</td>' +
        '<td class="code" data-code="' + esc(it.code) + '" title="Click to copy item code">' + esc(it.code) + '</td>' +
        '<td class="num"><span class="qty-cell"><span class="qty-num">' + (Number.isInteger(it.qty) ? it.qty.toLocaleString('en-US') : it.qty.toLocaleString('en-US', { maximumFractionDigits: 2 })) + '</span>' +
        '<span class="qty-bar"><i class="' + barCls + '" style="width:' + pct + '%"></i></span></span></td>' +
        '<td class="loc">' + esc(it.loc || '—') + '</td>' +
        '<td class="area">' + esc(it.area) + '</td>' +
        '<td><span class="badge ' + badgeClass(it.status) + '">' + esc(it.status) + '</span></td>' +
        '</tr>';
    }).join('');
  }
  document.getElementById('resultCount').textContent =
    list.length.toLocaleString('en-US') + ' item' + (list.length === 1 ? '' : 's') +
    (list.length ? ' · showing ' + (start + 1).toLocaleString('en-US') + '–' + Math.min(start + PAGE_SIZE, list.length).toLocaleString('en-US') : '');

  // pager
  var pg = document.getElementById('pager');
  var html = '<button type="button" id="pgPrev"' + (state.page <= 1 ? ' disabled' : '') + '>← Prev</button>';
  html += '<span class="pg-info">Page ' + state.page + ' of ' + pages.toLocaleString('en-US') + '</span>';
  var win = [];
  var from = Math.max(1, state.page - 2), to = Math.min(pages, state.page + 2);
  if (from > 1) { win.push(1); if (from > 2) win.push('…'); }
  for (var p = from; p <= to; p++) win.push(p);
  if (to < pages) { if (to < pages - 1) win.push('…'); win.push(pages); }
  win.forEach(function (p) {
    if (p === '…') html += '<span class="pg-info">…</span>';
    else html += '<button type="button" data-page="' + p + '"' + (p === state.page ? ' class="cur"' : '') + '>' + p + '</button>';
  });
  html += '<button type="button" id="pgNext"' + (state.page >= pages ? ' disabled' : '') + '>Next →</button>';
  pg.innerHTML = html;
  var prev = document.getElementById('pgPrev');
  var nxt = document.getElementById('pgNext');
  if (prev) prev.onclick = function () { if (state.page > 1) { state.page--; render(); } };
  if (nxt) nxt.onclick = function () { if (state.page < pages) { state.page++; render(); } };
  pg.querySelectorAll('[data-page]').forEach(function (b) {
    b.onclick = function () { state.page = parseInt(b.getAttribute('data-page'), 10); render(); };
  });

  // active card
  document.querySelectorAll('.card').forEach(function (c) {
    var f = c.getAttribute('data-filter');
    var active = (f === 'all' && state.status === 'all' && state.stock === 'all') ||
      (f === 'in' && state.stock === 'in') || (f === 'low' && state.stock === 'low') ||
      (f === 'out' && state.stock === 'out') ||
      (f === 'pr-needed' && state.status === 'PR Needed') ||
      (f === 'pr-done' && state.status === 'PR Done') ||
      (f === 'pr-pending' && state.status === 'PR Pending');
    c.classList.toggle('active', !!active);
  });
}

/* ---------- wire up controls ---------- */
function bind() {
  var search = document.getElementById('search');
  var clearBtn = document.getElementById('clearSearch');
  var deb;
  search.addEventListener('input', function () {
    clearBtn.hidden = !search.value;
    clearTimeout(deb);
    deb = setTimeout(function () { state.q = search.value; state.page = 1; render(); }, 180);
  });
  clearBtn.addEventListener('click', function () {
    search.value = ''; state.q = ''; clearBtn.hidden = true; state.page = 1; render(); search.focus();
  });
  function sel(id, key) {
    document.getElementById(id).addEventListener('change', function (e) {
      state[key] = e.target.value; state.page = 1; render();
    });
  }
  sel('fTab', 'tab'); sel('fStatus', 'status'); sel('fStock', 'stock');
  document.getElementById('fSort').addEventListener('change', function (e) {
    state.sort = e.target.value; render();
  });
  document.querySelectorAll('.card').forEach(function (c) {
    c.addEventListener('click', function () {
      var f = c.getAttribute('data-filter');
      state.status = 'all'; state.stock = 'all';
      if (f === 'in') state.stock = 'in';
      else if (f === 'low') state.stock = 'low';
      else if (f === 'out') state.stock = 'out';
      else if (f === 'pr-needed') state.status = 'PR Needed';
      else if (f === 'pr-done') state.status = 'PR Done';
      else if (f === 'pr-pending') state.status = 'PR Pending';
      document.getElementById('fStatus').value = state.status;
      document.getElementById('fStock').value = state.stock;
      state.page = 1; render();
    });
  });
  document.querySelectorAll('thead th[data-sort]').forEach(function (th) {
    th.addEventListener('click', function () {
      var k = th.getAttribute('data-sort');
      var map = { desc: 'desc-asc', code: 'code', qty: 'qty-desc', status: 'status' };
      if (state.sort === 'qty-desc' && k === 'qty') state.sort = 'qty-asc';
      else state.sort = map[k] || 'desc-asc';
      document.getElementById('fSort').value = state.sort in { 'desc-asc': 1, 'qty-desc': 1, 'qty-asc': 1, 'status': 1 } ? state.sort : 'desc-asc';
      render();
    });
  });
  document.getElementById('tbody').addEventListener('click', function (e) {
    var td = e.target.closest('td.code');
    if (!td) return;
    var code = td.getAttribute('data-code');
    function done() { td.classList.add('copied'); td.textContent = code + ' ✓ copied'; setTimeout(function () { td.classList.remove('copied'); td.textContent = code; }, 1200); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(done, function () { fallbackCopy(code, done); });
    } else fallbackCopy(code, done);
  });
  document.getElementById('refreshBtn').addEventListener('click', function () {
    document.getElementById('liveText').textContent = 'Refreshing…';
    boot(true);
  });
}
function fallbackCopy(text, done) {
  var ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); done(); } catch (e) { /* ignore */ }
  document.body.removeChild(ta);
}

/* ---------- boot: snapshot first (fast, never blank), then live in background ---------- */
function boot(isRefresh) {
  var settled = 0;
  function bothDone() {
    settled++;
    if (settled < 2) return;
    if (!state.items.length) {
      document.getElementById('tbody').innerHTML =
        '<tr class="empty-row"><td colspan="6">Could not load the sheet or the cached snapshot. Please check your connection and refresh.</td></tr>';
      document.getElementById('liveText').textContent = 'Offline — could not load';
    }
  }
  // 1. Snapshot first — renders in ~1s so the page is never blank.
  loadSnapshot().then(function () {
    setLivePill(); state.page = 1; render();
  }).catch(function () { /* snapshot unavailable; live may still work */ })
    .then(bothDone);
  // 2. Live in the background — when it arrives, swap in the fresh numbers
  //    and flip the pill to "Live".
  loadLive().then(function () {
    setLivePill(); state.page = 1; render();
  }).catch(function () { /* live unavailable; keep the snapshot */ })
    .then(bothDone);
}
bind();
boot(false);
