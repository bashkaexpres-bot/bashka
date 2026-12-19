/* Driver Compliance rules (FMCSA 49 CFR 391, 382, 380). No browser or database code here, so it can be tested
   and reused by the daily reminder job. Works in the browser (window.DQFCore) and in Node (require). */
(function (root) {
  'use strict';
  var DAY = 86400000;

  function today() { var d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function parse(s) { if (!s) return null; var p = String(s).slice(0, 10).split('-'); if (p.length < 3) return null; return new Date(+p[0], +p[1] - 1, +p[2]); }
  function iso(d) { if (!d) return ''; var m = d.getMonth() + 1, dd = d.getDate(); return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (dd < 10 ? '0' : '') + dd; }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function addMonths(d, n) { var r = new Date(d.getFullYear(), d.getMonth() + n, 1); var last = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate(); r.setDate(Math.min(d.getDate(), last)); return r; }
  function addYears(d, n) { return addMonths(d, 12 * n); }
  function diffDays(a, b) { return Math.round((b - a) / DAY); }
  function us(d) { if (!d) return '—'; return (d.getMonth() + 1) + '/' + d.getDate() + '/' + d.getFullYear(); }
  function notVoid(r) { return !r.voided_at; }

  // The 2026 random testing rates (FMCSA, unchanged since 2020). DOT announces the rates each January.
  var RATES = { drug: 0.5, alcohol: 0.1 };
  var ELDT_DATE = '2022-02-07';          // CDL / endorsement first issued on or after this date needs entry-level driver training
  var CH_START = '2020-01-06';           // Clearinghouse started
  var WARN_DAYS = 60;                    // "expiring soon" warning window

  // ---- statuses: ok (green) · warn (orange, act soon) · bad (red, missing / overdue / expired) · na (not required)
  function expiry(dateStr, now, label) {
    var d = parse(dateStr);
    if (!d) return { status: 'bad', detail: 'No ' + label + ' date on file', due: null };
    var n = diffDays(now, d);
    if (n < 0) return { status: 'bad', detail: 'Expired ' + Math.abs(n) + ' day' + (Math.abs(n) === 1 ? '' : 's') + ' ago (' + us(d) + ')', due: iso(d), days: n };
    if (n <= WARN_DAYS) return { status: 'warn', detail: 'Expires in ' + n + ' day' + (n === 1 ? '' : 's') + ' (' + us(d) + ')', due: iso(d), days: n };
    return { status: 'ok', detail: 'Valid until ' + us(d), due: iso(d), days: n };
  }

  function latest(rows, field) {
    var best = null;
    rows.forEach(function (r) { var d = parse(r[field]); if (d && (!best || d > parse(best[field]))) best = r; });
    return best;
  }

  /* Check one driver. d = drivers row, q = driver_dqf row (or null),
     x = { files, mvrs, queries, tests, viol } already limited to this driver, voided rows removed. */
  function evalDriver(d, q, x, now) {
    now = now || today(); q = q || {};
    x = x || {}; var files = x.files || [], mvrs = (x.mvrs || []).filter(notVoid), queries = (x.queries || []).filter(notVoid),
      tests = (x.tests || []).filter(notVoid), viol = (x.viol || []).filter(notVoid);
    var cdl = q.cdl_holder !== false;
    var items = [];
    function add(key, label, reg, status, detail, due, group) { items.push({ key: key, label: label, reg: reg, status: status, detail: detail || '', due: due || null, group: group || 'dqf' }); }
    function doc(t) { return files.filter(function (f) { return f.doc_type === t; }).length > 0; }
    var hire = parse(q.hire_date), term = parse(q.terminated_on);

    if (term && term <= now) return { items: [], worst: 'na', counts: { ok: 0, warn: 0, bad: 0 }, pct: 100, ended: true, cdl: cdl, clearance: null };

    // 1. Application (391.21)
    add('application', 'Employment application', '391.21 · 391.51(b)(1)', doc('application') ? 'ok' : 'bad', doc('application') ? 'On file' : 'Upload the signed application');

    // 2. Initial MVR (391.23(a)(1))
    var initial = mvrs.filter(function (m) { return m.kind === 'initial'; });
    var anyAnnual = mvrs.filter(function (m) { return m.kind === 'annual'; });
    if (initial.length || anyAnnual.length) add('mvr_initial', 'Driving record (MVR) when hired', '391.23(a)(1) · 391.51(b)(2)', 'ok', initial.length ? 'Pulled ' + us(parse(initial[0].mvr_date)) : 'Annual MVRs on file');
    else add('mvr_initial', 'Driving record (MVR) when hired', '391.23(a)(1) · 391.51(b)(2)', 'bad', 'Pull an MVR from the licensing state (within 30 days of hire)');

    // 3. Previous employer inquiries (391.23(a)(2), (b))
    if (doc('prev_employer')) add('prev_employer', 'Checked with previous employers (last 3 years)', '391.23(a)(2) · 391.53', 'ok', 'On file');
    else {
      var late = hire && diffDays(hire, now) > 30;
      add('prev_employer', 'Checked with previous employers (last 3 years)', '391.23(a)(2) · 391.53', late ? 'bad' : 'warn', late ? 'Not on file; due within 30 days of hire' : 'Not on file yet (due within 30 days of hire)');
    }

    // 4. Road test or CDL in place of road test (391.31, 391.33)
    if (q.road_test_kind === 'not_required') add('road_test', 'Road test or CDL copy on file', '391.31(e) · 391.33 · 391.51(b)(3)', 'ok', 'Marked not required');
    else if (q.road_test_kind && (doc('road_test') || doc('license'))) add('road_test', 'Road test or CDL copy on file', '391.31(e) · 391.33 · 391.51(b)(3)', 'ok', q.road_test_kind === 'cdl_in_lieu' ? 'CDL accepted in place of road test' : 'Road test certificate on file' + (q.road_test_on ? ' (' + us(parse(q.road_test_on)) + ')' : ''));
    else add('road_test', 'Road test or CDL copy on file', '391.31(e) · 391.33 · 391.51(b)(3)', 'bad', q.road_test_kind ? 'Upload the certificate or license copy' : 'Choose road test or CDL in place of road test, then upload the copy');

    // 5. Annual MVR + review note (391.25)
    var annualBase = latest(mvrs.filter(function (m) { return m.kind === 'initial' || m.kind === 'annual'; }), 'mvr_date');
    if (!annualBase) add('mvr_annual', 'Yearly driving record check (MVR)', '391.25 · 391.51(b)(4),(5)', 'bad', 'No MVR on file');
    else {
      var due = addMonths(parse(annualBase.mvr_date), 12), n = diffDays(now, due);
      var noted = annualBase.reviewed_on && annualBase.reviewed_by;
      if (n < 0) add('mvr_annual', 'Yearly driving record check (MVR)', '391.25 · 391.51(b)(4),(5)', 'bad', 'Overdue by ' + Math.abs(n) + ' days (was due ' + us(due) + ')', iso(due));
      else if (!noted) add('mvr_annual', 'Yearly driving record check (MVR)', '391.25 · 391.51(b)(4),(5)', 'bad', 'Review note missing: add who reviewed it and the date', iso(due));
      else if (n <= WARN_DAYS) add('mvr_annual', 'Yearly driving record check (MVR)', '391.25 · 391.51(b)(4),(5)', 'warn', 'Due in ' + n + ' days (' + us(due) + ')', iso(due));
      else add('mvr_annual', 'Yearly driving record check (MVR)', '391.25 · 391.51(b)(4),(5)', 'ok', 'Next due ' + us(due), iso(due));
      if (annualBase.result === 'disqualified') add('mvr_result', 'Driving record review result', '391.15 · 391.25(b)', 'bad', 'Marked disqualified. The driver cannot drive a CMV.');
      else if (annualBase.result === 'needs_followup') add('mvr_result', 'Driving record review result', '391.15 · 391.25(b)', 'warn', 'Marked needs follow-up');
    }

    // 6. Driver license (391.11(b)(5))
    var lic = expiry(d.license_expiration, now, 'license expiration');
    var licMissing = [];
    if (!d.license_number) licMissing.push('license number');
    if (!d.license_state) licMissing.push('state');
    if (lic.status === 'ok' && licMissing.length) add('license', cdl ? 'CDL (license)' : 'Driver license', '391.11(b)(5) · 383', 'warn', 'Add ' + licMissing.join(' and '), lic.due);
    else add('license', cdl ? 'CDL (license)' : 'Driver license', '391.11(b)(5) · 383', lic.status, lic.detail, lic.due);
    add('license_copy', 'Copy of license', '391.51(b)(3)', doc('license') ? 'ok' : 'warn', doc('license') ? 'On file' : 'Upload a copy');

    // 7. Medical examiner's certificate (391.41, 391.43, 391.45)
    var med = expiry(d.medical_card_expiration, now, 'medical card expiration');
    add('medical', 'Medical card', '391.41 · 391.43 · 391.45', med.status, med.detail + (med.status === 'bad' && med.days < 0 ? '. Cannot drive a CMV until renewed.' : ''), med.due);
    if (cdl) {
      var cd = mvrs.filter(function (m) { return m.kind === 'medical_status'; });
      var lastCd = latest(cd, 'mvr_date');
      var issued = parse(q.med_cert_issued_on);
      if (lastCd && (!issued || parse(lastCd.mvr_date) >= issued)) add('cdlis_med', 'Medical card checked with the state (MVR)', '391.51(b)(6)(ii)', 'ok', 'Pulled ' + us(parse(lastCd.mvr_date)));
      else add('cdlis_med', 'Medical card checked with the state (MVR)', '391.51(b)(6)(ii)', 'bad', lastCd ? 'Pull a new one after the latest medical exam (' + us(issued) + ')' : 'Pull a CDLIS MVR from the licensing state after each medical exam');
    } else {
      add('med_copy', 'Copy of medical card', '391.51(b)(6)(i)', doc('medical_card') ? 'ok' : 'bad', doc('medical_card') ? 'On file' : 'Upload a copy of the medical card');
      add('med_registry', 'Doctor verified on the National Registry', '391.23(m)(1) · 391.51(b)(8)', q.med_registry_verified_on ? 'ok' : 'bad', q.med_registry_verified_on ? 'Verified ' + us(parse(q.med_registry_verified_on)) : 'Look up the examiner at nationalregistry.fmcsa.dot.gov and record the date');
    }
    if (q.has_variance) {
      var v = expiry(q.variance_expires, now, 'variance expiration');
      add('variance', 'Medical waiver or exemption', '391.49 · 391.51(b)(7)', !doc('medical_variance') ? 'bad' : v.status, !doc('medical_variance') ? 'Upload the variance document' : v.detail, v.due);
    }

    // 8. Entry-level driver training (380.503) for CDLs first issued on/after 2022-02-07
    if (cdl && q.first_cdl_issued && q.first_cdl_issued >= ELDT_DATE) {
      add('eldt', 'Entry-level driver training (ELDT)', '380.503 · 391.51(b)(10)', (q.eldt_completed_on || doc('eldt')) ? 'ok' : 'bad', (q.eldt_completed_on || doc('eldt')) ? 'Completed' : 'Required for a CDL issued after 2/7/2022: confirm in the Training Provider Registry and keep the record');
    }

    // ---- Drug and alcohol (Part 382): CDL drivers only
    if (cdl) {
      var polOk = q.policy_receipt_on || doc('policy_receipt');
      add('policy', 'Signed drug and alcohol policy', '382.601', polOk ? 'ok' : 'bad', polOk ? 'Signed ' + (q.policy_receipt_on ? us(parse(q.policy_receipt_on)) : '(on file)') : 'Give the driver the written policy and keep a signed receipt', null, 'da');

      // Clearinghouse
      var pre = queries.filter(function (c) { return c.query_type === 'pre_employment_full'; });
      var lastQ = latest(queries, 'queried_on');
      var chNeeded = !hire || hire >= parse(CH_START) || queries.length > 0;
      var hiredLong = hire && diffDays(hire, now) > 3 * 365;
      if (pre.length) add('ch_pre', 'Clearinghouse check before hiring', '382.701(a)', 'ok', 'Done ' + us(parse(pre[0].queried_on)), null, 'da');
      else if (hire && (hire < parse(CH_START) || hiredLong)) add('ch_pre', 'Clearinghouse check before hiring', '382.701(a)', 'na', 'Not required to keep (hired before 2020 or more than 3 years ago)', null, 'da');
      else add('ch_pre', 'Clearinghouse check before hiring', '382.701(a)', hire ? 'bad' : 'warn', hire ? 'Run a full query, with the driver\'s consent in the Clearinghouse, before the first drive' : 'Add the hire date', null, 'da');
      if (lastQ) {
        var chDue = addDays(parse(lastQ.queried_on), 365), cn = diffDays(now, chDue);
        if (cn < 0) add('ch_annual', 'Yearly Clearinghouse check', '382.701(b)', 'bad', 'Overdue by ' + Math.abs(cn) + ' days (was due ' + us(chDue) + ')', iso(chDue), 'da');
        else if (cn <= WARN_DAYS) add('ch_annual', 'Yearly Clearinghouse check', '382.701(b)', 'warn', 'Due in ' + cn + ' days (' + us(chDue) + ')', iso(chDue), 'da');
        else add('ch_annual', 'Yearly Clearinghouse check', '382.701(b)', 'ok', 'Next due ' + us(chDue), iso(chDue), 'da');
        // limited query that found a record needs a full query within 24 hours
        var openLimited = queries.filter(function (c) {
          if (c.query_type !== 'annual_limited' || c.result !== 'record_found') return false;
          var qd = parse(c.queried_on);
          return !queries.some(function (f) { var fd = parse(f.queried_on); return (f.query_type === 'annual_full' || f.query_type === 'follow_on_full') && fd >= qd && diffDays(qd, fd) <= 1; });
        });
        if (openLimited.length) add('ch_followon', 'Full Clearinghouse check needed now', '382.701(b)(3)', 'bad', 'A full query was required within 24 hours. The driver may not drive until it is done.', null, 'da');
      } else if (chNeeded) add('ch_annual', 'Yearly Clearinghouse check', '382.701(b)', 'bad', 'No query recorded. Run the query and record it here', null, 'da');

      // Pre-employment drug test (382.301)
      var preTests = tests.filter(function (t) { return t.test_kind === 'pre_employment' && t.substance === 'drug' && t.result !== 'cancelled'; });
      var negPre = preTests.filter(function (t) { return t.result === 'negative' || t.result === 'negative_dilute'; })[0];
      var duty = parse(q.first_duty_on);
      if (negPre) {
        if (duty && parse(negPre.test_date) > duty) add('pre_test', 'Drug test before first drive (must be negative)', '382.301', 'bad', 'Test dated ' + us(parse(negPre.test_date)) + ' is after the first drive on ' + us(duty), null, 'da');
        else add('pre_test', 'Drug test before first drive (must be negative)', '382.301', 'ok', 'Negative ' + us(parse(negPre.test_date)), null, 'da');
      } else if (preTests.length) add('pre_test', 'Drug test before first drive (must be negative)', '382.301', 'bad', 'Result is ' + preTests[0].result + '. The driver cannot drive until a verified negative.', null, 'da');
      else if (hire && diffDays(hire, now) > 365) add('pre_test', 'Drug test before first drive (must be negative)', '382.301', 'na', 'Hired over a year ago (negative results only need to be kept 1 year)', null, 'da');
      else add('pre_test', 'Drug test before first drive (must be negative)', '382.301', hire ? 'bad' : 'warn', hire ? 'Record the verified negative result' : 'Add the hire date', null, 'da');

      // Open violations / return to duty
      viol.forEach(function (vv) {
        if (vv.closed_on) return;
        var steps = [];
        if (!vv.removed_from_duty_on) steps.push('remove from driving');
        if (!vv.sap_referral_on) steps.push('give SAP referral list');
        if (!vv.reported_to_clearinghouse_on && (vv.kind === 'refusal' || vv.kind === 'alcohol_04' || vv.kind === 'actual_knowledge')) steps.push('report to Clearinghouse (3 business days)');
        if (vv.rtd_result !== 'negative') steps.push('return-to-duty test');
        else if (vv.followup_tests_required) {
          var rtd = parse(vv.rtd_test_on) || parse(vv.occurred_on);
          var done = tests.filter(function (t) { return t.test_kind === 'follow_up' && t.result !== 'cancelled' && parse(t.test_date) >= rtd; }).length;
          if (done < vv.followup_tests_required) steps.push('follow-up tests ' + done + ' of ' + vv.followup_tests_required);
        }
        add('violation_' + vv.id, 'Open drug / alcohol violation', '382.501 · 382.309 · 382.311 · 40 Subpart O', 'bad', 'Still open. Next: ' + (steps.join(', ') || 'close it when finished'), null, 'da');
      });
    }

    // ---- Hiring decision: can this driver be approved to drive, and if not, why not
    var licD = parse(d.license_expiration), medD = parse(d.medical_card_expiration);
    var stops = [], blockers = [], follow = [];
    items.forEach(function (i) {
      var k = i.key, hard = false;
      if (i.status === 'bad') {
        if (k === 'license' && licD && licD < now) hard = true;
        else if (k === 'medical' && medD && medD < now) hard = true;
        else if (k === 'mvr_result' || k === 'ch_followon' || k.indexOf('violation_') === 0) hard = true;
        else if (k === 'pre_test' && /^(Result is|Test dated)/.test(i.detail)) hard = true;
        (hard ? stops : blockers).push({ label: i.label, detail: i.detail, key: k, group: i.group });
      } else if (i.status === 'warn') follow.push({ label: i.label, detail: i.detail, key: k, group: i.group });
    });
    if (!hire) blockers.unshift({ label: 'Hire date', detail: 'Enter the hire date in Details', key: 'hire_date', group: 'dqf' });
    var clearance = stops.length ? { state: 'stop', title: 'Do not drive', color: 'bad', stops: stops, blockers: blockers, follow: follow }
      : blockers.length ? { state: 'pending', title: 'Not approved yet', color: 'bad', stops: stops, blockers: blockers, follow: follow }
      : follow.length ? { state: 'approved_followup', title: 'Approved to drive', color: 'ok', stops: stops, blockers: blockers, follow: follow }
      : { state: 'approved', title: 'Approved to drive', color: 'ok', stops: stops, blockers: blockers, follow: follow };
    var signed = !!q.cleared_on;
    clearance.signed = signed; clearance.cleared_on = q.cleared_on || null; clearance.cleared_by = q.cleared_by || null;
    clearance.canSign = !signed && (clearance.state === 'approved' || clearance.state === 'approved_followup');
    clearance.lapsed = signed && (clearance.state === 'stop' || clearance.state === 'pending');

    var counts = { ok: 0, warn: 0, bad: 0 };
    items.forEach(function (i) { if (counts[i.status] !== undefined) counts[i.status]++; });
    var total = counts.ok + counts.warn + counts.bad;
    return { items: items, worst: counts.bad ? 'bad' : counts.warn ? 'warn' : 'ok', counts: counts, pct: total ? Math.round(100 * counts.ok / total) : 100, ended: false, cdl: cdl, clearance: clearance };
  }

  // Random testing tracker for one calendar year (382.305): 50% drug / 10% alcohol of the average number of driver positions
  function randomStats(drivers, dqfMap, tests, year, now) {
    now = now || today();
    var y0 = new Date(year, 0, 1), y1 = new Date(year, 11, 31), daysInYear = diffDays(y0, y1) + 1, poolDays = 0, active = 0, unset = 0;
    drivers.forEach(function (d) {
      var q = dqfMap[d.id];
      if (!q) { if (!d.status || d.status === 'active') unset++; return; }
      if (q.cdl_holder === false) return;
      var from = parse(q.pool_from) || parse(q.hire_date) || y0, to = parse(q.pool_to) || parse(q.terminated_on) || y1;
      if (!parse(q.terminated_on) && !parse(q.pool_to) && d.status && d.status !== 'active') return;
      var s = from > y0 ? from : y0, e = to < y1 ? to : y1;
      if (e >= s) poolDays += diffDays(s, e) + 1;
      if (from <= now && to >= now) active++;
    });
    var avg = poolDays / daysInYear;
    var yearEnd = y1 < now ? y1 : now, elapsed = Math.max(0, diffDays(y0, yearEnd) + 1) / daysInYear;
    function count(sub) {
      var q = [0, 0, 0, 0], total = 0;
      tests.forEach(function (t) {
        if (t.voided_at || t.test_kind !== 'random' || t.substance !== sub || t.result === 'cancelled') return;
        var dt = parse(t.test_date); if (!dt || dt.getFullYear() !== year) return;
        q[Math.floor(dt.getMonth() / 3)]++; total++;
      });
      return { total: total, byQuarter: q };
    }
    var dr = count('drug'), al = count('alcohol');
    function pack(rate, c) { var req = avg * rate; return { required: Math.ceil(req - 1e-9), exact: req, done: c.total, expected: req * elapsed, byQuarter: c.byQuarter, behind: c.total + 0.5 < req * elapsed }; }
    return { year: year, unset: unset, avgPool: avg, activePool: active, drug: pack(RATES.drug, dr), alcohol: pack(RATES.alcohol, al), rates: RATES };
  }

  // How long a stored document must be kept (mirrors the database guard). Returns { date: Date|null, why: string }
  function keepUntil(f, termDate) {
    var t = f.doc_type;
    if (t === 'other' || t === 'program_other') return { date: null, why: 'no required period', free: true };
    var base = parse(f.doc_date) || (f.created_at ? parse(f.created_at) : null);
    if (!base) return { date: null, why: 'unknown date' };
    if (f.retain_years != null) return { date: addYears(base, f.retain_years), why: f.retain_years + ' years (drug and alcohol)' };
    if (['mvr', 'medical_card', 'medical_variance', 'registry_note'].indexOf(t) > -1) return { date: addYears(base, 3), why: '3 years from the document date' };
    if (['da_result', 'da_collection', 'sap_report', 'followup_plan', 'refusal_doc', 'observation_record', 'program_training', 'program_policy'].indexOf(t) > -1) return { date: addYears(base, 5), why: '5 years' };
    if (t === 'drug_test') return { date: addYears(base, 1), why: '1 year' };
    var term = parse(termDate);
    return term ? { date: addYears(term, 3), why: '3 years after employment ends' } : { date: null, why: 'while employed + 3 years' };
  }
  // Retention for a drug / alcohol document, set when the file is added (382.401(b))
  function daRetainYears(result, alcoholLevel, kind) {
    if (kind === 'collection') return 2;
    if (result === 'positive' || result === 'refusal' || (alcoholLevel != null && alcoholLevel >= 0.02)) return 5;
    return 1;
  }

  // 3 business days after a date (Clearinghouse violation reporting)
  function addBusinessDays(d, n) { var r = new Date(d.getTime()); while (n > 0) { r = addDays(r, 1); var w = r.getDay(); if (w !== 0 && w !== 6) n--; } return r; }

  // Company drug and alcohol program checklist (382.601, 382.603, 382.701)
  function programStatus(items, anyCdl, now) {
    now = now || today();
    var by = {}; (items || []).filter(notVoid).forEach(function (i) { (by[i.kind] = by[i.kind] || []).push(i); });
    var out = [];
    function row(kind, label, reg, need, okText, missText) { var n = (by[kind] || []).length; out.push({ kind: kind, label: label, reg: reg, status: n ? 'ok' : (need ? 'bad' : 'na'), detail: n ? okText(by[kind]) : missText, count: n }); }
    if (!anyCdl) return out;
    row('policy', 'Written drug and alcohol policy', '382.601', true, function (a) { return 'On file (' + us(parse(a[0].item_date)) + ')'; }, 'Add the written policy that every driver receives');
    row('educational_materials', 'Educational materials for drivers', '382.601(a)', true, function (a) { return 'On file (' + us(parse(a[0].item_date)) + ')'; }, 'Add the educational materials you give drivers');
    row('supervisor_training', 'Manager training (1 hour drugs + 1 hour alcohol)', '382.603', true, function (a) { return a.map(function (i) { return i.person_name || '?'; }).join(', '); }, 'Anyone who decides on reasonable-suspicion testing needs training. Record who and when');
    row('clearinghouse_registration', 'Company registered in the Clearinghouse', '382.701', true, function (a) { return 'Registered (' + us(parse(a[0].item_date)) + ')'; }, 'Register your company at clearinghouse.fmcsa.dot.gov');
    var plan = (by.query_plan || []).sort(function (a, b) { return (b.review_due || '') < (a.review_due || '') ? -1 : 1; })[0];
    if (!plan) out.push({ kind: 'query_plan', label: 'Clearinghouse query plan (paid checks)', reg: '382.701', status: 'bad', detail: 'Record your query plan and when it renews', count: 0 });
    else { var dd = parse(plan.review_due); var nn = dd ? diffDays(now, dd) : null; out.push({ kind: 'query_plan', label: 'Clearinghouse query plan (paid checks)', reg: '382.701', status: nn === null ? 'ok' : nn < 0 ? 'bad' : nn <= WARN_DAYS ? 'warn' : 'ok', detail: nn === null ? 'On file' : (nn < 0 ? 'Expired ' + us(dd) : 'Renews ' + us(dd)), count: 1 }); }
    row('consortium', 'Testing company (consortium)', '40.355', false, function (a) { return a.map(function (i) { return i.title || i.person_name; }).join(', '); }, 'Optional: who runs your random selection and collections');
    row('mro', 'Review doctor (MRO)', '40.121', false, function (a) { return a.map(function (i) { return i.title || i.person_name; }).join(', '); }, 'Optional: record your MRO');
    row('sap', 'Counselor list (SAP) for violations', '382.605', false, function (a) { return a.length + ' on file'; }, 'Optional: keep a list of SAPs to give a driver after a violation');
    row('mis_report', 'Yearly testing report (only if FMCSA asks)', '382.403', false, function (a) { return a.length + ' on file'; }, 'Only needed if FMCSA notifies you');
    return out;
  }

  // One list of everything that needs attention across all drivers (used by the screen, badge and daily reminder)
  function attentionList(drivers, dqfMap, byDriver, now) {
    now = now || today(); var out = [];
    drivers.forEach(function (d) {
      if (d.status && d.status !== 'active') return;
      var r = evalDriver(d, dqfMap[d.id], byDriver[d.id] || {}, now);
      r.items.forEach(function (i) { if (i.status === 'bad' || i.status === 'warn') out.push({ driver_id: d.id, driver: d.full_name, label: i.label, status: i.status, detail: i.detail, due: i.due, group: i.group }); });
    });
    out.sort(function (a, b) { return (a.status === b.status ? 0 : a.status === 'bad' ? -1 : 1) || (a.driver || '').localeCompare(b.driver || ''); });
    return out;
  }


  // ---- Test result emails (MRO reports as PDF): read the report text and match it to a driver
  var MRO_KINDS = [[/pre[\s-]*employ/i, 'pre_employment'], [/random/i, 'random'], [/post[\s-]*accident/i, 'post_accident'], [/reasonable/i, 'reasonable_suspicion'], [/return[\s-]*to[\s-]*duty/i, 'return_to_duty'], [/follow[\s-]*up/i, 'follow_up']];
  function toIsoDate(m) {
    if (!m) return null; var p = m.split('/'); var y = +p[2]; if (y < 100) y += 2000;
    var mo = +p[0], d = +p[1]; if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
    return y + '-' + (mo < 10 ? '0' : '') + mo + '-' + (d < 10 ? '0' : '') + d;
  }
  function parseMroReport(text) {
    var t = String(text || '').replace(/\r/g, '');
    var out = { isMro: false, ok: false, name: null, last: null, first: null, kind: null, reason: null, result: null, collection: null, verified: null, specimen: null, problems: [] };
    out.isMro = /medical review (service|officer)|controlled substance test result/i.test(t) && /(donor information|date of collection|test reason)/i.test(t);
    if (!out.isMro) return out;
    var h = /\b(NEGATIVE[\s-]*DILUTE|NEGATIVE|POSITIVE|REFUSAL(?:\s+TO\s+TEST)?|REFUSED|CANCELL?ED)\s+(?:TEST\s+)?RESULT/i.exec(t);
    if (h) { var w = h[1].toUpperCase(); out.result = /DILUTE/.test(w) ? 'negative_dilute' : /^NEGATIVE/.test(w) ? 'negative' : /POSITIVE/.test(w) ? 'positive' : /REFUS/.test(w) ? 'refusal' : 'cancelled'; }
    else out.problems.push('Could not find the result heading');
    var donor = t.split(/donor information/i)[1] || t;
    var nm = /\bName:?\s*([A-Za-z'.\-]+(?:[ \t][A-Za-z'.\-]+)*)[ \t]*,[ \t]*([A-Za-z'.\-]+(?:[ \t][A-Za-z'.\-]+)?)/.exec(donor);
    if (nm) { out.last = nm[1].trim(); out.first = nm[2].trim(); out.name = out.first + ' ' + out.last; } else out.problems.push('Could not read the driver name');
    var rs = /Test Reason:?[ \t]*\n?[ \t]*([^\n]+)/i.exec(t);
    if (rs) { out.reason = rs[1].trim(); MRO_KINDS.forEach(function (k) { if (!out.kind && k[0].test(rs[1])) out.kind = k[1]; }); }
    if (!out.kind) out.problems.push('Could not read why the test was done');
    var dc = /Date of Collection:?\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/i.exec(t), mv = /MRO Verified(?:\s*\/\s*Sent)?:?\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/i.exec(t);
    out.collection = dc ? toIsoDate(dc[1]) : null; out.verified = mv ? toIsoDate(mv[1]) : null;
    if (!out.collection && !out.verified) out.problems.push('Could not read the test date');
    var sp = /Spec\.?\s*#:?\s*(\d+)/i.exec(t); out.specimen = sp ? sp[1] : null;
    // a "negative" heading with a positive line is suspicious: make a person look
    if ((out.result === 'negative' || out.result === 'negative_dilute') && /^\s*positive\s+[A-Z0-9]/im.test(t)) { out.problems.push('Heading says negative but a line says positive'); out.result = null; }
    out.ok = !!(out.result && out.name && out.kind && (out.collection || out.verified));
    return out;
  }
  function normName(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean); }
  // Returns { driver } when exactly one driver fits, else { candidates: [...] }
  function matchDriver(last, first, drivers) {
    var L = normName(last), F = normName(first).slice(0, 1), cand = [];
    (drivers || []).forEach(function (d) {
      var tk = normName(d.full_name);
      if (L.length && F.length && L.every(function (x) { return tk.indexOf(x) > -1; }) && tk.indexOf(F[0]) > -1) cand.push(d);
    });
    if (cand.length > 1) { var act = cand.filter(function (d) { return !d.status || d.status === 'active'; }); if (act.length === 1) return { driver: act[0], narrowed: true }; }
    return cand.length === 1 ? { driver: cand[0] } : { candidates: cand };
  }

  var api = { parseMroReport: parseMroReport, matchDriver: matchDriver, evalDriver: evalDriver, randomStats: randomStats, keepUntil: keepUntil, daRetainYears: daRetainYears, addBusinessDays: addBusinessDays,
    programStatus: programStatus, attentionList: attentionList, parse: parse, iso: iso, addDays: addDays, addMonths: addMonths, diffDays: diffDays, us: us, today: today, RATES: RATES, WARN_DAYS: WARN_DAYS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DQFCore = api;
})(typeof window !== 'undefined' ? window : this);
