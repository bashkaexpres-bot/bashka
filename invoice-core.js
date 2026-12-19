/* Customer invoice rules (Best Link weekly settlement). No browser or database code here, so it can be tested.
   Works in the browser (window.InvCore) and in Node (require). */
(function (root) {
  'use strict';
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var PAY_DAYS = 13; // Best Link paid 13 days after the period ended (11/14 -> 11/27)
  function r2(n) { return Math.round((+n || 0) * 100) / 100; }
  function money(n) { var v = r2(n), s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return (v < 0 ? '-$' : '$') + s; }
  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim(); }
  function key(name, code) { return norm(name) + '|' + norm(code); }
  function sum(a) { return (a || []).reduce(function (s, x) { return s + (+x || 0); }, 0); }
  function parseIso(s) { if (!s) return null; var p = String(s).slice(0, 10).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function iso(d) { var m = d.getMonth() + 1, dd = d.getDate(); return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (dd < 10 ? '0' : '') + dd; }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function us(d) { return d ? (d.getMonth() + 1) + '/' + d.getDate() + '/' + d.getFullYear() : ''; }

  // ---------- reading the .xlsx (a zip of XML files) without any library ----------
  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
  function utf8(u8) { return typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8').decode(u8) : Buffer.from(u8).toString('utf8'); }
  async function unzip(u8, inflate) {
    var end = -1, i;
    for (i = u8.length - 22; i >= Math.max(0, u8.length - 70000); i--) if (u32(u8, i) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error('This is not an Excel (.xlsx) file.');
    var n = u16(u8, end + 10), off = u32(u8, end + 16), files = {};
    for (i = 0; i < n; i++) {
      if (u32(u8, off) !== 0x02014b50) break;
      var method = u16(u8, off + 10), csize = u32(u8, off + 20), nl = u16(u8, off + 28), el = u16(u8, off + 30), cl = u16(u8, off + 32), lo = u32(u8, off + 42);
      var name = utf8(u8.subarray(off + 46, off + 46 + nl));
      var ln = u16(u8, lo + 26), le = u16(u8, lo + 28), ds = lo + 30 + ln + le, data = u8.subarray(ds, ds + csize);
      files[name] = { method: method, data: data };
      off += 46 + nl + el + cl;
    }
    var out = {};
    for (var k in files) { if (/\.(xml|rels)$/.test(k)) out[k] = utf8(files[k].method === 0 ? files[k].data : await inflate(files[k].data)); }
    return out;
  }
  function decode(s) { return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, function (m, d) { return String.fromCharCode(+d); }).replace(/&amp;/g, '&'); }
  function colNum(ref) { var m = /^([A-Z]+)/.exec(ref)[1], n = 0; for (var i = 0; i < m.length; i++) n = n * 26 + m.charCodeAt(i) - 64; return n; }
  function sheetCells(xml, shared) {
    var cells = {}, re = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, m;
    while ((m = re.exec(xml))) {
      var at = m[1], body = m[2] || '', ref = /\br="([A-Z]+\d+)"/.exec(at); if (!ref) continue;
      var t = (/\bt="([^"]+)"/.exec(at) || [])[1], v = /<v>([\s\S]*?)<\/v>/.exec(body), val = null;
      if (t === 'inlineStr') { var ts = body.match(/<t[^>]*>([\s\S]*?)<\/t>/g); val = ts ? decode(ts.map(function (x) { return x.replace(/<[^>]+>/g, ''); }).join('')) : ''; }
      else if (v) { val = t === 's' ? shared[+v[1]] : (t === 'str' || t === 'e' ? decode(v[1]) : (t === 'b' ? v[1] === '1' : parseFloat(v[1]))); }
      if (val !== null && val !== '') cells[ref[1]] = val;
    }
    return cells;
  }
  async function readWorkbook(u8, inflate) {
    var f = await unzip(u8, inflate), shared = [];
    if (f['xl/sharedStrings.xml']) (f['xl/sharedStrings.xml'].match(/<si>[\s\S]*?<\/si>|<si\/>/g) || []).forEach(function (si) { var ts = si.match(/<t[^>]*>[\s\S]*?<\/t>/g) || []; shared.push(decode(ts.map(function (x) { return x.replace(/<[^>]+>/g, ''); }).join(''))); });
    var wb = f['xl/workbook.xml'] || '', rels = f['xl/_rels/workbook.xml.rels'] || '', sheets = {};
    (wb.match(/<sheet\b[^>]*\/>/g) || []).forEach(function (s) {
      var name = decode((/name="([^"]*)"/.exec(s) || [])[1] || ''), rid = (/r:id="([^"]*)"/.exec(s) || [])[1], target = null;
      (rels.match(/<Relationship\b[^>]*\/>/g) || []).forEach(function (r) { if ((/Id="([^"]*)"/.exec(r) || [])[1] === rid) target = (/Target="([^"]*)"/.exec(r) || [])[1]; });
      if (target) { target = target.replace(/^\/?(xl\/)?/, 'xl/'); if (f[target]) sheets[name] = function () { return sheetCells(f[target], shared); }; }
    });
    return sheets;
  }
  function excelDate(serial) { return typeof serial === 'number' ? addDays(new Date(1899, 11, 30), Math.floor(serial)) : null; }

  // Reads Best Link's weekly settlement workbook ("Bashka Invoice" sheet, plus the "Recap due Bashka" sheet for the grand total).
  async function parseStatement(u8, inflate) {
    var sheets = await readWorkbook(u8, inflate);
    var nm = Object.keys(sheets).filter(function (n) { return /invoice/i.test(n) && !/dealer|recap/i.test(n); })[0];
    if (!nm) throw new Error('Could not find the "Bashka Invoice" sheet in this workbook.');
    var c = sheets[nm](), rows = {};
    Object.keys(c).forEach(function (ref) { var r = +/(\d+)$/.exec(ref)[1]; (rows[r] = rows[r] || {})[ref.replace(/\d+$/, '')] = c[ref]; });
    var hdr = 0, r; for (r in rows) { if (norm(rows[r].A) === 'linehaul' && rows[r].L) { hdr = +r; break; } }
    if (!hdr) throw new Error('Could not find the route table in the "Bashka Invoice" sheet.');
    var start = excelDate(rows[hdr].E), lines = [], base = null, vars = null, fsc = null, settle = null, sub = null, mode = 'route';
    Object.keys(rows).map(Number).sort(function (a, b) { return a - b; }).forEach(function (n) {
      if (n <= hdr) return;
      var x = rows[n], a = x.A == null ? '' : String(x.A), la = norm(a);
      if (la === 'total base consistent') { base = +x.L || 0; mode = 'variable'; return; }
      if (la === 'total variables') { vars = +x.L || 0; return; }
      if (la === 'subtotal') { sub = +x.L || 0; return; }
      if (la === 'total fsc') { fsc = +x.L || 0; return; }
      if (la === 'total settlement') { settle = +x.L || 0; return; }
      if (!a || x.L == null) return;
      var daily = 'EFGHIJK'.split('').map(function (col) { return +x[col] || 0; });
      lines.push({ name: a.trim(), code: x.B == null ? '' : String(x.B).trim(), acct: x.C == null ? '' : String(x.C), hub: x.D == null ? '' : String(x.D).trim(), daily: daily, total: r2(+x.L || 0), fsc: +x.M || 0, kind: mode });
    });
    var recap = sheets['Recap due Bashka'] ? sheets['Recap due Bashka']() : {}, grand = typeof recap.E4 === 'number' ? recap.E4 : null;
    var payDate = excelDate(recap.E2);
    var ps = start || null, pe = ps ? addDays(ps, 6) : null;
    return {
      period_start: ps ? iso(ps) : null, period_end: pe ? iso(pe) : null, settlement_date: payDate ? iso(payDate) : null, lines: lines,
      totals: { base: r2(base), variables: r2(vars), subtotal: r2(sub), fsc: r2(fsc), settlement: r2(settle) },
      grand_total: grand == null ? null : r2(grand), deductions: grand == null || settle == null ? 0 : r2(settle - grand)
    };
  }

  // ---------- rate card ----------
  // card line: { route_name, code, acct_code, hub_alloc, daily:[7 amounts Sun..Sat], fsc_pct (0.3 = 30%), active }
  function cardTotals(card) {
    var base = 0, fsc = 0;
    card.filter(function (c) { return c.active !== false; }).forEach(function (c) { var t = sum(c.daily); base += t; fsc += t * (+c.fsc_pct || 0); });
    return { base: r2(base), fsc: r2(fsc), total: r2(base + fsc) };
  }
  function daysWorked(daily) { return (daily || []).filter(function (x) { return +x > 0; }).length; }

  // ---------- review a statement against the rate card ----------
  function review(st, card) {
    var out = [], active = card.filter(function (c) { return c.active !== false; });
    var byKey = {}; active.forEach(function (c) { (byKey[key(c.route_name, c.code)] = byKey[key(c.route_name, c.code)] || []).push(c); });
    var stLines = st.lines.filter(function (l) { return l.kind === 'route'; });
    var used = {};
    stLines.forEach(function (l, i) { l._k = key(l.name, l.code); });
    function find(l) { // exact name+code, else same name with a code that differs
      var list = byKey[l._k]; if (list && list.length) { var c = list.shift(); return c; }
      var n = norm(l.name), cand = null; active.forEach(function (c) { if (!cand && norm(c.route_name) === n && !c._taken) cand = c; });
      return cand;
    }
    var matched = [];
    stLines.forEach(function (l) {
      var c = find(l); if (!c) { out.push({ level: 'info', kind: 'new_line', route: l.name, amount: l.total, detail: 'On their statement but not in your rate card: ' + money(l.total) + '. Add it to the rate card if it repeats.' }); return; }
      c._taken = true; matched.push(c);
      // rate per worked day
      for (var d = 0; d < 7; d++) {
        var got = l.daily[d], want = +c.daily[d] || 0;
        if (got > 0 && want > 0 && Math.abs(got - want) > 0.005) out.push({ level: 'bad', kind: 'rate', route: l.name, amount: r2(got - want), detail: DAYS[d] + ' paid ' + money(got) + ', rate card says ' + money(want) + (got < want ? ' (short ' + money(want - got) + ')' : ' (they paid more)') });
        else if (got <= 0 && want > 0) { /* counted below as a missing day */ }
        else if (got > 0 && want <= 0) out.push({ level: 'info', kind: 'extra_day', route: l.name, amount: got, detail: DAYS[d] + ' paid ' + money(got) + ' but that day is not normally paid for this route.' });
      }
      var missing = []; var short = 0;
      for (var e = 0; e < 7; e++) if ((+c.daily[e] || 0) > 0 && !(l.daily[e] > 0)) { missing.push(DAYS[e]); short += +c.daily[e]; }
      if (missing.length) out.push({ level: 'bad', kind: 'missing_day', route: l.name, amount: -r2(short), detail: 'No pay for ' + missing.join(', ') + ' (normally ' + money(short) + '). Check whether the route ran those days.' });
      // fuel surcharge
      var pct = +c.fsc_pct || 0, expFsc = r2(l.total * pct);
      if (Math.abs(l.fsc - expFsc) > 0.02) out.push({ level: 'bad', kind: 'fsc', route: l.name, amount: r2(l.fsc - expFsc), detail: 'Fuel surcharge is ' + money(l.fsc) + ', should be ' + money(expFsc) + ' (' + Math.round(pct * 100) + '% of ' + money(l.total) + ')' });
      // statement arithmetic
      if (Math.abs(sum(l.daily) - l.total) > 0.02) out.push({ level: 'bad', kind: 'line_math', route: l.name, amount: r2(l.total - sum(l.daily)), detail: 'The days add up to ' + money(sum(l.daily)) + ' but the route total says ' + money(l.total) });
    });
    // card lines that never appeared
    active.forEach(function (c) {
      if (c._taken) return;
      var exp = sum(c.daily);
      if (exp > 0) out.push({ level: 'bad', kind: 'missing_route', route: c.route_name, amount: -r2(exp + exp * (+c.fsc_pct || 0)), detail: 'Not on the statement at all. Normally ' + money(exp) + (c.fsc_pct ? ' + ' + money(exp * c.fsc_pct) + ' fuel surcharge' : '') + ' a week.' });
    });
    active.forEach(function (c) { delete c._taken; });
    // one-off / variable lines: list so you can check them against your own records
    st.lines.filter(function (l) { return l.kind === 'variable'; }).forEach(function (l) {
      out.push({ level: 'info', kind: 'variable', route: l.name, amount: l.total, detail: 'One-off line, ' + money(l.total) + '. Check it against your own records.' });
    });
    // totals check
    var base = r2(sum(stLines.map(function (l) { return l.total; }))), vars = r2(sum(st.lines.filter(function (l) { return l.kind === 'variable'; }).map(function (l) { return l.total; })));
    var fscSum = sum(st.lines.map(function (l) { return l.fsc; }));
    var calc = base + vars + fscSum;
    if (st.totals.base != null && Math.abs(base - st.totals.base) > 0.02) out.push({ level: 'bad', kind: 'total_math', route: 'Totals', amount: r2(st.totals.base - base), detail: 'Total base says ' + money(st.totals.base) + ' but the lines add up to ' + money(base) });
    if (st.totals.fsc != null && Math.abs(fscSum - st.totals.fsc) > 0.02) out.push({ level: 'bad', kind: 'total_math', route: 'Totals', amount: r2(st.totals.fsc - fscSum), detail: 'Total fuel surcharge says ' + money(st.totals.fsc) + ' but the lines add up to ' + money(fscSum) });
    if (st.totals.settlement != null && Math.abs(calc - st.totals.settlement) > 0.02) out.push({ level: 'bad', kind: 'total_math', route: 'Totals', amount: r2(st.totals.settlement - calc), detail: 'Total settlement says ' + money(st.totals.settlement) + ' but the lines add up to ' + money(calc) });
    if (Math.abs(st.deductions) > 0.005) out.push({ level: 'warn', kind: 'deduction', route: 'Deduction', amount: -Math.abs(st.deductions), detail: money(Math.abs(st.deductions)) + ' was taken off the total (' + money(st.totals.settlement) + ' became ' + money(st.grand_total) + '). Check their "Background Costs", "Damages" and "Vehicle Rentals" tabs for what it is.' });
    var order = { bad: 0, warn: 1, info: 2 };
    out.sort(function (a, b) { return order[a.level] - order[b.level]; });
    var short = r2(sum(out.filter(function (f) { return f.level === 'bad' && f.kind !== 'total_math' && f.amount < 0; }).map(function (f) { return f.amount; })));
    return { findings: out, short: short, count_bad: out.filter(function (f) { return f.level === 'bad'; }).length, card_total: cardTotals(card), statement_total: st.totals.settlement };
  }

  // ---------- payment tracking ----------
  // state: 'paid' | 'late' | 'due' | 'waiting'
  function payment(row, today) {
    var t = today || new Date(), td = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    if (row.paid_on) return { state: 'paid', label: 'Paid ' + us(parseIso(row.paid_on)), due: null, days: 0 };
    var due = row.expected_pay ? parseIso(row.expected_pay) : (row.period_end ? addDays(parseIso(row.period_end), PAY_DAYS) : null);
    if (!due) return { state: 'waiting', label: 'No pay date', due: null, days: 0 };
    var n = Math.round((td - due) / 86400000);
    if (n > 0) return { state: 'late', label: n + ' day' + (n === 1 ? '' : 's') + ' late (was due ' + us(due) + ')', due: iso(due), days: n };
    return { state: 'due', label: 'Due ' + us(due), due: iso(due), days: n };
  }
  // The weekly statement you should have by now: the latest finished period with no statement saved yet.
  function missingWeeks(rows, today) {
    if (!rows.length) return [];
    var td = today || new Date(), latest = rows.map(function (r) { return r.period_start; }).sort().pop(), d = addDays(parseIso(latest), 7), out = [];
    while (addDays(d, 6 + PAY_DAYS) <= td && out.length < 8) { out.push(iso(d)); d = addDays(d, 7); }
    return out;
  }

  // on-demand runs are billed separately and never added to the weekly invoice total
  function ondemandTotals(rows) {
    var base = 0, fsc = 0, unb = 0;
    (rows || []).forEach(function (r) { var a = +r.amount || 0, f = a * (+r.fsc_pct || 0); base += a; fsc += f; if ((r.status || 'unbilled') === 'unbilled') unb += a + f; });
    return { base: r2(base), fsc: r2(fsc), total: r2(base + fsc), unbilled: r2(unb) };
  }

  var api = { ondemandTotals: ondemandTotals, DAYS: DAYS, PAY_DAYS: PAY_DAYS, money: money, readWorkbook: readWorkbook, parseStatement: parseStatement, cardTotals: cardTotals, daysWorked: daysWorked, review: review, payment: payment, missingWeeks: missingWeeks, key: key };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.InvCore = api;
})(typeof window !== 'undefined' ? window : this);
