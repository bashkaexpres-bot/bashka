/* Fuel Checker screen for the dispatch portal (admins only). Rules live in fuel-core.js. */
(function () {
  'use strict';
  var C = window.FuelCore;
  var S = { loaded: false, err: null, rows: [], tab: 'flags', range: '7', type: 'all', showChecked: false, maxGal: 150, upload: null, busy: false };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return window.escHtml ? window.escHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var say = function (m, t) { if (window.toast) window.toast(m, t || 'success'); };
  var usd = function (n) { return '$' + (Math.round(n * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var DAY = 86400000;

  try { var m = parseInt(localStorage.getItem('fuel_max_gal'), 10); if (m > 20 && m < 500) S.maxGal = m; } catch (e) { }

  function css() {
    if ($('fuel-style')) return;
    var s = document.createElement('style'); s.id = 'fuel-style';
    s.textContent = '.fu-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px;align-items:center}.fu-tab{padding:9px 16px;border-radius:8px;border:1px solid var(--border);background:transparent;color:var(--text2);cursor:pointer;font-weight:600;font-size:13px}.fu-tab.on{background:var(--accent,#d95f2a);color:#fff;border-color:transparent}.fu-hint{font-size:12px;color:var(--text3);margin:2px 0 12px}.fu-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:16px}.fu-card{border:1px solid var(--border2,var(--border));border-radius:10px;padding:12px}.fu-card b{display:block;font-size:24px}.fu-card span{font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:.04em}.fu-tag{display:inline-block;font-size:11px;font-weight:700;padding:2px 8px;border-radius:10px;color:#fff;white-space:nowrap}.fu-bad{background:#d64545}.fu-warn{background:#e8a020}.fu-info{background:#6b7280}.fu-chips{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}.fu-chip{padding:5px 12px;border-radius:14px;border:1px solid var(--border);cursor:pointer;font-size:12px;background:transparent;color:var(--text2)}.fu-chip.on{background:var(--text2);color:var(--bg,#fff)}.fu-why{font-size:12px;color:var(--text3)}.fu-hi{color:#d64545;font-weight:700}.fu-scroll{overflow-x:auto}';
    document.head.appendChild(s);
  }

  // ---------- data ----------
  function isMissingTable(e) { return e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache|Could not find the table/i.test(e.message || '')); }
  function fromDb(r) {
    var v = r.visit_at || '';
    return { tx_id: r.tx_id, visit_at: v, day: r.day || v.slice(0, 10), hour: v.slice(11, 16), status: r.status || 'Posted', last4: r.last4 || '', card_name: r.card_name || '', vehicle: r.vehicle || '', stop: r.stop || '', city: r.city || '', state: r.state || '', product: r.product || '', gallons: +r.gallons || 0, price: +r.price || 0, retail: +r.retail || 0, fuel_amount: +r.fuel_amount || 0, non_fuel: +r.non_fuel || 0, paid: +r.paid || 0, savings: +r.savings || 0, network: r.network || '', checked_at: r.checked_at, checked_by: r.checked_by };
  }
  async function load() {
    S.err = null;
    var out = [], from = 0, step = 1000;
    for (; ;) {
      var q = await sb.from('fuel_tx').select('*').order('visit_at', { ascending: false }).range(from, from + step - 1);
      if (q.error) { S.err = isMissingTable(q.error) ? 'setup' : (q.error.message || 'Could not load'); S.loaded = false; return false; }
      out = out.concat(q.data || []);
      if (!q.data || q.data.length < step || out.length >= 20000) break;
      from += step;
    }
    S.rows = out.map(fromDb); S.loaded = true; return true;
  }
  function latestDay() { var d = ''; S.rows.forEach(function (r) { if (r.day > d) d = r.day; }); return d; }
  function inRange() {
    if (S.range === 'all') return S.rows;
    var last = latestDay(); if (!last) return [];
    var p = last.split('-'), from = new Date(+p[0], +p[1] - 1, +p[2] - (parseInt(S.range, 10) - 1));
    var iso = from.getFullYear() + '-' + ('0' + (from.getMonth() + 1)).slice(-2) + '-' + ('0' + from.getDate()).slice(-2);
    return S.rows.filter(function (r) { return r.day >= iso; });
  }
  function run() { return C.analyze(inRange(), { maxGallons: S.maxGal }); }
  function open(a) { return a.flags.filter(function (f) { return f.level !== 'info' && !f.row.checked_at; }); }
  function me() { var e = $('sidebar-user'); return e ? e.textContent : ''; }

  // ---------- screen ----------
  function show() {
    css();
    var root = $('fuel-root'); if (!root) return;
    root.innerHTML = '<div class="loading">Loading...</div>';
    load().then(function () { render(); badge(); });
  }
  function tag(level, text) { return '<span class="fu-tag fu-' + level + '">' + esc(text) + '</span>'; }
  function btn(label, js, cls) { return '<button class="' + (cls || 'action-btn-neutral') + ' action-btn-sm" onclick="' + js + '">' + label + '</button>'; }
  function render() {
    var root = $('fuel-root'); if (!root) return;
    if (S.err === 'setup') { root.innerHTML = '<div class="panel"><div class="panel-body"><div class="modal-title" style="margin-bottom:8px">One-time setup needed</div><div style="font-size:14px;line-height:1.6;color:var(--text2)">The Fuel Checker table has not been created yet. Run <b>tools/fuel.sql</b> once in Supabase (SQL Editor), then open this screen again.</div></div></div>'; return; }
    if (S.err) { root.innerHTML = '<div class="panel"><div class="panel-body"><div class="empty">Error: ' + esc(S.err) + '</div></div></div>'; return; }
    var head = '<div class="fu-tabs">' + [['flags', 'Needs a look'], ['trucks', 'By truck'], ['all', 'All fills']].map(function (t) { return '<button class="fu-tab' + (S.tab === t[0] ? ' on' : '') + '" onclick="FUEL.tab(\'' + t[0] + '\')">' + t[1] + '</button>'; }).join('') +
      '<span style="margin-left:auto;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><select onchange="FUEL.range(this.value)" style="padding:8px;border-radius:8px;border:1px solid var(--border);background:transparent;color:inherit">' +
      [['7', 'Last 7 days'], ['14', 'Last 14 days'], ['30', 'Last 30 days'], ['all', 'Everything loaded']].map(function (o) { return '<option value="' + o[0] + '"' + (S.range === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
      '<label class="action-btn action-btn-sm" style="cursor:pointer">Upload Mudflap CSV<input type="file" accept=".csv,text/csv" style="display:none" onchange="FUEL.pick(this)"></label></span></div>';
    if (!S.rows.length) { root.innerHTML = head + upload() + '<div class="panel"><div class="panel-body"><div class="empty">No fuel data yet. In Mudflap, open the fleet dashboard, download the <b>All Transactions</b> report as CSV, then press <b>Upload Mudflap CSV</b>.</div></div></div>'; return; }
    var a = run(), t = a.totals, o = open(a);
    var cards = '<div class="fu-cards">' +
      card(usd(t.paid), 'Spent') + card(Math.round(t.gallons).toLocaleString(), 'Diesel gallons') + card(o.length, 'Need a look') + card(usd(t.overpay), 'Extra paid out of network') + card(usd(t.nonDieselPaid), 'Not diesel') + card(usd(t.fees), 'Fees on fills') + '</div>';
    var pend = t.pending ? '<div class="fu-hint">' + t.pending + ' charge' + (t.pending === 1 ? ' is' : 's are') + ' still pending at Mudflap. They get checked after they post. Upload the report again later to fill them in.</div>' : '';
    root.innerHTML = head + upload() + cards + pend + (S.tab === 'flags' ? viewFlags(a) : S.tab === 'trucks' ? viewTrucks(a) : viewAll());
  }
  function card(v, l) { return '<div class="fu-card"><b>' + v + '</b><span>' + l + '</span></div>'; }
  function upload() {
    var u = S.upload; if (!u) return '';
    return '<div class="panel" style="margin-bottom:16px;border-color:#e8a020"><div class="panel-body"><b>' + esc(u.name) + '</b>: ' + u.rows.length + ' charges, ' + esc(u.first) + ' to ' + esc(u.last) + '. ' + u.fresh + ' new, ' + u.known + ' already saved (they get refreshed). ' +
      btn(S.busy ? 'Saving...' : 'Save to portal', 'FUEL.save()', 'action-btn') + ' ' + btn('Cancel', 'FUEL.cancel()') + '</div></div>';
  }

  function viewFlags(a) {
    var list = a.flags.filter(function (f) { return f.level !== 'info' && (S.showChecked || !f.row.checked_at); });
    var chips = '<div class="fu-chips"><button class="fu-chip' + (S.type === 'all' ? ' on' : '') + '" onclick="FUEL.type(\'all\')">All (' + open(a).length + ')</button>' +
      Object.keys(C.FLAG_INFO).filter(function (k) { return C.FLAG_INFO[k].level !== 'info'; }).map(function (k) {
        var n = a.flags.filter(function (f) { return f.type === k && !f.row.checked_at; }).length; if (!n) return '';
        return '<button class="fu-chip' + (S.type === k ? ' on' : '') + '" onclick="FUEL.type(\'' + k + '\')">' + esc(C.FLAG_INFO[k].label) + ' (' + n + ')</button>';
      }).join('') + '<label style="font-size:12px;margin-left:8px;display:flex;gap:6px;align-items:center"><input type="checkbox"' + (S.showChecked ? ' checked' : '') + ' onchange="FUEL.checked(this.checked)"> Show checked</label></div>';
    var shown = list.filter(function (f) { return S.type === 'all' || f.type === S.type; });
    var h = chips;
    if (S.type !== 'all') h += '<div class="fu-hint">' + esc(C.FLAG_INFO[S.type].why) + '</div>';
    h += '<div style="margin-bottom:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">' + btn('Copy list for Mudflap', 'FUEL.copy()') + '<span class="fu-hint" style="margin:0">Copies the not-diesel and out-of-network charges so you can send them to Mudflap.</span>' +
      '<span style="margin-left:auto;font-size:12px;color:var(--text3)">Tank limit <input type="number" value="' + S.maxGal + '" min="20" max="500" style="width:70px;padding:4px;border-radius:6px;border:1px solid var(--border);background:transparent;color:inherit" onchange="FUEL.maxGal(this.value)"> gal</span></div>';
    if (!shown.length) return h + '<div class="panel"><div class="panel-body"><div class="empty">Nothing needs a look. Good.</div></div></div>';
    h += '<div class="panel fu-scroll"><table class="data-table"><thead><tr><th>Flag</th><th>When</th><th>Truck / card</th><th>Where</th><th>Details</th><th></th></tr></thead><tbody>';
    shown.slice(0, 400).forEach(function (f) {
      var r = f.row;
      h += '<tr' + (r.checked_at ? ' style="opacity:.55"' : '') + '><td>' + tag(f.level, C.FLAG_INFO[f.type].label) + '</td><td style="white-space:nowrap">' + esc(r.visit_at) + '</td><td>' + esc(r.vehicle || '(no truck)') + '<div class="fu-why">' + esc(r.card_name) + (r.last4 ? ' …' + esc(r.last4) : '') + '</div></td><td>' + esc(r.stop) + '</td><td>' + esc(f.detail) + (f.extra ? '<div class="fu-why">About ' + usd(f.extra) + ' extra</div>' : '') + '</td><td>' + (r.checked_at ? '<span class="fu-why">Checked</span>' : btn('Mark checked', 'FUEL.check(\'' + esc(r.tx_id) + '\')')) + '</td></tr>';
    });
    h += '</tbody></table></div>';
    if (shown.length > 400) h += '<div class="fu-hint">Showing the first 400 of ' + shown.length + '.</div>';
    return h;
  }
  function viewTrucks(a) {
    var h = '<div class="fu-hint">Diesel fills only. A red price per gallon is more than 10% above the fleet average ($' + a.totals.fleetPpg.toFixed(2) + ').</div><div class="panel fu-scroll"><table class="data-table"><thead><tr><th>Truck</th><th>Fills</th><th>Gallons</th><th>Fuel cost</th><th>Per gallon</th><th>Out of network</th><th>Flagged</th></tr></thead><tbody>';
    a.trucks.forEach(function (t) {
      h += '<tr><td>' + esc(t.truck) + '</td><td>' + t.fills + '</td><td>' + t.gallons.toFixed(1) + '</td><td>' + usd(t.fuel) + '</td><td class="' + (t.high ? 'fu-hi' : '') + '">' + (t.fills ? '$' + t.ppg.toFixed(2) : '—') + '</td><td>' + (t.out || '') + '</td><td>' + (t.flagged || '') + '</td></tr>';
    });
    return h + '</tbody></table></div>';
  }
  function viewAll() {
    var rows = inRange().slice().sort(function (x, y) { return x.visit_at < y.visit_at ? 1 : -1; });
    var h = '<div class="panel fu-scroll"><table class="data-table"><thead><tr><th>When</th><th>Truck / card</th><th>Where</th><th>Product</th><th>Gallons</th><th>$/gal</th><th>Paid</th><th>Network</th></tr></thead><tbody>';
    rows.slice(0, 500).forEach(function (r) {
      h += '<tr><td style="white-space:nowrap">' + esc(r.visit_at) + '</td><td>' + esc(r.vehicle || r.card_name) + '</td><td>' + esc(r.stop) + '</td><td>' + esc(r.product || (r.status + '')) + '</td><td>' + (r.gallons ? r.gallons.toFixed(1) : '') + '</td><td>' + (r.price ? '$' + r.price.toFixed(2) : '') + '</td><td>' + usd(r.paid) + '</td><td>' + esc(r.network) + '</td></tr>';
    });
    return h + '</tbody></table></div>' + (rows.length > 500 ? '<div class="fu-hint">Showing the first 500 of ' + rows.length + '.</div>' : '');
  }

  // ---------- actions ----------
  function pick(input) {
    var f = input.files && input.files[0]; input.value = '';
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      var p = C.parseMudflap(String(rd.result || ''));
      if (!p.ok) { say(p.error, 'error'); return; }
      if (!p.rows.length) { say('No charges found in that file.', 'error'); return; }
      var known = {}; S.rows.forEach(function (r) { known[r.tx_id] = 1; });
      var days = p.rows.map(function (r) { return r.day; }).filter(Boolean).sort();
      S.upload = { name: f.name, rows: p.rows, first: days[0] || '', last: days[days.length - 1] || '', known: p.rows.filter(function (r) { return known[r.tx_id]; }).length };
      S.upload.fresh = p.rows.length - S.upload.known;
      render();
    };
    rd.onerror = function () { say('Could not read that file.', 'error'); };
    rd.readAsText(f);
  }
  async function save() {
    var u = S.upload; if (!u || S.busy) return;
    S.busy = true; render();
    var recs = u.rows.map(function (r) { return { tx_id: r.tx_id, visit_at: r.visit_at, day: r.day || null, posted_on: r.posted, status: r.status, last4: r.last4, card_name: r.card_name, vehicle: r.vehicle, stop: r.stop, city: r.city, state: r.state, product: r.product, gallons: r.gallons, price: r.price, retail: r.retail, fuel_amount: r.fuel_amount, non_fuel: r.non_fuel, paid: r.paid, savings: r.savings, network: r.network }; });
    var err = null;
    for (var i = 0; i < recs.length && !err; i += 200) {
      var q = await sb.from('fuel_tx').upsert(recs.slice(i, i + 200), { onConflict: 'tx_id' });
      if (q.error) err = q.error;
    }
    S.busy = false;
    if (err) { say(isMissingTable(err) ? 'Run tools/fuel.sql in Supabase first.' : 'Could not save: ' + (err.message || 'error'), 'error'); render(); return; }
    try { logActivity('fuel_upload', 'fuel', null, { file: u.name, charges: u.rows.length }); } catch (e) { }
    S.upload = null; say('Saved ' + recs.length + ' charges.');
    await load(); render(); badge();
  }
  async function check(id) {
    var q = await sb.from('fuel_tx').update({ checked_by: me(), checked_at: new Date().toISOString() }).eq('tx_id', id);
    if (q.error) { say('Could not mark it: ' + (q.error.message || 'error'), 'error'); return; }
    S.rows.forEach(function (r) { if (r.tx_id === id) { r.checked_at = new Date().toISOString(); r.checked_by = me(); } });
    render(); badge();
  }
  function copy() {
    var txt = C.disputeText(run().flags.filter(function (f) { return !f.row.checked_at; }));
    if (!txt) { say('Nothing to copy.', 'error'); return; }
    var done = function () { say('Copied. Paste it into an email to Mudflap.'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, function () { say('Could not copy.', 'error'); }); else say('Could not copy.', 'error');
  }
  async function badge() {
    var b = $('fuel-badge'); if (!b) return;
    if (!S.loaded) { var ok = await load(); if (!ok) return; }
    var keep = S.range; S.range = '7'; var n = open(run()).length; S.range = keep;
    if (n) { b.textContent = n; b.style.display = 'inline-block'; } else b.style.display = 'none';
  }

  window.FUEL = {
    show: show, tab: function (t) { S.tab = t; render(); }, range: function (v) { S.range = v; render(); badge(); }, type: function (t) { S.type = t; render(); }, checked: function (v) { S.showChecked = !!v; render(); },
    pick: pick, save: save, cancel: function () { S.upload = null; render(); }, check: check, copy: copy,
    maxGal: function (v) { var n = parseInt(v, 10); if (n > 20 && n < 500) { S.maxGal = n; try { localStorage.setItem('fuel_max_gal', String(n)); } catch (e) { } render(); } }
  };
  // fill the sidebar badge once the admin is signed in
  setTimeout(function () { if ($('fuel-badge') && typeof myRole !== 'undefined' && myRole === 'admin') badge(); }, 4000);
})();
