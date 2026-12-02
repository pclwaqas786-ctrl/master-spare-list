/* Master Spare List — RM Electrical (Naveena Group)
   READ-ONLY dashboard. It only reads the public Google Sheet via the
   gviz JSONP endpoint; it never writes to the sheet.
   Live data:  Chart of Inventory (master) + PR sheet.
   Fallback:   chart-snapshot.json (cleaned Chart, 2 Dec 2026).
   Note: gviz sends no CORS header, so fetch() is blocked in the browser.
   We load it as a <script> (JSONP) instead — that is the standard way to
   read a public sheet client-side without auth. */
'use strict';

var SHEET_ID = '1JeJnZPkDVePPoTe5A3aVmeb1mZMYFBFcdzAwMPOxFg4';
var PR_SHEET_ID = '19Xcr0iqNyz1tOVwbkHtqkj9vSB0FK_6JOpWWwilCZf4';
var PAGE_SIZE = 50;

/* Equipment tabs: [gviz sheet name, display name, item-code column].
   Exact sheet names matter — gviz silently falls back to the first sheet
   when the name does not match, so these come from the sheet metadata. */
var TABS = [
  ['Sheet30', 'General Electrical', 'B'],
  ['PT MOTORS UPDATED', 'PT Motors', 'D'],
  ['PT DRIVES UPDATED', 'PT Drives', 'C'],
  ['PT INSTRUMENTS', 'PT Instruments', 'C'],
  ['ELIND IH', 'ELIND IH', 'C'],
  ['ET IH UPDATED', 'ET IH', 'D'],
  ['RHF KATHURIYA DRIVES', 'RHF Kathuriya Drives', 'C'],
  ['RHF INSTRUMENTS', 'RHF Instruments', 'D'],
  ['RHF PLC CARDS', 'RHF PLC Cards', 'C'],
  ['RHF MCC', 'RHF MCC', 'C'],
  ['CRANES SPARES', 'Crane Spares', 'C'],
  ['Sheet31', 'Crane Spares (Working)', 'C'],
  ['CRANES MAGNET PANEL', 'Crane Magnet Panel', 'C'],
  ['CRANE NEWSHED MAGNET', 'Crane Newshed Magnet', 'C'],
  ['COMPRESSOR SPARES', 'Compressor Spares', 'C'],
  ['Chiller Area', 'Chiller Area', 'C'],
  ['BM SUN BISTRA', 'BM Sun Bistra', 'C'],
  ['BM BOLONG', 'BM Bolong', 'C'],
  ['CNC/LATHE', 'CNC / Lathe', 'C'],
  ['Water Complex', 'Water Complex', 'C'],
  ['WTP', 'WTP', 'C'],
  ['Scale Pit Panel', 'Scale Pit Panel', 'C'],
  ['AC Items List', 'AC Items', 'C'],
  ['GENERAL SPARES', 'General Spares', 'C'],
  ['Sheet32', 'Drawing Items (IT–UK)', 'G'],
  ['Store physical Quantity sheet', 'Store Physical Qty', 'C']
];

var state = {
  items: [],          // {code, desc, qty, loc, cat, status}
  areaMap: new Map(), // item code -> Set of equipment-area display names (survives item swaps)
  source: 'loading',  // 'live' | 'cached'
  updatedAt: null,
  tabLoaded: 0,
  tabTotal: TABS.length,
  q: '', cat: 'all', tab: 'all', status: 'all', stock: 'all',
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

/* ---------- category (same keyword rules as the cleaned Chart) ---------- */
function categoryOf(desc) {
  var d = (desc || '').toLowerCase();
  var has = function (list) { for (var i = 0; i < list.length; i++) if (d.indexOf(list[i]) !== -1) return true; return false; };
  if (has(['brick', 'castable', 'ramming', 'silica', 'alumina', 'refractor', 'lining', 'fireclay', 'magnesia', 'chrome'])) return 'Refractory';
  if (has(['billet', 'scrap', 'stainless steel', 'aluminium', 'aluminum', 'brass', 'copper', 'sikka', 'bullet', 'headcut', 'endcut', 'ingot', 'coil', 'rebar', 'deformed', 'tmt', 'ms ', 'm.s.'])) return 'Raw Material';
  if (has(['motor', 'drive', 'transformer', 'relay', 'contactor', 'switch', 'cable', 'plc', 'sensor', 'instrument', 'breaker', 'fuse', 'panel', 'fan', 'heater', 'thermocouple', 'vfd', 'inverter', 'starter', 'siemens', 'sinamics', 'powerflex', 'push button', 'lamp', 'socket', 'mccb', 'elcb', 'ct ', 'pt ', 'transducer', 'encoder', 'solenoid', 'thyristor'])) return 'Electrical';
  if (has(['bearing', 'pump', 'valve', 'pipe', 'grease', 'gear', 'coupling', 'belt', 'gasket', 'seal', 'flange', 'hydraulic', 'pneumatic'])) return 'Mechanical';
  return 'General';
}

/* ---------- PR status ---------- */
function prStatusFor(qty, code, prMap) {
  if (qty >= 5) return 'Stock OK';
  var s = prMap.get((code || '').trim());
  if (s === 'Approved & Received' || s === 'Approved & Recieved') return 'PR Done';
  if (s === 'Approved & Pending') return 'PR Pending';
  return 'PR Needed';
}

/* ---------- build items from Chart rows ---------- */
function buildItems(chartRows, prMap) {
  var byCode = new Map();
  for (var i = 0; i < chartRows.length; i++) {
    var r = chartRows[i];
    var code = (cellVal(r, 0) || '').toString().trim();
    if (!code) continue;
    var desc = (cellVal(r, 1) || '').toString().trim();
    var qty = num(cellVal(r, 2));
    var loc = (cellVal(r, 3) || '').toString().trim();
    var it = byCode.get(code);
    if (!it) {
      it = { code: code, desc: desc, qty: 0, locs: [], cat: '', status: '' };
      byCode.set(code, it);
    }
    it.qty += qty;
    if (loc && loc !== 'None' && it.locs.indexOf(loc) === -1) it.locs.push(loc);
    if (!it.desc && desc) it.desc = desc;
  }
  var items = [];
  byCode.forEach(function (it) {
    it.loc = it.locs.join('; ');
    it.cat = categoryOf(it.desc);
    it.status = prStatusFor(it.qty, it.code, prMap);
    items.push(it);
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

function loadSnapshot() {
  return fetch('chart-snapshot.json').then(function (res) {
    if (!res.ok) throw new Error('snapshot missing');
    return res.json();
  }).then(function (snap) {
    var items = (snap.rows || []).map(function (r) {
      var qty = num(r[2]);
      // r[5] is the PR status captured at snapshot time (from the live PR sheet).
      // Fall back to the qty rule only for old snapshots without it.
      var status = r[5] || (qty >= 5 ? 'Stock OK' : 'PR Needed');
      return {
        code: String(r[0]), desc: String(r[1] || ''), qty: qty,
        loc: String(r[3] || ''), cat: String(r[4] || 'General'),
        status: status
      };
    });
    state.items = items;
    state.source = 'cached';
    state.updatedAt = snap.generated ? new Date(snap.generated + 'T00:00:00+05:00') : null;
    return true;
  });
}

function loadLive() {
  return Promise.all([gviz(SHEET_ID, 'Chart of Inventory', 1), loadPRMap()])
    .then(function (res) {
      var chart = res[0], prMap = res[1];
      state.items = buildItems(chart.rows || [], prMap);
      state.source = 'live';
      state.updatedAt = new Date();
      return true;
    });
}

function setLivePill() {
  var pill = document.getElementById('livePill');
  var dot = document.getElementById('liveDot');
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

/* ---------- equipment-tab membership ---------- */
/* Primary source: precomputed tab-membership.json (built from the live sheet,
   ships with the site, loads instantly). Live gviz refresh runs in the
   background and updates the counts if the sheet changed. */
function upsertTabOption(display, count) {
  var sel = document.getElementById('fTab');
  var opt = null;
  for (var i = 0; i < sel.options.length; i++) {
    if (sel.options[i].value === display) { opt = sel.options[i]; break; }
  }
  if (!opt) {
    opt = document.createElement('option');
    opt.value = display;
    sel.appendChild(opt);
  }
  opt.textContent = display + ' (' + count + ')';
}
function applyTabCodes(display, codes) {
  // Count only codes that are in the current item list; add them to the area map.
  var itemCodes = new Set();
  state.items.forEach(function (it) { itemCodes.add(it.code); });
  var inItems = 0;
  codes.forEach(function (code) {
    if (!itemCodes.has(code)) return;
    inItems++;
    var s = state.areaMap.get(code);
    if (!s) { s = new Set(); state.areaMap.set(code, s); }
    s.add(display);
  });
  if (inItems > 0) upsertTabOption(display, inItems);
  return inItems;
}
function loadTabMembership() {
  // 1. Precomputed file first (instant, reliable).
  fetch('tab-membership.json').then(function (res) {
    if (!res.ok) throw new Error('no tab file');
    return res.json();
  }).then(function (data) {
    var tabs = data.tabs || {};
    Object.keys(tabs).forEach(function (display) {
      applyTabCodes(display, tabs[display] || []);
    });
    render();
  }).catch(function () { /* no precomputed file; live refresh below is the only source */ });
  // 2. Live refresh in the background (updates counts if the sheet changed).
  var CONC = 6, idx = 0, done = 0;
  function next() {
    if (idx >= TABS.length) return;
    var t = TABS[idx++];
    var headers = (t[0] === 'Sheet30') ? 0 : 1; // Sheet30 has no header row in the original
    gviz(SHEET_ID, t[0], headers, 'select ' + t[2]).then(function (table) {
      var codes = [];
      (table.rows || []).forEach(function (r) {
        var v = (cellVal(r, 0) || '').toString().trim();
        if (v && v.toLowerCase().indexOf('need') === -1 && v.toLowerCase().indexOf('item code') === -1) codes.push(v);
      });
      applyTabCodes(t[1], codes);
    }).catch(function () { /* tab unreadable: skip silently */ })
      .finally(function () {
        done++; state.tabLoaded = done;
        if (done === TABS.length) render();
        next();
      });
  }
  for (var i = 0; i < CONC; i++) next();
}

/* ---------- filtering / sorting / pagination ---------- */
function stockLevel(it) {
  if (it.qty >= 5) return 'in';
  if (it.qty > 0) return 'low'; // fractional stock (e.g. 0.32 t of steel) still counts as low, not out
  return 'out';
}
function filtered() {
  var q = state.q.trim().toLowerCase();
  var out = state.items.filter(function (it) {
    if (state.cat !== 'all' && it.cat !== state.cat) return false;
    if (state.tab !== 'all') {
      var areas = state.areaMap.get(it.code);
      if (!areas || !areas.has(state.tab)) return false;
    }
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
    if (s === 'cat') return a.cat.localeCompare(b.cat) || a.desc.localeCompare(b.desc);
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
    tb.innerHTML = '<tr class="empty-row"><td colspan="7">No items match these filters. Try clearing the search or a filter.</td></tr>';
  } else {
    tb.innerHTML = slice.map(function (it) {
      var pct = Math.min(100, (it.qty / Math.max(5, Math.min(maxQty, 50))) * 100);
      var barCls = it.qty >= 5 ? 'ok' : it.qty > 0 ? 'low' : 'out';
      var aSet = state.areaMap.get(it.code);
      var areas = aSet && aSet.size ? Array.from(aSet).slice(0, 2).join(', ') + (aSet.size > 2 ? ' +' + (aSet.size - 2) : '') : '—';
      return '<tr>' +
        '<td class="desc">' + esc(it.desc) + '</td>' +
        '<td class="code" data-code="' + esc(it.code) + '" title="Click to copy item code">' + esc(it.code) + '</td>' +
        '<td>' + esc(it.cat) + '</td>' +
        '<td class="num"><span class="qty-cell"><span class="qty-num">' + (Number.isInteger(it.qty) ? it.qty.toLocaleString('en-US') : it.qty.toLocaleString('en-US', { maximumFractionDigits: 2 })) + '</span>' +
        '<span class="qty-bar"><i class="' + barCls + '" style="width:' + pct + '%"></i></span></span></td>' +
        '<td class="loc">' + esc(it.loc || '—') + '</td>' +
        '<td class="area">' + esc(areas) + '</td>' +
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
  sel('fCategory', 'cat'); sel('fTab', 'tab'); sel('fStatus', 'status'); sel('fStock', 'stock');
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
      var map = { desc: 'desc-asc', code: 'code', cat: 'cat', qty: 'qty-desc', status: 'status' };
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
        '<tr class="empty-row"><td colspan="7">Could not load the sheet or the cached snapshot. Please check your connection and refresh.</td></tr>';
      document.getElementById('liveText').textContent = 'Offline — could not load';
    }
  }
  // 1. Snapshot first — renders in ~1s so the page is never blank, and the
  //    equipment-area loading starts right away instead of waiting on live.
  loadSnapshot().then(function () {
    setLivePill(); state.page = 1; render();
    if (!isRefresh) loadTabMembership();
  }).catch(function () { /* snapshot unavailable; live may still work */ })
    .then(bothDone);
  // 2. Live in the background — when it arrives, swap in the fresh numbers
  //    and flip the pill to "Live". The area map survives the swap.
  loadLive().then(function () {
    setLivePill(); state.page = 1; render();
  }).catch(function () { /* live unavailable; keep the snapshot */ })
    .then(bothDone);
}
bind();
boot(false);
