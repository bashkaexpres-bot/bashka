/* Invoices screen (admins only): weekly Best Link invoice, payment tracker, rate card, and the check of their weekly statement.
   Rules live in invoice-core.js. */
(function () {
  'use strict';
  var C = window.InvCore, IC = C;
  var S = { loaded: false, err: null, card: [], inv: [], od: [], tab: 'list', cur: null, review: null, busy: false, fscDefault: null };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var say = function (m, t) { if (window.toast) window.toast(m, t || 'success'); };
  var usd = C.money, r2 = function (n) { return Math.round((+n || 0) * 100) / 100; };
  var DAYS = C.DAYS;

  function css() {
    if ($('inv-style')) return;
    var s = document.createElement('style'); s.id = 'inv-style';
    s.textContent = '.iv-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px}.iv-tab{padding:9px 16px;border-radius:8px;border:1px solid var(--border);background:transparent;color:var(--text2);cursor:pointer;font-weight:600;font-size:13px}.iv-tab.on{background:var(--accent,#d95f2a);color:#fff;border-color:transparent}.iv-hint{font-size:12px;color:var(--text3);margin:2px 0 12px}.iv-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:16px}.iv-card{border:1px solid var(--border2,var(--border));border-radius:10px;padding:12px}.iv-card b{display:block;font-size:22px}.iv-card span{font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:.04em}.iv-tag{display:inline-block;font-size:11px;font-weight:700;padding:2px 8px;border-radius:10px;color:#fff;white-space:nowrap}.iv-bad{background:#d64545}.iv-warn{background:#e8a020}.iv-info{background:#6b7280}.iv-ok{background:#2f9e5f}.iv-scroll{overflow-x:auto}.iv-in{width:68px;padding:4px;border:1px solid var(--border);border-radius:6px;background:transparent;color:var(--text);text-align:right}.iv-name{min-width:230px}.iv-num{text-align:right;white-space:nowrap}.iv-row-off{opacity:.45}.iv-od{background:rgba(255,214,10,.14)}.iv-odbox{border:1px solid #e8a020;background:rgba(255,214,10,.10);border-radius:10px;padding:12px;margin:12px 0}.iv-sec{margin:18px 0 8px;font-weight:700}.iv-box{border:1px solid var(--border);border-radius:10px;padding:12px;margin-bottom:12px}@media print{.dash-sidebar,.dash-header,.iv-noprint{display:none!important}}';
    document.head.appendChild(s);
  }
  function btn(label, js, cls) { return '<button class="' + (cls || 'action-btn-neutral') + ' action-btn-sm" onclick="' + js + '">' + label + '</button>'; }
  function tag(l, t) { return '<span class="iv-tag iv-' + l + '">' + esc(t) + '</span>'; }
  function me() { var e = $('sidebar-user'); return e ? e.textContent : ''; }
  function isMissing(e) { return e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache|Could not find the table/i.test(e.message || '')); }
  function iso(d) { var m = d.getMonth() + 1, dd = d.getDate(); return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (dd < 10 ? '0' : '') + dd; }
  function pd(s) { var p = String(s).slice(0, 10).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addD(s, n) { var d = pd(s); d.setDate(d.getDate() + n); return iso(d); }
  function us(s) { if (!s) return ''; var d = pd(s); return (d.getMonth() + 1) + '/' + d.getDate() + '/' + d.getFullYear(); }
  function sunday(d) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - x.getDay()); return iso(x); }
  function sum(a) { return a.reduce(function (s, x) { return s + (+x || 0); }, 0); }

  // ---------- data ----------
  async function load() {
    S.err = null;
    var a = await sb.from('invoice_rates').select('*').order('sort', { ascending: true }).order('id', { ascending: true });
    if (a.error) { S.err = isMissing(a.error) ? 'setup' : (a.error.message || 'Could not load'); S.loaded = false; return false; }
    var b = await sb.from('customer_invoices').select('*').order('period_start', { ascending: false });
    if (b.error) { S.err = isMissing(b.error) ? 'setup' : (b.error.message || 'Could not load'); S.loaded = false; return false; }
    var c = await sb.from('ondemand_runs').select('*').order('run_date', { ascending: false });
    S.od = c.error ? [] : (c.data || []); S.odMissing = !!c.error;
    S.card = (a.data || []).map(function (r) { return { id: r.id, sort: r.sort, route_name: r.route_name, code: r.code || '', acct_code: r.acct_code || '', hub_alloc: r.hub_alloc || '', daily: (r.daily || []).map(Number), fsc_pct: +r.fsc_pct || 0, active: r.active !== false }; });
    S.inv = b.data || []; S.loaded = true; return true;
  }
  function show() {
    css(); var root = $('inv-root'); if (!root) return;
    root.innerHTML = '<div class="loading">Loading...</div>';
    load().then(render);
  }
  function setup() {
    return '<div class="iv-box"><b>One-time setup needed</b><p class="iv-hint">The invoice tables are not in the database yet. Ask Claude to run the setup, then press Reload.</p>' + btn('Reload', 'INV.show()', 'action-btn') + '</div>';
  }
  function render() {
    var root = $('inv-root'); if (!root) return;
    if (S.err === 'setup') { root.innerHTML = setup(); return; }
    if (S.err) { root.innerHTML = '<div class="iv-box">' + esc(S.err) + ' ' + btn('Try again', 'INV.show()') + '</div>'; return; }
    var tabs = [['list', 'Invoices'], ['edit', S.cur ? 'Invoice ' + us(S.cur.period_start) : 'New invoice'], ['od', 'On-demand'], ['check', 'Check their statement'], ['card', 'Rate card']];
    var h = '<div class="iv-tabs iv-noprint">' + tabs.map(function (t) { return '<button class="iv-tab' + (S.tab === t[0] ? ' on' : '') + '" onclick="INV.tab(\'' + t[0] + '\')">' + esc(t[1]) + '</button>'; }).join('') + '</div>';
    h += S.tab === 'list' ? list() : S.tab === 'edit' ? edit() : S.tab === 'check' ? check() : S.tab === 'od' ? odView() : cardView();
    root.innerHTML = h;
  }

  // ---------- list / tracker ----------
  function list() {
    var rows = S.inv, today = new Date();
    var owed = 0, late = 0, lateAmt = 0, waiting = 0;
    rows.forEach(function (r) { var p = C.payment(r, today); if (p.state === 'late') { late++; lateAmt += +r.total; } if (p.state !== 'paid') owed += +r.total; });
    var miss = C.missingWeeks(rows, today);
    var h = '<div class="iv-cards"><div class="iv-card"><b>' + usd(owed) + '</b><span>Not paid yet</span></div><div class="iv-card"><b>' + late + '</b><span>Late (' + usd(lateAmt) + ')</span></div><div class="iv-card"><b>' + rows.length + '</b><span>Invoices saved</span></div><div class="iv-card iv-od"><b>' + usd(C.ondemandTotals(S.od).unbilled) + '</b><span>On-demand not billed yet</span></div></div>';
    h += '<div class="iv-noprint" style="margin-bottom:12px">' + btn('+ New weekly invoice', 'INV.newWeek()', 'action-btn') + '</div>';
    if (miss.length) h += '<div class="iv-box">No invoice saved for the week of ' + miss.map(function (m) { return '<a href="#" onclick="INV.newWeek(\'' + m + '\');return false">' + us(m) + '</a>'; }).join(', ') + '.</div>';
    if (!rows.length) return h + '<div class="iv-hint">No invoices yet. Press "+ New weekly invoice".</div>';
    h += '<div class="iv-scroll"><table class="data-table"><thead><tr><th>Week</th><th class="iv-num">Invoice total</th><th>Status</th><th>Payment</th><th class="iv-num">Their payment</th><th></th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var p = C.payment(r, today), lv = p.state === 'paid' ? 'ok' : p.state === 'late' ? 'bad' : 'info';
      var rev = r.statement && r.statement.review, pa = r.paid_amount == null ? '' : usd(r.paid_amount), diff = r.paid_amount == null ? '' : r2(r.paid_amount - r.total);
      h += '<tr><td>' + us(r.period_start) + ' – ' + us(r.period_end) + '</td><td class="iv-num">' + usd(r.total) + '</td><td>' + esc(r.status) + '</td><td>' + tag(lv, p.label) + '</td><td class="iv-num">' + pa + (diff !== '' && Math.abs(diff) > 0.005 ? ' <span class="iv-tag iv-' + (diff < 0 ? 'bad' : 'warn') + '">' + (diff < 0 ? 'short ' : 'over ') + usd(Math.abs(diff)) + '</span>' : '') + (rev && rev.bad ? ' ' + tag('bad', rev.bad + ' to check') : '') + '</td><td class="iv-noprint">' + btn('Open', "INV.open('" + r.id + "')") + '</td></tr>';
    });
    return h + '</tbody></table></div>';
  }

  // ---------- editor ----------
  function blankInvoice(start) {
    var lines = S.card.filter(function (c) { return c.active; }).map(function (c) { return { name: c.route_name, code: c.code, acct: c.acct_code, hub: c.hub_alloc, daily: c.daily.slice(), fsc_pct: c.fsc_pct, kind: 'route' }; });
    return { id: null, customer: 'Best Link', period_start: start, period_end: addD(start, 6), status: 'draft', lines: lines, sent_on: null, expected_pay: null, paid_on: null, paid_amount: null, statement: null, note: '' };
  }
  function lineTotal(l) { return r2(sum(l.daily)); }
  function totals(inv) {
    var base = 0, fsc = 0; inv.lines.forEach(function (l) { var t = sum(l.daily); base += t; fsc += t * (+l.fsc_pct || 0); });
    return { base: r2(base), fsc: r2(fsc), total: r2(base + fsc) };
  }
  function newWeek(start) {
    var d = start || sunday(new Date(Date.now() - 7 * 86400000));
    var ex = S.inv.filter(function (r) { return r.period_start === d; })[0];
    if (ex) return open(ex.id);
    S.cur = blankInvoice(d); S.tab = 'edit'; render();
  }
  function open(id) {
    var r = S.inv.filter(function (x) { return x.id === id; })[0]; if (!r) return;
    S.cur = JSON.parse(JSON.stringify(r)); S.cur.lines = S.cur.lines || []; S.tab = 'edit'; render();
  }
  function edit() {
    var inv = S.cur;
    if (!inv) return '<div class="iv-hint">Pick an invoice from the list, or press "+ New weekly invoice".</div>';
    var t = totals(inv), p = C.payment(inv, new Date());
    var h = '<div class="iv-box iv-noprint"><label>Week starting (Sunday) <input type="date" id="iv-start" value="' + inv.period_start + '" ' + (inv.id ? 'disabled' : 'onchange="INV.setStart(this.value)"') + '></label> <span class="iv-hint">to ' + us(inv.period_end) + '</span> &nbsp; ' + btn('Copy last week\'s invoice', 'INV.copyLast()') + '</div>';
    h += '<div class="iv-hint iv-noprint">Everything is filled in with the normal rate and days. Only change what was different this week (type 0 for a day the route did not run).</div>';
    h += '<div class="iv-scroll"><table class="data-table"><thead><tr><th>Route</th>' + DAYS.map(function (d) { return '<th class="iv-num">' + d + '</th>'; }).join('') + '<th class="iv-num">Total</th><th class="iv-num">FSC %</th><th class="iv-num">FSC</th></tr></thead><tbody>';
    inv.lines.forEach(function (l, i) {
      var lt = lineTotal(l);
      h += '<tr class="' + (lt === 0 ? 'iv-row-off' : '') + '"><td class="iv-name">' + (l.kind === 'variable' ? '<input class="iv-in iv-name" style="text-align:left;width:230px" value="' + esc(l.name) + '" onchange="INV.setName(' + i + ',this.value)">' : esc(l.name)) + (l.code ? ' <span class="iv-hint">' + esc(l.code) + '</span>' : '') + '</td>';
      for (var d = 0; d < 7; d++) h += '<td><input class="iv-in" type="number" step="0.01" value="' + (l.daily[d] || 0) + '" onchange="INV.setDay(' + i + ',' + d + ',this.value)"></td>';
      h += '<td class="iv-num" id="iv-lt-' + i + '">' + usd(lt) + '</td><td><input class="iv-in" type="number" step="1" value="' + Math.round((+l.fsc_pct || 0) * 100) + '" onchange="INV.setFsc(' + i + ',this.value)" style="width:52px"></td><td class="iv-num" id="iv-lf-' + i + '">' + usd(lt * (+l.fsc_pct || 0)) + '</td></tr>';
    });
    h += '</tbody></table></div>';
    h += '<div class="iv-noprint" style="margin:10px 0">' + btn('+ Add a one-off line (extra delivery, special run)', 'INV.addLine()') + '</div>';
    h += '<div class="iv-cards" id="iv-totals">' + totalsHtml(t) + '</div>';
    h += odBox(inv.period_start);
    h += '<div class="iv-box iv-noprint"><div class="iv-sec" style="margin-top:0">Status: ' + esc(inv.status) + (inv.id ? ' · ' + tag(p.state === 'paid' ? 'ok' : p.state === 'late' ? 'bad' : 'info', p.label) : '') + '</div>';
    h += '<label>Note <input id="iv-note" style="width:60%" value="' + esc(inv.note || '') + '" onchange="INV.setNote(this.value)"></label><br><br>';
    h += btn('Save invoice', 'INV.save()', 'action-btn') + ' ';
    if (inv.id) {
      h += btn('Mark as sent', 'INV.mark(\'sent\')') + ' ' + btn('Mark as paid', 'INV.mark(\'paid\')') + ' ';
    }
    h += btn('Download for Excel (CSV)', 'INV.csv()') + ' ' + btn('Print', 'window.print()') + ' ';
    if (inv.id) h += btn('Delete', 'INV.del()');
    h += '</div>';
    return h;
  }
  function totalsHtml(t) { return '<div class="iv-card"><b>' + usd(t.base) + '</b><span>Base + one-off</span></div><div class="iv-card"><b>' + usd(t.fsc) + '</b><span>Fuel surcharge</span></div><div class="iv-card"><b>' + usd(t.total) + '</b><span>Total settlement</span></div>'; }
  function refreshLine(i) {
    var l = S.cur.lines[i], lt = lineTotal(l), a = $('iv-lt-' + i), b = $('iv-lf-' + i);
    if (a) a.textContent = usd(lt); if (b) b.textContent = usd(lt * (+l.fsc_pct || 0));
    var tt = $('iv-totals'); if (tt) tt.innerHTML = totalsHtml(totals(S.cur));
  }
  function setDay(i, d, v) { S.cur.lines[i].daily[d] = parseFloat(v) || 0; refreshLine(i); }
  function setFsc(i, v) { S.cur.lines[i].fsc_pct = (parseFloat(v) || 0) / 100; refreshLine(i); }
  function setName(i, v) { S.cur.lines[i].name = v; }
  function setNote(v) { S.cur.note = v; }
  function setStart(v) { if (!v) return; var d = pd(v); if (d.getDay() !== 0) { say('Pick a Sunday (the week starts on Sunday)', 'error'); v = sunday(d); } S.cur.period_start = v; S.cur.period_end = addD(v, 6); render(); }
  function addLine() { S.cur.lines.push({ name: 'One-off: ', code: 'Special', acct: '53040', hub: 'Minneapolis', daily: [0, 0, 0, 0, 0, 0, 0], fsc_pct: 0, kind: 'variable' }); render(); }
  function copyLast() {
    var prev = S.inv.filter(function (r) { return r.period_start < S.cur.period_start; })[0];
    if (!prev) { say('No earlier invoice to copy', 'error'); return; }
    S.cur.lines = JSON.parse(JSON.stringify(prev.lines)); S.cur.lines.forEach(function (l) { if (l.kind === 'variable') l.daily = [0, 0, 0, 0, 0, 0, 0]; });
    // keep one-off lines from last week only as empty lines; delete the ones you do not need
    render(); say('Copied the ' + us(prev.period_start) + ' week. One-off lines were set to $0.');
  }
  async function save(quiet) {
    var inv = S.cur; if (!inv || S.busy) return false; S.busy = true;
    var t = totals(inv);
    var row = { customer: inv.customer || 'Best Link', period_start: inv.period_start, period_end: inv.period_end, status: inv.status, lines: inv.lines, base: t.base, fsc: t.fsc, total: t.total, sent_on: inv.sent_on, expected_pay: inv.expected_pay, paid_on: inv.paid_on, paid_amount: inv.paid_amount, statement: inv.statement, note: inv.note || null, updated_at: new Date().toISOString() };
    var q;
    if (inv.id) q = await sb.from('customer_invoices').update(row).eq('id', inv.id).select().single();
    else { row.created_by = me(); q = await sb.from('customer_invoices').insert(row).select().single(); }
    S.busy = false;
    if (q.error) { say(/duplicate|unique/i.test(q.error.message) ? 'An invoice for that week already exists' : 'Could not save: ' + q.error.message, 'error'); return false; }
    inv.id = q.data.id; if (window.logActivity) try { window.logActivity('Saved customer invoice ' + inv.period_start + ' ' + usd(t.total)); } catch (e) { }
    await load(); if (!quiet) say('Invoice saved'); render(); return true;
  }
  async function mark(kind) {
    var inv = S.cur; if (!inv || !inv.id) return;
    var today = iso(new Date());
    if (kind === 'sent') { inv.status = 'sent'; inv.sent_on = today; if (!inv.expected_pay) inv.expected_pay = addD(inv.period_end, C.PAY_DAYS); }
    if (kind === 'paid') {
      var v = prompt('How much did they pay? (the amount that hit the bank)', inv.paid_amount != null ? inv.paid_amount : (inv.statement && inv.statement.grand_total != null ? inv.statement.grand_total : totals(inv).total));
      if (v === null) return; var n = parseFloat(String(v).replace(/[$,]/g, '')); if (isNaN(n)) { say('Type a number', 'error'); return; }
      var dt = prompt('Date paid (YYYY-MM-DD)', today); if (dt === null) return; if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) { say('Use the date format 2026-12-31', 'error'); return; }
      inv.status = 'paid'; inv.paid_on = dt; inv.paid_amount = r2(n);
    }
    await save(true); say(kind === 'paid' ? 'Marked as paid' : 'Marked as sent');
  }
  async function del() {
    if (!S.cur || !S.cur.id) { S.cur = null; S.tab = 'list'; render(); return; }
    if (!confirm('Delete this invoice? This cannot be undone.')) return;
    var q = await sb.from('customer_invoices').delete().eq('id', S.cur.id);
    if (q.error) { say('Could not delete: ' + q.error.message, 'error'); return; }
    S.cur = null; S.tab = 'list'; await load(); render();
  }
  function csv() {
    var inv = S.cur, rows = [['Bashka', 'Settlement Period', us(inv.period_start) + ' - ' + us(inv.period_end)], ['Customer', inv.customer], [], ['Route', 'Code', 'Accounting Code', 'Hub Allocation'].concat(DAYS).concat(['Total', 'FSC'])];
    inv.lines.forEach(function (l) { var t = lineTotal(l); rows.push([l.name, l.code, l.acct, l.hub].concat(l.daily.map(function (x) { return (+x || 0).toFixed(2); })).concat([t.toFixed(2), r2(t * (+l.fsc_pct || 0)).toFixed(2)])); });
    var t = totals(inv); rows.push([], ['Base + one-off', '', '', '', '', '', '', '', '', '', '', t.base.toFixed(2)], ['Total FSC', '', '', '', '', '', '', '', '', '', '', t.fsc.toFixed(2)], ['Total Settlement', '', '', '', '', '', '', '', '', '', '', t.total.toFixed(2)]);
    var odr = S.od.filter(function (r) { return r.week_start === inv.period_start; });
    if (odr.length) { var ot = C.ondemandTotals(odr); rows.push([], ['ON-DEMAND (billed separately, NOT in the total above)'], ['Date', 'Run', '', '', '', '', '', '', '', '', '', 'Amount', 'FSC']); odr.forEach(function (r) { rows.push([us(r.run_date), r.name, '', '', '', '', '', '', '', '', '', (+r.amount).toFixed(2), r2(r.amount * r.fsc_pct).toFixed(2)]); }); rows.push(['On-demand total', '', '', '', '', '', '', '', '', '', '', ot.base.toFixed(2), ot.fsc.toFixed(2)]); }
    var text = rows.map(function (r) { return r.map(function (c) { c = String(c == null ? '' : c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\r\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv' })); a.download = 'Bashka invoice ' + inv.period_start + '.csv'; document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------- on-demand runs (separate, highlighted, never in the invoice total) ----------
  function odBox(week) {
    var rows = S.od.filter(function (r) { return r.week_start === week; });
    if (!rows.length) return '<div class="iv-hint iv-noprint">No on-demand runs for this week. Add them in the On-demand tab.</div>';
    var t = C.ondemandTotals(rows);
    var h = '<div class="iv-odbox"><b>On-demand runs this week (billed separately, NOT in the total above)</b><div class="iv-scroll"><table class="data-table"><tbody>';
    rows.forEach(function (r) { var f = r2(r.amount * r.fsc_pct); h += '<tr class="iv-od"><td>' + us(r.run_date) + '</td><td>' + esc(r.name) + '</td><td class="iv-num">' + usd(r.amount) + '</td><td class="iv-num">+ ' + usd(f) + ' FSC</td><td class="iv-num"><b>' + usd(+r.amount + f) + '</b></td></tr>'; });
    return h + '<tr><td colspan="4"><b>On-demand total</b></td><td class="iv-num"><b>' + usd(t.total) + '</b></td></tr></tbody></table></div></div>';
  }
  function odView() {
    if (S.odMissing) return '<div class="iv-box"><b>One-time setup needed</b><p class="iv-hint">The on-demand table is not in the database yet. Ask Claude to run the setup, then press Reload.</p>' + btn('Reload', 'INV.show()', 'action-btn') + '</div>';
    var t = C.ondemandTotals(S.od);
    var h = '<div class="iv-cards"><div class="iv-card iv-od"><b>' + usd(t.unbilled) + '</b><span>Not billed yet</span></div><div class="iv-card iv-od"><b>' + usd(t.total) + '</b><span>ON-DEMAND TOTAL (with fuel surcharge)</span></div><div class="iv-card iv-od"><b>' + usd(t.base) + '</b><span>Runs only</span></div><div class="iv-card iv-od"><b>' + usd(t.fsc) + '</b><span>Fuel surcharge</span></div><div class="iv-card"><b>' + S.od.length + '</b><span>Runs</span></div></div>';
    var wk = {}; S.od.forEach(function (r) { (wk[r.week_start] = wk[r.week_start] || []).push(r); });
    h += '<div class="iv-box"><b>By week</b><table class="data-table"><tbody>' + Object.keys(wk).sort().reverse().map(function (k) { return '<tr class="iv-od"><td>' + us(k) + ' – ' + us(addD(k, 6)) + '</td><td>' + wk[k].length + ' run' + (wk[k].length === 1 ? '' : 's') + '</td><td class="iv-num"><b>' + usd(C.ondemandTotals(wk[k]).total) + '</b></td></tr>'; }).join('') + '<tr><td colspan="2"><b>Total</b></td><td class="iv-num"><b>' + usd(t.total) + '</b></td></tr></tbody></table></div>';
    h += '<div class="iv-hint">These are billed separately. They are never added to the weekly invoice total. Fuel surcharge is added to each run.</div>';
    h += '<div class="iv-box iv-noprint"><b>Add a run</b><br><input type="date" id="od-date"> <input id="od-name" placeholder="Run (from, to, truck)" style="width:42%"> <input id="od-amt" type="number" step="0.01" placeholder="Price" class="iv-in" style="width:90px"> <input id="od-fsc" type="number" step="1" value="30" class="iv-in" style="width:56px"> % FSC ' + btn('Add', 'INV.odAdd()', 'action-btn') + '</div>';
    if (!S.od.length) return h + '<div class="iv-hint">No on-demand runs yet.</div>';
    h += '<div class="iv-scroll"><table class="data-table"><thead><tr><th>Date</th><th>Run</th><th class="iv-num">Price</th><th class="iv-num">FSC %</th><th class="iv-num">Total</th><th>Week</th><th>Status</th><th class="iv-noprint"></th></tr></thead><tbody>';
    S.od.forEach(function (r) {
      var f = r2(r.amount * r.fsc_pct), st = r.status || 'unbilled';
      h += '<tr class="iv-od"><td>' + us(r.run_date) + '</td><td>' + esc(r.name) + (r.note ? '<div class="iv-hint">' + esc(r.note) + '</div>' : '') + '</td><td class="iv-num"><input class="iv-in" type="number" step="0.01" value="' + r.amount + '" onchange="INV.odSet(\'' + r.id + '\',\'amount\',this.value)"></td><td class="iv-num"><input class="iv-in" style="width:52px" type="number" value="' + Math.round(r.fsc_pct * 100) + '" onchange="INV.odSet(\'' + r.id + '\',\'fsc_pct\',this.value)"></td><td class="iv-num">' + usd(+r.amount + f) + '</td><td>' + us(r.week_start) + '</td><td>' + tag(st === 'paid' ? 'ok' : st === 'billed' ? 'info' : 'warn', st) + '</td><td class="iv-noprint">' + (st === 'unbilled' ? btn('Mark billed', "INV.odStatus('" + r.id + "','billed')") : st === 'billed' ? btn('Mark paid', "INV.odStatus('" + r.id + "','paid')") : '') + ' ' + btn('Delete', "INV.odDel('" + r.id + "')") + '</td></tr>';
    });
    return h + '</tbody></table></div>';
  }
  async function odAdd() {
    var d = $('od-date').value, n = ($('od-name').value || '').trim(), a = parseFloat($('od-amt').value), f = (parseFloat($('od-fsc').value) || 0) / 100;
    if (!d || !n || isNaN(a)) { say('Fill in the date, the run and the price', 'error'); return; }
    var q = await sb.from('ondemand_runs').insert({ run_date: d, week_start: sunday(pd(d)), name: n, amount: r2(a), fsc_pct: f, created_by: me() });
    if (q.error) { say('Could not save: ' + q.error.message, 'error'); return; }
    say('Run added'); await load(); render();
  }
  async function odSet(id, col, v) {
    var n = parseFloat(v); if (isNaN(n)) return;
    var o = col === 'fsc_pct' ? { fsc_pct: n / 100 } : { amount: r2(n) };
    var q = await sb.from('ondemand_runs').update(o).eq('id', id); if (q.error) { say('Could not save: ' + q.error.message, 'error'); return; }
    await load(); render();
  }
  async function odStatus(id, st) {
    var o = { status: st }; o[st === 'paid' ? 'paid_on' : 'billed_on'] = iso(new Date());
    var q = await sb.from('ondemand_runs').update(o).eq('id', id); if (q.error) { say('Could not save: ' + q.error.message, 'error'); return; }
    await load(); render();
  }
  async function odDel(id) {
    if (!confirm('Delete this run?')) return;
    var q = await sb.from('ondemand_runs').delete().eq('id', id); if (q.error) { say('Could not delete: ' + q.error.message, 'error'); return; }
    await load(); render();
  }

  // ---------- check their statement ----------
  async function inflate(u8) {
    var ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter(); w.write(u8); w.close();
    return new Uint8Array(await new Response(ds.readable).arrayBuffer());
  }
  function check() {
    var h = '<div class="iv-box iv-noprint"><b>Upload the weekly settlement Best Link sends you (the Excel file).</b><p class="iv-hint">I compare every line with your rate card and normal days and tell you what is missing, short, or new.</p><input type="file" accept=".xlsx" onchange="INV.upload(this.files[0])"></div>';
    var r = S.review; if (!r) return h;
    var st = r.st, rv = r.rv, mine = S.inv.filter(function (x) { return x.period_start === st.period_start; })[0];
    h += '<div class="iv-cards"><div class="iv-card"><b>' + us(st.period_start) + ' – ' + us(st.period_end) + '</b><span>Their week</span></div><div class="iv-card"><b>' + usd(st.totals.settlement) + '</b><span>Their total settlement</span></div><div class="iv-card"><b>' + usd(rv.card_total.total) + '</b><span>Rate card total (' + 'normal week' + ')</span></div><div class="iv-card"><b>' + (rv.count_bad ? rv.count_bad : 'None') + '</b><span>Things to check</span></div></div>';
    if (st.grand_total != null) h += '<div class="iv-hint">After deductions they pay ' + usd(st.grand_total) + ' (pay date ' + us(st.settlement_date) + ').</div>';
    if (mine) { var d = r2(st.totals.settlement - mine.total); h += '<div class="iv-box">Your saved invoice for this week: ' + usd(mine.total) + '. ' + (Math.abs(d) < 0.005 ? tag('ok', 'Matches their total') : tag(d < 0 ? 'bad' : 'warn', 'Their total is ' + (d < 0 ? 'lower' : 'higher') + ' by ' + usd(Math.abs(d)))) + '</div>'; }
    else h += '<div class="iv-hint">You have no saved invoice for this week, so I compared with the rate card only.</div>';
    if (!rv.findings.filter(function (f) { return f.level === 'bad'; }).length) h += '<div class="iv-box">' + tag('ok', 'All routes, rates, days and fuel surcharge match your rate card.') + '</div>';
    h += '<div class="iv-scroll"><table class="data-table"><thead><tr><th></th><th>Route</th><th>What I found</th><th class="iv-num">Money</th></tr></thead><tbody>';
    rv.findings.forEach(function (f) { h += '<tr><td>' + tag(f.level, f.level === 'bad' ? 'Check' : f.level === 'warn' ? 'Note' : 'Info') + '</td><td>' + esc(f.route) + '</td><td>' + esc(f.detail) + '</td><td class="iv-num">' + usd(f.amount) + '</td></tr>'; });
    h += '</tbody></table></div><div class="iv-noprint" style="margin-top:12px">' + btn(mine ? 'Save this check on the ' + us(st.period_start) + ' invoice' : 'Save as invoice record for this week', 'INV.saveStatement()', 'action-btn') + '</div>';
    return h;
  }
  async function upload(file) {
    if (!file) return;
    try {
      var buf = new Uint8Array(await file.arrayBuffer());
      var st = await C.parseStatement(buf, inflate);
      S.review = { st: st, rv: C.review(st, S.card), name: file.name };
      render();
    } catch (e) { say('Could not read that file: ' + (e && e.message || e), 'error'); }
  }
  async function saveStatement() {
    var r = S.review; if (!r) return; var st = r.st;
    var info = { settlement: st.totals.settlement, grand_total: st.grand_total, deductions: st.deductions, settlement_date: st.settlement_date, file: r.name, review: { bad: r.rv.count_bad, findings: r.rv.findings.slice(0, 60) }, checked_on: iso(new Date()) };
    var mine = S.inv.filter(function (x) { return x.period_start === st.period_start; })[0];
    if (mine) { S.cur = JSON.parse(JSON.stringify(mine)); } else {
      S.cur = blankInvoice(st.period_start);
      // build the invoice from what they actually paid, so the record matches the statement
      S.cur.lines = st.lines.map(function (l) { var t = sum(l.daily); return { name: l.name, code: l.code, acct: l.acct, hub: l.hub, daily: l.daily.slice(), fsc_pct: t ? r2(l.fsc / t * 100) / 100 : 0, kind: l.kind }; });
      S.cur.note = 'Created from Best Link statement ' + (r.name || '');
    }
    S.cur.statement = info;
    if (st.settlement_date) S.cur.expected_pay = st.settlement_date;
    var ok = await save(true); if (ok) { say('Saved'); S.tab = 'list'; render(); }
  }

  // ---------- rate card ----------
  function cardView() {
    var t = C.cardTotals(S.card);
    var h = '<div class="iv-cards"><div class="iv-card"><b>' + usd(t.base) + '</b><span>Normal week, before fuel surcharge</span></div><div class="iv-card"><b>' + usd(t.fsc) + '</b><span>Fuel surcharge</span></div><div class="iv-card"><b>' + usd(t.total) + '</b><span>Normal week total</span></div></div>';
    h += '<div class="iv-hint">These are your normal runs. Change a rate here when Best Link changes it. It applies to new weekly invoices (saved invoices do not change).</div>';
    h += '<div class="iv-scroll"><table class="data-table"><thead><tr><th>On</th><th>Route</th><th>Code</th>' + DAYS.map(function (d) { return '<th class="iv-num">' + d + '</th>'; }).join('') + '<th class="iv-num">FSC %</th></tr></thead><tbody>';
    S.card.forEach(function (c, i) {
      h += '<tr class="' + (c.active ? '' : 'iv-row-off') + '"><td><input type="checkbox" ' + (c.active ? 'checked' : '') + ' onchange="INV.cardOn(' + i + ',this.checked)"></td><td class="iv-name">' + esc(c.route_name) + '</td><td>' + esc(c.code) + '</td>';
      for (var d = 0; d < 7; d++) h += '<td><input class="iv-in" type="number" step="0.01" value="' + (c.daily[d] || 0) + '" onchange="INV.cardDay(' + i + ',' + d + ',this.value)"></td>';
      h += '<td><input class="iv-in" style="width:52px" type="number" value="' + Math.round(c.fsc_pct * 100) + '" onchange="INV.cardFsc(' + i + ',this.value)"></td></tr>';
    });
    return h + '</tbody></table></div><div style="margin-top:12px">' + btn('Save rate card changes', 'INV.saveCard()', 'action-btn') + '</div>';
  }
  function cardOn(i, v) { S.card[i].active = !!v; S.card[i]._d = 1; }
  function cardDay(i, d, v) { S.card[i].daily[d] = parseFloat(v) || 0; S.card[i]._d = 1; }
  function cardFsc(i, v) { S.card[i].fsc_pct = (parseFloat(v) || 0) / 100; S.card[i]._d = 1; }
  async function saveCard() {
    var ch = S.card.filter(function (c) { return c._d; }); if (!ch.length) { say('No changes'); return; }
    for (var i = 0; i < ch.length; i++) {
      var c = ch[i], q = await sb.from('invoice_rates').update({ daily: c.daily, fsc_pct: c.fsc_pct, active: c.active }).eq('id', c.id);
      if (q.error) { say('Could not save: ' + q.error.message, 'error'); return; }
    }
    if (window.logActivity) try { window.logActivity('Changed invoice rate card (' + ch.length + ' lines)'); } catch (e) { }
    say('Rate card saved'); await load(); render();
  }

  window.INV = { odAdd: odAdd, odSet: odSet, odStatus: odStatus, odDel: odDel, show: show, tab: function (t) { S.tab = t; render(); }, newWeek: newWeek, open: open, setDay: setDay, setFsc: setFsc, setName: setName, setNote: setNote, setStart: setStart, addLine: addLine, copyLast: copyLast, save: function () { return save(); }, mark: mark, del: del, csv: csv, upload: upload, saveStatement: saveStatement, cardOn: cardOn, cardDay: cardDay, cardFsc: cardFsc, saveCard: saveCard, _S: S };
})();
