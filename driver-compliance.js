/* Driver Compliance screen for the dispatch portal (admins only). Rules live in driver-compliance-core.js. */
(function () {
  'use strict';
  var C = window.DQFCore;
  var S = { loaded: false, err: null, drivers: [], dqf: {}, files: [], mvrs: [], queries: [], tests: [], viol: [], prog: [], inbox: [], inboxErr: null, subs: [], tab: 'todo', openId: null, sub: 'check', showFormer: false };
  var F = null; // the form that is open
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return window.escHtml ? window.escHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var say = function (m, t) { if (window.toast) window.toast(m, t || 'success'); };
  var todayIso = function () { return C.iso(C.today()); };

  var DOC_LABELS = { application: 'Employment application', road_test: 'Road test certificate', prev_employer: 'Previous employer replies', license: 'License copy', medical_card: 'Medical card copy', medical_variance: 'Medical waiver / exemption', registry_note: 'National Registry note', eldt: 'Training certificate (ELDT)', psp: 'PSP report', policy_receipt: 'Signed drug & alcohol policy', clearinghouse_consent: 'Clearinghouse consent', clearinghouse_result: 'Clearinghouse result', mvr: 'Driving record (MVR)', drug_test: 'Drug test (older upload)', training: 'Training', da_result: 'Drug / alcohol test result', da_collection: 'Test collection form', sap_report: 'Counselor (SAP) report', followup_plan: 'Follow-up plan', refusal_doc: 'Refusal record', observation_record: 'Observation record', program_policy: 'Company policy', program_training: 'Manager training certificate', program_other: 'Company document', other: 'Other' };
  var UPLOAD_TYPES = ['application', 'road_test', 'prev_employer', 'license', 'medical_card', 'medical_variance', 'registry_note', 'eldt', 'psp', 'policy_receipt', 'clearinghouse_consent', 'other'];
  var TEST_KINDS = [['pre_employment', 'Before hiring'], ['random', 'Random'], ['post_accident', 'After an accident'], ['reasonable_suspicion', 'Reasonable suspicion'], ['return_to_duty', 'Return to duty'], ['follow_up', 'Follow-up']];
  var RESULTS = [['pending', 'Waiting for result'], ['negative', 'Negative'], ['negative_dilute', 'Negative (dilute)'], ['positive', 'Positive'], ['refusal', 'Refused / did not finish'], ['cancelled', 'Cancelled']];
  var KIND_LABEL = {}; TEST_KINDS.forEach(function (k) { KIND_LABEL[k[0]] = k[1]; });
  var RES_LABEL = {}; RESULTS.forEach(function (k) { RES_LABEL[k[0]] = k[1]; });

  function css() {
    if ($('dqf-style')) return;
    var s = document.createElement('style'); s.id = 'dqf-style';
    s.textContent = '.dq-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px}.dq-tab{padding:9px 16px;border-radius:8px;border:1px solid var(--border);background:transparent;color:var(--text2);cursor:pointer;font-weight:600;font-size:13px}.dq-tab.on{background:var(--accent,#d95f2a);color:#fff;border-color:transparent}.dq-hint{font-size:12px;color:var(--text3);margin:2px 0 12px}.dq-reg{font-size:10px;color:var(--text3);font-family:var(--mono)}.dq-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:16px}.dq-card{border:1px solid var(--border2,var(--border));border-radius:10px;padding:12px}.dq-card b{display:block;font-size:24px}.dq-card span{font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:.04em}.dq-bar{height:8px;border-radius:6px;background:var(--border);overflow:hidden;min-width:70px}.dq-bar i{display:block;height:100%;background:#2f9e5a}.dq-row{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border);flex-wrap:wrap}.dq-sec{font-weight:700;margin:18px 0 6px}.dq-dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:8px}#dqf-driver-modal .modal,#dqf-form-modal .modal{max-height:92vh;overflow:auto}#dqf-driver-modal .modal>*,#dqf-form-modal .modal>*{flex-shrink:0}';
    document.head.appendChild(s);
  }
  function overlays() {
    if ($('dqf-driver-modal')) return;
    var a = document.createElement('div'); a.className = 'modal-overlay'; a.id = 'dqf-driver-modal'; a.innerHTML = '<div class="modal" style="width:880px;max-width:96vw" id="dqf-driver-body"></div>';
    var b = document.createElement('div'); b.className = 'modal-overlay'; b.id = 'dqf-form-modal'; b.style.zIndex = 1200; b.innerHTML = '<div class="modal" style="width:560px;max-width:96vw" id="dqf-form-body"></div>';
    document.body.appendChild(a); document.body.appendChild(b);
  }

  // ---------- loading ----------
  function isMissingTable(e) { return e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache|Could not find the table/i.test(e.message || '')); }
  async function load() {
    var q = [
      sb.from('drivers').select('*').order('full_name'),
      sb.from('driver_dqf').select('*'),
      sb.from('driver_files').select('id,driver_id,doc_type,file_path,file_name,expires_at,doc_date,retain_years,record_kind,record_id,notes,created_at').order('created_at', { ascending: false }),
      sb.from('driver_mvr_reviews').select('*').is('voided_at', null).order('mvr_date', { ascending: false }),
      sb.from('driver_ch_queries').select('*').is('voided_at', null).order('queried_on', { ascending: false }),
      sb.from('driver_dot_tests').select('*').is('voided_at', null).order('test_date', { ascending: false }),
      sb.from('driver_dot_violations').select('*').is('voided_at', null).order('occurred_on', { ascending: false }),
      sb.from('da_program_items').select('*').is('voided_at', null).order('created_at', { ascending: false })
    ];
    var r = await Promise.all(q);
    var bad = r.filter(function (x) { return x.error; })[0];
    if (bad) { S.err = isMissingTable(bad.error) ? 'setup' : bad.error.message; S.loaded = false; return false; }
    S.err = null; S.drivers = r[0].data || []; S.dqf = {}; (r[1].data || []).forEach(function (x) { S.dqf[x.driver_id] = x; });
    S.files = r[2].data || []; S.mvrs = r[3].data || []; S.queries = r[4].data || []; S.tests = r[5].data || []; S.viol = r[6].data || []; S.prog = r[7].data || [];
    try { var ib = await sb.from('da_inbox').select('*').order('created_at', { ascending: false }).limit(100); S.inbox = (ib && ib.data) || []; S.inboxErr = ib && ib.error ? (isMissingTable(ib.error) ? 'setup' : ib.error.message) : null; } catch (e) { S.inbox = []; S.inboxErr = 'setup'; }
    try { var sr = await sb.from('driver_info_submissions').select('*').order('created_at', { ascending: false }).limit(300); S.subs = (sr && !sr.error && sr.data) || []; } catch (e) { S.subs = []; }
    S.loaded = true; return true;
  }
  function forDriver(id) {
    var f = function (a) { return a.filter(function (x) { return x.driver_id === id; }); };
    return { files: f(S.files), mvrs: f(S.mvrs), queries: f(S.queries), tests: f(S.tests), viol: f(S.viol) };
  }
  function byDriverMap() { var m = {}; S.drivers.forEach(function (d) { m[d.id] = forDriver(d.id); }); return m; }
  function evalAll() { var out = {}; S.drivers.forEach(function (d) { out[d.id] = C.evalDriver(d, S.dqf[d.id], forDriver(d.id)); }); return out; }
  function isSetUp(d) { return !!S.dqf[d.id]; }
  function activeDrivers() { return S.drivers.filter(function (d) { var q = S.dqf[d.id]; if (q && q.terminated_on && C.parse(q.terminated_on) <= C.today()) return false; return !d.status || d.status === 'active'; }); }

  // ---------- small html helpers ----------
  function tag(st) { return st === 'ok' ? '<span class="tag tag-green">OK</span>' : st === 'warn' ? '<span class="tag tag-orange">Soon</span>' : st === 'bad' ? '<span class="tag tag-red">Needs action</span>' : '<span class="tag tag-muted">Not needed</span>'; }
  function dot(st) { var c = st === 'ok' ? '#2f9e5a' : st === 'warn' ? '#e8a020' : st === 'bad' ? '#d64545' : '#8a8f98'; return '<span class="dq-dot" style="background:' + c + '"></span>'; }
  function btn(label, js, cls) { return '<button class="' + (cls || 'action-btn-neutral') + ' action-btn-sm" onclick="' + js + '">' + label + '</button>'; }

  function clearBanner(e, d) {
    var c = e.clearance; if (!c || e.ended) return '';
    var col = c.color === 'ok' ? '#2f9e5a' : '#d64545', h;
    var list = function (a) { return '<ul style="margin:6px 0 0 18px;padding:0;font-size:13px">' + a.map(function (i) { return '<li><b>' + esc(i.label) + '</b>: ' + esc(i.detail) + '</li>'; }).join('') + '</ul>'; };
    h = '<div style="border:2px solid ' + col + ';border-radius:10px;padding:12px 14px;margin:14px 0 0"><div style="font-size:18px;font-weight:800;color:' + col + '">' + (c.color === 'ok' ? '✓ ' : '✕ ') + esc(c.title) + (c.state === 'pending' ? ' (' + c.blockers.length + ' to finish)' : '') + '</div>';
    if (c.state === 'stop') h += '<div class="dq-hint" style="margin:4px 0 0;color:#d64545"><b>This driver cannot drive a CMV right now:</b></div>' + list(c.stops) + (c.blockers.length ? '<div class="dq-hint" style="margin:8px 0 0">Also still to finish:</div>' + list(c.blockers) : '');
    else if (c.state === 'pending') h += '<div class="dq-hint" style="margin:4px 0 0">Do not put this driver on the road until these are done:</div>' + list(c.blockers);
    else h += '<div class="dq-hint" style="margin:4px 0 0">Every required hiring item is on file.' + (c.follow.length ? ' Still finish these soon:' : '') + '</div>' + (c.follow.length ? list(c.follow) : '');
    if (c.signed && !c.lapsed) h += '<div class="dq-hint" style="margin:8px 0 0">Signed off by <b>' + esc(c.cleared_by || '') + '</b> on ' + C.us(C.parse(c.cleared_on)) + '</div>';
    if (c.lapsed) h += '<div class="dq-hint" style="margin:8px 0 0;color:#d64545"><b>The earlier sign-off (' + C.us(C.parse(c.cleared_on)) + ') no longer applies.</b> Fix the items above, then sign off again.</div>' + '<div style="margin-top:8px">' + btn('Clear old sign-off', 'DQF.signoff(false)') + '</div>';
    if (c.canSign) h += '<div style="margin-top:10px">' + btn('Sign off: approved for hire', 'DQF.signoff(true)', 'action-btn') + '</div>';
    return h + '</div>';
  }
  function clearPill(e) {
    var c = e.clearance; if (!c) return '<span class="tag tag-muted">Former</span>';
    if (c.state === 'stop') return '<span class="tag tag-red">Do not drive</span>';
    if (c.state === 'pending') return '<span class="tag tag-red">Not approved · ' + c.blockers.length + ' left</span>';
    return '<span class="tag tag-green">Approved' + (c.signed ? ' ✓ signed' : ' · needs sign-off') + '</span>';
  }
  async function signoff(on) {
    var d = curDriver(); if (!d) return;
    var patch = on ? { cleared_on: todayIso(), cleared_by: me() || 'Admin' } : { cleared_on: null, cleared_by: null };
    var r = await sb.from('driver_dqf').update(patch).eq('driver_id', d.id);
    if (r.error) { say(/cleared_on|cleared_by|schema cache/i.test(r.error.message) ? 'Sign-off needs a one-time database update. Ask Claude to run tools/driver-clearance.sql.' : 'Error: ' + r.error.message, 'error'); return; }
    log(on ? 'Approved driver for hire' : 'Cleared driver approval', d.id, {}); say(on ? 'Signed off: approved for hire' : 'Old sign-off cleared'); await refresh();
  }

  // ---------- forms ----------
  function fieldHtml(f) {
    var id = 'dqf-f-' + f.k, v = f.val == null ? '' : f.val, lab = '<div class="form-label">' + esc(f.label) + (f.req ? ' *' : '') + '</div>';
    var hint = f.hint ? '<div class="dq-hint" style="margin:3px 0 0">' + esc(f.hint) + '</div>' : '';
    var inp;
    if (f.type === 'select') inp = '<select class="form-input" id="' + id + '">' + f.opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(v) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>';
    else if (f.type === 'textarea') inp = '<textarea class="form-input" id="' + id + '" rows="2">' + esc(v) + '</textarea>';
    else if (f.type === 'file') inp = '<input class="form-input" type="file" id="' + id + '" accept="image/*,application/pdf">';
    else if (f.type === 'checkbox') return '<label style="display:flex;gap:8px;align-items:center;font-size:13px;margin:8px 0"><input type="checkbox" id="' + id + '"' + (v ? ' checked' : '') + '> ' + esc(f.label) + '</label>' + hint;
    else inp = '<input class="form-input" type="' + (f.type || 'text') + '" id="' + id + '" value="' + esc(v) + '"' + (f.step ? ' step="' + f.step + '"' : '') + '>';
    return '<div class="form-group">' + lab + inp + hint + '</div>';
  }
  function openForm(title, hint, fields, onSave) {
    overlays(); F = { fields: fields, onSave: onSave };
    $('dqf-form-body').innerHTML = '<div class="modal-title">' + esc(title) + '</div>' + (hint ? '<div class="dq-hint">' + hint + '</div>' : '') + fields.map(fieldHtml).join('') +
      '<div class="modal-footer"><button class="btn-cancel" onclick="DQF.closeForm()">Cancel</button><button class="btn-save" id="dqf-form-save" onclick="DQF.submitForm()">Save</button></div>';
    $('dqf-form-modal').classList.add('open');
  }
  async function submitForm() {
    if (!F) return; var vals = {}, file = null, missing = [];
    F.fields.forEach(function (f) {
      var el = $('dqf-f-' + f.k); if (!el) return;
      if (f.type === 'file') { file = el.files[0] || null; if (f.req && !file) missing.push(f.label); return; }
      var v = f.type === 'checkbox' ? el.checked : el.value.trim();
      if (f.req && (v === '' || v == null)) missing.push(f.label);
      vals[f.k] = (v === '' ? null : v);
    });
    if (missing.length) { say('Please fill in: ' + missing.join(', '), 'error'); return; }
    if (file) { if (!(/^image\//.test(file.type) || file.type === 'application/pdf')) { say('Photo or PDF only', 'error'); return; } if (file.size > 15 * 1024 * 1024) { say('File is too large (15 MB max)', 'error'); return; } }
    var b = $('dqf-form-save'); b.disabled = true; b.textContent = 'Saving...';
    try { var ok = await F.onSave(vals, file); if (ok !== false) { closeForm(); } }
    catch (e) { say('Error: ' + (e.message || e), 'error'); }
    finally { b.disabled = false; b.textContent = 'Save'; }
  }
  function closeForm() { $('dqf-form-modal').classList.remove('open'); F = null; }

  async function uploadFile(file, driverId, docType, meta) {
    var safe = (file.name || 'file').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);
    var path = 'driver-files/' + (driverId || 'program') + '/' + Date.now() + '-' + safe;
    var up = await sb.storage.from('driver-documents').upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) throw up.error;
    var row = Object.assign({ driver_id: driverId || null, doc_type: docType, file_path: path, file_name: file.name || safe, uploaded_by: (currentUser && currentUser.id) || null }, meta || {});
    var ins = await sb.from('driver_files').insert(row);
    if (ins.error) { try { await sb.storage.from('driver-documents').remove([path]); } catch (e) { } throw ins.error; }
  }
  function me() { var e = $('sidebar-user'); return e ? e.textContent : ''; }
  function log(action, id, details) { try { logActivity(action, 'driver', id || null, details || {}); } catch (e) { } }
  async function refresh(keepModal) { await load(); render(); if (S.openId && $('dqf-driver-modal').classList.contains('open')) renderDriver(); badge(); }

  // ---------- main screen ----------
  function show() {
    css(); overlays();
    var root = $('dqf-root'); if (!root) return;
    root.innerHTML = '<div class="loading">Loading...</div>';
    load().then(function () { render(); badge(); });
  }
  function render() {
    var root = $('dqf-root'); if (!root) return;
    if (S.err === 'setup') { root.innerHTML = '<div class="panel"><div class="panel-body"><div class="modal-title" style="margin-bottom:8px">One-time setup needed</div><div style="font-size:14px;line-height:1.6;color:var(--text2)">The Driver Compliance tables are not in the database yet. Ask Claude to run <b>tools/driver-compliance.sql</b> in Supabase (it only adds new tables).</div></div></div>'; return; }
    if (S.err) { root.innerHTML = '<div class="panel"><div class="panel-body"><div class="empty">Error: ' + esc(S.err) + '</div></div></div>'; return; }
    var waiting = inboxWaiting().length, tabs = [['todo', 'To Do'], ['drivers', 'Drivers'], ['da', 'Drug & Alcohol'], ['inbox', 'Test Results' + (waiting ? ' (' + waiting + ')' : '')], ['records', 'Records']];
    var html = '<div class="dq-tabs">' + tabs.map(function (t) { return '<button class="dq-tab' + (S.tab === t[0] ? ' on' : '') + '" onclick="DQF.tab(\'' + t[0] + '\')">' + t[1] + '</button>'; }).join('') + '<a class="dq-tab" style="margin-left:auto;text-decoration:none" href="/hiring-checklist.pdf" target="_blank" rel="noopener">Print hiring checklist</a></div>';
    if (waiting && S.tab !== 'inbox') html += '<div class="panel" style="margin-bottom:16px;border-color:#e8a020"><div class="panel-body"><b>' + waiting + ' test result' + (waiting === 1 ? '' : 's') + ' from email waiting for you.</b> ' + btn('Review', 'DQF.tab(\'inbox\')', 'action-btn') + '</div></div>';
    html += S.tab === 'todo' ? viewTodo() : S.tab === 'drivers' ? viewDrivers() : S.tab === 'da' ? viewDA() : S.tab === 'inbox' ? viewInbox() : viewRecords();
    $('dqf-root').innerHTML = html;
  }
  function setTab(t) { S.tab = t; render(); }

  function todoItems() {
    var list = C.attentionList(activeDrivers().filter(isSetUp), S.dqf, byDriverMap());
    var anyCdl = activeDrivers().some(function (d) { return (S.dqf[d.id] || {}).cdl_holder !== false; });
    var comp = C.programStatus(S.prog, anyCdl).filter(function (p) { return p.status === 'bad' || p.status === 'warn'; });
    return { drivers: list, company: comp, unset: activeDrivers().filter(function (d) { return !isSetUp(d); }) };
  }
  function viewTodo() {
    var t = todoItems(), red = t.drivers.filter(function (i) { return i.status === 'bad'; }).length + t.company.filter(function (i) { return i.status === 'bad'; }).length;
    var org = t.drivers.length + t.company.length - red;
    var h = '<div class="dq-cards"><div class="dq-card"><b style="color:' + (red ? '#d64545' : '#2f9e5a') + '">' + red + '</b><span>Need action now</span></div><div class="dq-card"><b style="color:' + (org ? '#e8a020' : '#2f9e5a') + '">' + org + '</b><span>Coming up soon</span></div><div class="dq-card"><b>' + activeDrivers().length + '</b><span>Active drivers</span></div></div>';
    if (t.unset.length) h += '<div class="panel" style="margin-bottom:16px"><div class="panel-body"><b>' + t.unset.length + ' driver' + (t.unset.length === 1 ? '' : 's') + ' not set up yet.</b> <span style="color:var(--text2);font-size:13px">Tell me if each one is hired for CDL work (semis) or box trucks only, so I know which rules apply.</span> ' + btn('Set them up', 'DQF.tab(\'drivers\')', 'action-btn') + '</div></div>';
    if (!t.drivers.length && !t.company.length && !t.unset.length) return h + '<div class="panel"><div class="panel-body"><div style="font-size:18px;font-weight:700;color:#2f9e5a">✓ Nothing is missing right now</div><div class="dq-hint">Every driver file is complete and nothing expires in the next 60 days.</div></div></div>';
    h += '<div class="panel"><div class="panel-header"><div class="panel-title">To do</div></div><div class="panel-body">';
    h += t.drivers.map(function (i) { return '<div class="dq-row"><div style="min-width:0">' + dot(i.status) + '<b>' + esc(i.driver) + '</b> — ' + esc(i.label) + '<div class="dq-hint" style="margin:2px 0 0 18px">' + esc(i.detail) + '</div></div><div>' + btn('Open file', 'DQF.open(\'' + i.driver_id + '\',\'' + (i.group === 'da' ? 'da' : 'check') + '\')') + '</div></div>'; }).join('');
    h += t.company.map(function (i) { return '<div class="dq-row"><div>' + dot(i.status) + '<b>Company</b> — ' + esc(i.label) + '<div class="dq-hint" style="margin:2px 0 0 18px">' + esc(i.detail) + '</div></div><div>' + btn('Open', 'DQF.tab(\'da\')') + '</div></div>'; }).join('');
    return h + '</div></div>';
  }

  function viewDrivers() {
    var ev = evalAll(), rows = S.drivers.filter(function (d) { var e = ev[d.id]; return S.showFormer ? true : !(e && e.ended) && (!d.status || d.status === 'active'); });
    var h = '<div class="dq-hint">Each driver has a checklist. Green means done, orange means something expires soon, red means missing or overdue.</div>';
    h += '<label style="font-size:12px;color:var(--text2);display:flex;gap:6px;align-items:center;margin-bottom:8px"><input type="checkbox" ' + (S.showFormer ? 'checked' : '') + ' onchange="DQF.former(this.checked)"> Show former drivers</label>';
    h += subDocsPanel();
    h += '<div class="panel"><table class="data-table"><thead><tr><th>Driver</th><th>Type</th><th>Hiring status</th><th>File</th><th>Medical card</th><th>License</th><th></th></tr></thead><tbody>';
    h += rows.map(function (d) {
      var q = S.dqf[d.id], e = ev[d.id];
      if (!q) return '<tr><td class="td-primary">' + esc(dupLabel(d)) + '</td><td colspan="5" style="color:var(--text3);font-size:13px">Does this driver drive trucks that need a CDL (semis)? Choose No if hired only for box trucks, even if they hold a CDL.</td><td style="white-space:nowrap">' + btn('Yes, CDL work', 'DQF.quickSetup(\'' + d.id + '\',true)', 'action-btn') + ' ' + btn('No, box truck only', 'DQF.quickSetup(\'' + d.id + '\',false)') + '</td></tr>';
      var med = e.items.filter(function (i) { return i.key === 'medical'; })[0], lic = e.items.filter(function (i) { return i.key === 'license'; })[0];
      return '<tr><td class="td-primary">' + esc(dupLabel(d)) + '</td><td>' + (e.cdl ? '<span class="tag tag-blue">CDL</span>' : '<span class="tag tag-muted">No CDL</span>') + '</td><td>' + clearPill(e) + '</td><td>' + (e.ended ? '<span class="tag tag-muted">Former</span>' : dot(e.worst) + e.pct + '% complete') + '</td><td>' + (med ? dot(med.status) + '<span style="font-size:12px">' + esc(med.detail.split(' (')[0]) + '</span>' : '—') + '</td><td>' + (lic ? dot(lic.status) + '<span style="font-size:12px">' + esc(lic.detail.split(' (')[0]) + '</span>' : '—') + '</td><td>' + btn('Open file', 'DQF.open(\'' + d.id + '\')', 'action-btn') + '</td></tr>';
    }).join('') || '<tr><td colspan="7"><div class="empty">No drivers yet</div></td></tr>';
    return h + '</tbody></table></div>';
  }

  // ---------- Drug & Alcohol tab ----------
  function bar(done, need) { var p = need > 0 ? Math.min(100, Math.round(100 * done / need)) : 100; return '<div class="dq-bar"><i style="width:' + p + '%"></i></div>'; }
  function viewDA() {
    var year = C.today().getFullYear(), anyCdl = activeDrivers().some(function (d) { return (S.dqf[d.id] || {}).cdl_holder !== false; });
    if (!anyCdl) return '<div class="panel"><div class="panel-body"><div class="empty">None of your drivers need drug and alcohol testing (no CDL drivers).</div></div></div>';
    var rs = C.randomStats(S.drivers, S.dqf, S.tests, year);
    var h = '<div class="dq-hint">Only drivers hired for CDL work are in the testing program. FMCSA requires random tests every year: <b>' + Math.round(C.RATES.drug * 100) + '%</b> of your drivers for drugs and <b>' + Math.round(C.RATES.alcohol * 100) + '%</b> for alcohol. Spread them out through the year.</div>';
    if (rs.unset) h += '<div class="dq-hint" style="color:#e8a020"><b>' + rs.unset + ' driver' + (rs.unset === 1 ? '' : 's') + ' not set up yet are not counted.</b> Choose CDL or No CDL for each on the Drivers tab, and the numbers below will update.</div>';
    function box(title, o) { var need = o.required; return '<div class="dq-card"><span>' + title + '</span><b style="color:' + (o.behind ? '#e8a020' : 'inherit') + '">' + o.done + ' of ' + need + '</b>' + bar(o.done, need) + '<div class="dq-hint" style="margin:6px 0 0">' + (o.behind ? 'Behind: about ' + Math.ceil(o.expected) + ' should be done by now' : 'On track') + ' · by quarter ' + o.byQuarter.join(' / ') + '</div></div>'; }
    h += '<div class="dq-cards">' + box('Random drug tests ' + year, rs.drug) + box('Random alcohol tests ' + year, rs.alcohol) + '<div class="dq-card"><span>CDL drivers in the pool</span><b>' + rs.activePool + '</b><div class="dq-hint" style="margin:6px 0 0">Average this year: ' + rs.avgPool.toFixed(1) + '</div></div></div>';
    // open violations
    var open = S.viol.filter(function (v) { return !v.closed_on; });
    if (open.length) {
      h += '<div class="panel" style="margin-bottom:16px;border-color:#d64545"><div class="panel-header"><div class="panel-title" style="color:#d64545">Open violations (driver cannot drive)</div></div><div class="panel-body">' + open.map(function (v) {
        var d = S.drivers.filter(function (x) { return x.id === v.driver_id; })[0] || {}; var due = (v.kind !== 'positive_drug' && !v.reported_to_clearinghouse_on) ? ' · report to Clearinghouse by ' + C.us(C.addBusinessDays(C.parse(v.occurred_on), 3)) : '';
        return '<div class="dq-row"><div><b>' + esc(d.full_name || '') + '</b> — ' + esc(kindLabel(v.kind)) + ' on ' + C.us(C.parse(v.occurred_on)) + '<div class="dq-hint" style="margin:2px 0 0">' + (v.removed_from_duty_on ? '✓ taken off driving' : '✗ take off driving now') + ' · ' + (v.sap_referral_on ? '✓ counselor list given' : '✗ give counselor (SAP) list') + (v.rtd_result === 'negative' ? ' · ✓ return-to-duty negative' : ' · ✗ return-to-duty test') + esc(due) + '</div></div><div>' + btn('Update steps', 'DQF.editViol(\'' + v.id + '\')', 'action-btn') + '</div></div>';
      }).join('') + '</div></div>';
    }
    // company checklist
    var prog = C.programStatus(S.prog, anyCdl);
    h += '<div class="panel" style="margin-bottom:16px"><div class="panel-header"><div class="panel-title">Company drug & alcohol program</div>' + btn('+ Add record', 'DQF.addProg()', 'action-btn') + '</div><div class="panel-body">' + prog.map(function (p) { return '<div class="dq-row"><div>' + dot(p.status) + '<b>' + esc(p.label) + '</b> <span class="dq-reg">' + esc(p.reg) + '</span><div class="dq-hint" style="margin:2px 0 0 18px">' + esc(p.detail) + '</div></div><div>' + tag(p.status) + '</div></div>'; }).join('') + '</div></div>';
    if (S.prog.length) h += '<div class="panel" style="margin-bottom:16px"><div class="panel-header"><div class="panel-title">Company records on file</div></div><table class="data-table"><thead><tr><th>Type</th><th>Name</th><th>Date</th><th>Renews</th><th></th></tr></thead><tbody>' + S.prog.map(function (p) { var f = S.files.filter(function (x) { return x.record_id === p.id; })[0]; return '<tr><td>' + esc(progLabel(p.kind)) + '</td><td>' + esc(p.title || p.person_name || '') + (p.title && p.person_name ? ' · ' + esc(p.person_name) : '') + '</td><td>' + (p.item_date ? C.us(C.parse(p.item_date)) : '—') + '</td><td>' + (p.review_due ? C.us(C.parse(p.review_due)) : '—') + '</td><td style="white-space:nowrap">' + (f ? btn('View file', 'DQF.view(\'' + esc(f.file_path) + '\')') + ' ' : '') + btn('Remove', 'DQF.voidProg(\'' + p.id + '\')', 'action-btn-danger') + '</td></tr>'; }).join('') + '</tbody></table></div>';
    // recent tests
    h += '<div class="panel"><div class="panel-header"><div class="panel-title">Recent tests</div>' + btn('+ Add a test', 'DQF.addTest()', 'action-btn') + '</div><table class="data-table"><thead><tr><th>Date</th><th>Driver</th><th>Type</th><th>Test</th><th>Result</th><th></th></tr></thead><tbody>' + (S.tests.slice(0, 25).map(function (t) { var d = S.drivers.filter(function (x) { return x.id === t.driver_id; })[0] || {}; return '<tr><td>' + C.us(C.parse(t.test_date)) + '</td><td class="td-primary">' + esc(d.full_name || '') + '</td><td>' + esc(KIND_LABEL[t.test_kind] || t.test_kind) + '</td><td>' + (t.substance === 'drug' ? 'Drug' : 'Alcohol') + '</td><td>' + resTag(t) + '</td><td>' + btn('Remove', 'DQF.voidRec(\'driver_dot_tests\',\'' + t.id + '\')', 'action-btn-danger') + '</td></tr>'; }).join('') || '<tr><td colspan="6"><div class="empty">No tests recorded yet</div></td></tr>') + '</tbody></table></div>';
    return h;
  }
  function kindLabel(k) { return { positive_drug: 'Positive drug test', alcohol_04: 'Alcohol 0.04 or higher', refusal: 'Refused a test', actual_knowledge: 'Drug/alcohol use known', other: 'Other violation' }[k] || k; }
  function progLabel(k) { return { policy: 'Written policy', educational_materials: 'Educational materials', supervisor_training: 'Manager training', consortium: 'Testing company', mro: 'Review doctor (MRO)', sap: 'Counselor (SAP)', clearinghouse_registration: 'Clearinghouse registration', query_plan: 'Clearinghouse query plan', mis_report: 'Yearly testing report', other: 'Other' }[k] || k; }
  function resTag(t) { var r = t.result; var cls = r === 'positive' || r === 'refusal' ? 'tag-red' : r === 'pending' ? 'tag-orange' : r === 'cancelled' ? 'tag-muted' : 'tag-green'; return '<span class="tag ' + cls + '">' + esc(RES_LABEL[r] || r) + (t.alcohol_level != null ? ' (' + esc(t.alcohol_level) + ')' : '') + '</span>'; }

  // ---------- Records tab ----------
  function viewRecords() {
    var rows = [['Driver file (application, MVRs, road test, medical card, license copy)', 'While the driver works for you + 3 years after', '391.51'], ['Yearly MVR, review note, medical card copy, waivers', '3 years from the date of the document', '391.51(d)'], ['Positive tests, refusals, alcohol 0.02 or more, counselor (SAP) reports', '5 years', '382.401'], ['Test collection records', '2 years', '382.401'], ['Negative drug tests and alcohol under 0.02', '1 year', '382.401'], ['Each Clearinghouse check', '3 years', '382.701(e)'], ['Manager training records', 'As long as they supervise + 2 years', '382.401']];
    var h = '<div class="dq-hint">The portal blocks deleting a document before its keep-until date. Records are never erased from here: a wrong entry is "removed" with a reason, and the original is kept.</div>';
    h += '<div class="panel" style="margin-bottom:16px"><div class="panel-header"><div class="panel-title">How long to keep records</div></div><table class="data-table"><thead><tr><th>Record</th><th>Keep for</th><th>Rule</th></tr></thead><tbody>' + rows.map(function (r) { return '<tr><td>' + esc(r[0]) + '</td><td><b>' + esc(r[1]) + '</b></td><td class="dq-reg">' + esc(r[2]) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    h += '<div class="panel"><div class="panel-header"><div class="panel-title">Download for an audit</div></div><div class="panel-body" style="display:flex;gap:8px;flex-wrap:wrap">' + btn('All tests (spreadsheet)', 'DQF.csv(\'tests\')', 'action-btn') + btn('Clearinghouse checks (spreadsheet)', 'DQF.csv(\'queries\')', 'action-btn') + btn('Driving records (spreadsheet)', 'DQF.csv(\'mvrs\')', 'action-btn') + btn('Driver status summary (spreadsheet)', 'DQF.csv(\'summary\')', 'action-btn') + '</div><div class="dq-hint" style="padding:0 16px 14px">For one driver\'s full file, open the driver and press "Print audit sheet".</div></div>';
    return h;
  }
  function csvCell(v) { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function csv(kind) {
    var name = function (id) { var d = S.drivers.filter(function (x) { return x.id === id; })[0]; return d ? d.full_name : ''; }, rows;
    if (kind === 'tests') rows = [['Driver', 'Date', 'Type', 'Drug/Alcohol', 'Result', 'Alcohol level', 'Result verified by MRO', 'Notes']].concat(S.tests.map(function (t) { return [name(t.driver_id), t.test_date, KIND_LABEL[t.test_kind], t.substance, RES_LABEL[t.result], t.alcohol_level, t.mro_verified_on, t.notes]; }));
    else if (kind === 'queries') rows = [['Driver', 'Date', 'Type', 'Consent date', 'Result', 'Notes']].concat(S.queries.map(function (q) { return [name(q.driver_id), q.queried_on, q.query_type, q.consent_on, q.result, q.notes]; }));
    else if (kind === 'mvrs') rows = [['Driver', 'Kind', 'MVR date', 'State', 'Reviewed on', 'Reviewed by', 'Result', 'Notes']].concat(S.mvrs.map(function (m) { return [name(m.driver_id), m.kind, m.mvr_date, m.state, m.reviewed_on, m.reviewed_by, m.result, m.violations || m.notes]; }));
    else { var ev = evalAll(); rows = [['Driver', 'CDL', 'File complete %', 'Items needing action', 'Items expiring soon']].concat(activeDrivers().filter(isSetUp).map(function (d) { var e = ev[d.id]; return [d.full_name, e.cdl ? 'CDL' : 'No CDL', e.pct, e.counts.bad, e.counts.warn]; })); }
    var text = rows.map(function (r) { return r.map(csvCell).join(','); }).join('\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = 'bashka-' + kind + '-' + todayIso() + '.csv'; document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------- driver file window ----------
  function open(id, sub) { S.openId = id; S.sub = sub || 'check'; overlays(); renderDriver(); $('dqf-driver-modal').classList.add('open'); }
  function closeDriver() { $('dqf-driver-modal').classList.remove('open'); S.openId = null; }
  function curDriver() { return S.drivers.filter(function (d) { return d.id === S.openId; })[0]; }
  function setSub(s) { S.sub = s; renderDriver(); }
  function renderDriver() {
    var d = curDriver(); if (!d) return; var q = S.dqf[d.id] || {}, x = forDriver(d.id), e = C.evalDriver(d, S.dqf[d.id], x), cdl = q.cdl_holder !== false;
    var tabs = [['check', 'Checklist'], ['details', 'Details'], ['docs', 'Documents'], ['mvr', 'Driving record']]; if (cdl) tabs.push(['da', 'Drug & Alcohol']);
    var h = '<div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start;flex-wrap:wrap"><div><div class="modal-title" style="margin:0">' + esc(d.full_name) + ' ' + (cdl ? '<span class="tag tag-blue">CDL</span>' : '<span class="tag tag-muted">No CDL</span>') + '</div><div class="dq-hint" style="margin:4px 0 0">' + (e.ended ? 'Former driver' : dot(e.worst) + e.pct + '% of the file is complete') + '</div></div><div style="display:flex;gap:8px">' + btn('Print audit sheet', 'DQF.print()', 'action-btn') + btn('Close', 'DQF.closeDriver()') + '</div></div>' + clearBanner(e, d);
    h += '<div class="dq-tabs" style="margin-top:14px">' + tabs.map(function (t) { return '<button class="dq-tab' + (S.sub === t[0] ? ' on' : '') + '" onclick="DQF.sub(\'' + t[0] + '\')">' + t[1] + '</button>'; }).join('') + '</div>';
    h += S.sub === 'check' ? subCheck(e) : S.sub === 'details' ? subDetails(d, q) : S.sub === 'docs' ? subDocs(d, q, x) : S.sub === 'mvr' ? subMvr(d, x) : subDA(d, x);
    $('dqf-driver-body').innerHTML = h;
  }
  function subCheck(e) {
    if (e.ended) return '<div class="empty">This driver has left. Keep the file for 3 years after the termination date.</div>';
    var dqf = e.items.filter(function (i) { return i.group === 'dqf'; }), da = e.items.filter(function (i) { return i.group === 'da'; });
    function row(i) { return '<div class="dq-row"><div style="min-width:0">' + dot(i.status) + '<b>' + esc(i.label) + '</b> <span class="dq-reg">' + esc(i.reg) + '</span><div class="dq-hint" style="margin:2px 0 0 18px">' + esc(i.detail) + '</div></div><div>' + tag(i.status) + '</div></div>'; }
    var h = '<div class="dq-hint">Green = done. Orange = renew soon. Red = missing or overdue. Fix red items first.</div><div class="dq-sec">Driver file</div>' + dqf.map(row).join('');
    if (da.length) h += '<div class="dq-sec">Drug & alcohol</div>' + da.map(row).join(''); else if (!e.cdl) h += '<div class="dq-hint" style="margin-top:14px">No drug and alcohol testing for this driver (no CDL).</div>';
    return h;
  }
  function subDetails(d, q) {
    function g(k, lab, type, hint, opts) { var v = (k in { license_number: 1, license_state: 1, license_expiration: 1, medical_card_expiration: 1, cdl_class: 1 }) ? d[k] : q[k]; return fieldHtml({ k: k, label: lab, type: type || 'text', val: v, hint: hint, opts: opts }); }
    var yn = [['true', 'Yes'], ['false', 'No']];
    var h = '<div class="dq-hint">Fill in what you know. Dates here drive the reminders.</div>';
    h += '<div class="dq-sec">Basics</div>' + fieldHtml({ k: 'cdl_holder', label: 'Hired to drive trucks that need a CDL?', type: 'select', val: q.cdl_holder === false ? 'false' : 'true', opts: yn, hint: 'It depends on the work, not the license. Choose No if this driver only drives box trucks that do not need a CDL, even if they hold a CDL. They skip drug testing and the Clearinghouse. If they ever drive a semi, change this to Yes.' }) + g('hire_date', 'Hire date', 'date') + g('first_duty_on', 'First day driving for you', 'date') + g('terminated_on', 'Last day (if they left)', 'date', 'Keep the file for 3 years after this date.');
    h += '<div class="dq-sec">License</div>' + g('license_number', 'License number') + g('license_state', 'State', 'text') + g('cdl_class', 'Class (A, B, C)') + g('license_expiration', 'License expires', 'date') + g('endorsements', 'Endorsements', 'text') + g('first_cdl_issued', 'CDL first issued', 'date', 'If after 2/7/2022 the driver needs entry-level training (ELDT).') + g('eldt_completed_on', 'Entry-level training finished', 'date');
    h += '<div class="dq-sec">Medical card</div>' + g('medical_card_expiration', 'Medical card expires', 'date') + g('med_cert_issued_on', 'Exam date (card issued)', 'date') + g('med_examiner_name', 'Doctor name') + g('med_examiner_registry_no', 'Doctor National Registry number') + g('med_registry_verified_on', 'Doctor checked on National Registry (date)', 'date', 'For drivers without a CDL.') + fieldHtml({ k: 'has_variance', label: 'Has a medical waiver or exemption?', type: 'select', val: q.has_variance ? 'true' : 'false', opts: [['false', 'No'], ['true', 'Yes']] }) + g('variance_expires', 'Waiver expires', 'date');
    h += '<div class="dq-sec">Road test and policy</div>' + fieldHtml({ k: 'road_test_kind', label: 'Road test', type: 'select', val: q.road_test_kind || '', opts: [['', 'Not chosen yet'], ['road_test', 'Took a road test'], ['cdl_in_lieu', 'CDL accepted instead'], ['not_required', 'Not required']] }) + g('road_test_on', 'Road test date', 'date');
    if (q.cdl_holder !== false) h += g('policy_receipt_on', 'Signed drug & alcohol policy on', 'date') + g('pool_from', 'In random pool from (blank = hire date)', 'date') + g('pool_to', 'In random pool until (blank = still in)', 'date');
    h += g('notes', 'Notes', 'textarea');
    return h + '<div style="margin-top:12px">' + btn('Save details', 'DQF.saveDetails()', 'action-btn') + '</div>';
  }
  function subDocs(d, q, x) {
    var h = '<div class="dq-hint">Photos and PDFs. Only admins can open them. A document cannot be deleted before its keep-until date.</div><div style="margin-bottom:10px">' + btn('+ Upload a document', 'DQF.addDoc()', 'action-btn') + '</div>';
    if (!x.files.length) return h + '<div class="empty">No documents yet</div>';
    return h + x.files.map(function (f) { var k = C.keepUntil(f, q.terminated_on); return '<div class="dq-row"><div style="min-width:0"><b>' + esc(DOC_LABELS[f.doc_type] || f.doc_type) + '</b><div class="dq-hint" style="margin:2px 0 0">' + esc(f.file_name || '') + (f.doc_date ? ' · dated ' + C.us(C.parse(f.doc_date)) : '') + (f.expires_at ? ' · expires ' + C.us(C.parse(f.expires_at)) : '') + ' · keep ' + (k.date ? 'until ' + C.us(k.date) : esc(k.why)) + '</div></div><div style="white-space:nowrap">' + btn('View', 'DQF.view(\'' + esc(f.file_path) + '\')') + ' ' + btn('Delete', 'DQF.delDoc(\'' + f.id + '\')', 'action-btn-danger') + '</div></div>'; }).join('');
  }
  function subMvr(d, x) {
    var h = '<div class="dq-hint">Pull the driving record (MVR) when you hire, then once every 12 months. Write down who reviewed it and the date.</div><div style="margin-bottom:10px">' + btn('+ Add a driving record', 'DQF.addMvr()', 'action-btn') + '</div>';
    if (!x.mvrs.length) return h + '<div class="empty">No driving records yet</div>';
    var lab = { initial: 'When hired', annual: 'Yearly check', medical_status: 'Medical card check' };
    return h + x.mvrs.map(function (m) { var f = S.files.filter(function (z) { return z.record_id === m.id; })[0]; return '<div class="dq-row"><div><b>' + esc(lab[m.kind]) + '</b> · pulled ' + C.us(C.parse(m.mvr_date)) + (m.state ? ' (' + esc(m.state) + ')' : '') + '<div class="dq-hint" style="margin:2px 0 0">' + (m.reviewed_by ? 'Reviewed by ' + esc(m.reviewed_by) + ' on ' + C.us(C.parse(m.reviewed_on)) : 'Not reviewed yet') + (m.result ? ' · ' + esc({ qualified: 'Qualified', disqualified: 'Disqualified', needs_followup: 'Needs follow-up' }[m.result]) : '') + (m.violations ? ' · ' + esc(m.violations) : '') + '</div></div><div style="white-space:nowrap">' + (f ? btn('View', 'DQF.view(\'' + esc(f.file_path) + '\')') + ' ' : '') + btn('Remove', 'DQF.voidRec(\'driver_mvr_reviews\',\'' + m.id + '\')', 'action-btn-danger') + '</div></div>'; }).join('');
  }
  function subDA(d, x) {
    var h = '<div class="dq-hint">Clearinghouse checks and drug / alcohol tests for this driver.</div>';
    h += '<div class="dq-sec">Clearinghouse checks ' + btn('+ Add', 'DQF.addQuery()', 'action-btn') + '</div>';
    var ql = { pre_employment_full: 'Before hiring (full)', annual_limited: 'Yearly (limited)', annual_full: 'Yearly (full)', follow_on_full: 'Follow-up (full)' };
    h += x.queries.length ? x.queries.map(function (c) { var f = S.files.filter(function (z) { return z.record_id === c.id; })[0]; return '<div class="dq-row"><div><b>' + esc(ql[c.query_type]) + '</b> · ' + C.us(C.parse(c.queried_on)) + ' · ' + (c.result === 'record_found' ? '<span class="tag tag-red">Record found</span>' : '<span class="tag tag-green">Nothing found</span>') + '</div><div style="white-space:nowrap">' + (f ? btn('View', 'DQF.view(\'' + esc(f.file_path) + '\')') + ' ' : '') + btn('Remove', 'DQF.voidRec(\'driver_ch_queries\',\'' + c.id + '\')', 'action-btn-danger') + '</div></div>'; }).join('') : '<div class="empty">No checks yet</div>';
    h += '<div class="dq-sec">Tests ' + btn('+ Add a test', 'DQF.addTest(\'' + d.id + '\')', 'action-btn') + '</div>';
    h += x.tests.length ? x.tests.map(function (t) { var f = S.files.filter(function (z) { return z.record_id === t.id; })[0]; return '<div class="dq-row"><div><b>' + esc(KIND_LABEL[t.test_kind]) + '</b> · ' + (t.substance === 'drug' ? 'Drug' : 'Alcohol') + ' · ' + C.us(C.parse(t.test_date)) + ' · ' + resTag(t) + '</div><div style="white-space:nowrap">' + (f ? btn('View', 'DQF.view(\'' + esc(f.file_path) + '\')') + ' ' : '') + btn('Remove', 'DQF.voidRec(\'driver_dot_tests\',\'' + t.id + '\')', 'action-btn-danger') + '</div></div>'; }).join('') : '<div class="empty">No tests yet</div>';
    if (x.viol.length) h += '<div class="dq-sec">Violations</div>' + x.viol.map(function (v) { return '<div class="dq-row"><div><b>' + esc(kindLabel(v.kind)) + '</b> · ' + C.us(C.parse(v.occurred_on)) + ' · ' + (v.closed_on ? '<span class="tag tag-green">Closed</span>' : '<span class="tag tag-red">Open</span>') + '</div><div>' + btn('Update steps', 'DQF.editViol(\'' + v.id + '\')', 'action-btn') + '</div></div>'; }).join('');
    return h;
  }

  // ---------- actions ----------
  async function quickSetup(id, cdl) {
    var r = await sb.from('driver_dqf').insert({ driver_id: id, cdl_holder: !!cdl }); if (r.error) { say('Error: ' + r.error.message, 'error'); return; }
    log('Set up driver compliance file', id, { cdl: !!cdl }); await refresh();
  }
  async function saveDetails() {
    var d = curDriver(); if (!d) return; var g = function (k) { var el = $('dqf-f-' + k); if (!el) return undefined; var v = el.value.trim(); return v === '' ? null : v; };
    var dq = {}, drv = {};
    ['hire_date', 'first_duty_on', 'terminated_on', 'endorsements', 'first_cdl_issued', 'eldt_completed_on', 'med_cert_issued_on', 'med_examiner_name', 'med_examiner_registry_no', 'med_registry_verified_on', 'variance_expires', 'road_test_kind', 'road_test_on', 'policy_receipt_on', 'pool_from', 'pool_to', 'notes'].forEach(function (k) { var v = g(k); if (v !== undefined) dq[k] = v; });
    dq.cdl_holder = g('cdl_holder') !== 'false'; dq.has_variance = g('has_variance') === 'true';
    ['license_number', 'license_state', 'cdl_class', 'license_expiration', 'medical_card_expiration'].forEach(function (k) { var v = g(k); if (v !== undefined) drv[k] = v; });
    dq.driver_id = d.id; dq.updated_at = new Date().toISOString();
    var a = await sb.from('driver_dqf').upsert(dq, { onConflict: 'driver_id' }); if (a.error) { say('Error: ' + a.error.message, 'error'); return; }
    var b = await sb.from('drivers').update(drv).eq('id', d.id); if (b.error) { say('Saved details, but license/medical dates failed: ' + b.error.message, 'error'); }
    log('Updated driver compliance details', d.id, { full_name: d.full_name }); say('Saved ✓'); await refresh(); try { refreshComplianceBadge(); } catch (e) { }
  }
  function addDoc() {
    var d = curDriver(); if (!d) return;
    openForm('Upload a document', 'Take a photo or choose a PDF.', [
      { k: 'doc_type', label: 'What is it?', type: 'select', opts: UPLOAD_TYPES.map(function (t) { return [t, DOC_LABELS[t]]; }), val: 'application' },
      { k: 'file', label: 'Photo or PDF', type: 'file', req: true },
      { k: 'doc_date', label: 'Date on the document', type: 'date', val: todayIso() },
      { k: 'expires_at', label: 'Expires (if it has an expiration date)', type: 'date', hint: 'For a license or medical card this also updates the driver\'s date.' }
    ], async function (v, file) {
      await uploadFile(file, d.id, v.doc_type, { doc_date: v.doc_date, expires_at: v.expires_at });
      if (v.expires_at && (v.doc_type === 'medical_card' || v.doc_type === 'license')) { var col = v.doc_type === 'medical_card' ? 'medical_card_expiration' : 'license_expiration'; var u = {}; u[col] = v.expires_at; await sb.from('drivers').update(u).eq('id', d.id); try { refreshComplianceBadge(); } catch (e) { } }
      log('Added driver document', d.id, { type: v.doc_type }); say('Saved ✓'); await refresh();
    });
  }
  async function delDoc(id) {
    if (window.needDelete && !needDelete()) return; var f = S.files.filter(function (x) { return x.id === id; })[0]; if (!f || !confirm('Delete this document? (Only allowed after its keep-until date.)')) return;
    var r = await sb.from('driver_files').delete().eq('id', id); if (r.error) { alert(r.error.message); return; }
    try { await sb.storage.from('driver-documents').remove([f.file_path]); } catch (e) { }
    log('Deleted driver document', f.driver_id, {}); say('Deleted'); await refresh();
  }
  async function view(path) { var w = window.open('', '_blank'); var r = await sb.storage.from('driver-documents').createSignedUrl(path, 300); if (r.error || !r.data || !r.data.signedUrl) { if (w) w.close(); say('Could not open the file', 'error'); return; } if (w) w.location.href = r.data.signedUrl; else location.href = r.data.signedUrl; }

  // ---------- test results that arrive by email ----------
  function inboxWaiting() { return (S.inbox || []).filter(function (x) { return x.status === 'new' || x.status === 'needs_look'; }); }
  function driverName(id) { var d = S.drivers.filter(function (x) { return x.id === id; })[0]; return d ? d.full_name : ''; }
  function viewInbox() {
    if (S.inboxErr === 'setup') return '<div class="panel"><div class="panel-body"><div class="modal-title" style="margin-bottom:8px">One-time setup needed</div><div style="font-size:14px;line-height:1.6;color:var(--text2)">Ask Claude to run <b>tools/da-inbox.sql</b> in Supabase (it only adds a new table). Then drug test reports that arrive by email will show up here.</div></div></div>';
    if (S.inboxErr) return '<div class="panel"><div class="panel-body"><div class="empty">Error: ' + esc(S.inboxErr) + '</div></div></div>';
    var wait = inboxWaiting(), done = (S.inbox || []).filter(function (x) { return x.status === 'confirmed' || x.status === 'dismissed'; }).slice(0, 15);
    var rl = { negative: ['Negative', 'tag-green'], negative_dilute: ['Negative (dilute)', 'tag-green'], positive: ['POSITIVE', 'tag-red'], refusal: ['REFUSAL', 'tag-red'], cancelled: ['Cancelled', 'tag-orange'] };
    var h = '<div class="dq-hint">Drug test reports that arrive by email show up here already filled in. Nothing is added to a driver until you confirm it.</div>';
    h += '<div class="panel" style="margin-bottom:16px"><div class="panel-header"><div class="panel-title">Waiting for you</div></div><div class="panel-body">';
    h += wait.length ? wait.map(function (x) {
      var p = x.parsed || {}, r = rl[p.result] || ['Unclear', 'tag-orange'], name = x.driver_id ? dupLabel(S.drivers.filter(function (z) { return z.id === x.driver_id; })[0] || { full_name: '' }) : '';
      var ok = x.status === 'new' && x.driver_id;
      var why = (p.problems || []).length ? '<div class="dq-hint" style="margin:4px 0 0;color:#e8a020">' + esc(p.problems.join('. ')) + '</div>' : '';
      return '<div class="dq-row"><div style="min-width:0"><span class="tag ' + r[1] + '">' + r[0] + '</span> <b>' + esc(name || p.name || 'Unknown driver') + '</b>' + (name ? '' : ' <span class="dq-hint">(not matched to a driver)</span>') + '<div class="dq-hint" style="margin:3px 0 0">' + esc(KIND_LABEL[p.kind] || p.reason || 'Reason not read') + ' · tested ' + (p.collection ? C.us(C.parse(p.collection)) : '—') + (p.verified ? ' · verified ' + C.us(C.parse(p.verified)) : '') + '</div>' + why + '</div><div style="white-space:nowrap">' + (x.file_path ? btn('View PDF', 'DQF.viewInbox(\'' + x.id + '\')') + ' ' : '') + (ok ? btn('Confirm', 'DQF.inboxConfirm(\'' + x.id + '\')', 'action-btn') + ' ' : '') + btn(ok ? 'Edit' : 'Fix and confirm', 'DQF.inboxFix(\'' + x.id + '\')', ok ? '' : 'action-btn') + ' ' + btn('Not a test', 'DQF.inboxDismiss(\'' + x.id + '\')') + '</div></div>';
    }).join('') : '<div class="empty">Nothing waiting</div>';
    h += '</div></div>';
    if (done.length) h += '<div class="panel"><div class="panel-header"><div class="panel-title">Handled</div></div><div class="panel-body">' + done.map(function (x) { var p = x.parsed || {}; return '<div class="dq-row"><div><b>' + esc(driverName(x.driver_id) || p.name || '') + '</b> · ' + esc((rl[p.result] || ['—'])[0]) + ' · ' + (x.status === 'confirmed' ? 'added' : 'dismissed' + (x.note ? ' (' + esc(x.note) + ')' : '')) + (x.handled_at ? ' · ' + C.us(C.parse(String(x.handled_at).slice(0, 10))) : '') + '</div></div>'; }).join('') + '</div></div>';
    return h;
  }
  async function viewInbox_(id) { var x = S.inbox.filter(function (z) { return z.id === id; })[0]; if (x && x.file_path) return view(x.file_path); }
  async function inboxSave(x, did, v) {
    var level = null, retain = C.daRetainYears(v.result, level);
    var row = { driver_id: did, test_kind: v.test_kind, substance: 'drug', test_date: v.test_date, result: v.result, mro_verified_on: v.mro_verified_on || null, notes: v.notes || 'Added from emailed MRO report' };
    var r = await sb.from('driver_dot_tests').insert(row).select('id').single(); if (r.error) throw r.error;
    if (x.file_path) {
      var dest = 'driver-files/' + did + '/' + Date.now() + '-' + (x.file_name || 'report.pdf').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);
      var cp = await sb.storage.from('driver-documents').copy(x.file_path, dest);
      if (cp.error) say('The test was saved, but the PDF could not be copied to the driver file: ' + cp.error.message, 'error');
      else await sb.from('driver_files').insert({ driver_id: did, doc_type: 'da_result', file_path: dest, file_name: x.file_name || 'report.pdf', uploaded_by: (currentUser && currentUser.id) || null, doc_date: v.test_date, retain_years: retain, record_kind: 'test', record_id: r.data.id });
    }
    var isViol = v.result === 'positive' || v.result === 'refusal';
    if (isViol) await sb.from('driver_dot_violations').insert({ driver_id: did, test_id: r.data.id, kind: v.result === 'refusal' ? 'refusal' : 'positive_drug', occurred_on: v.test_date });
    await sb.from('da_inbox').update({ status: 'confirmed', driver_id: did, handled_by: me() || 'Admin', handled_at: new Date().toISOString() }).eq('id', x.id);
    log('Added test from email', did, { kind: v.test_kind, result: v.result });
    say(isViol ? 'Saved. This driver must stop driving now. Open the violation steps.' : 'Added to the driver file ✓', isViol ? 'error' : 'success');
    await refresh();
  }
  // Name with the end of the license number, so two drivers with the same name can be told apart
  function dupLabel(d) {
    var nm = (d.full_name || '').trim().toLowerCase();
    var same = S.drivers.filter(function (x) { return (x.full_name || '').trim().toLowerCase() === nm; }).length > 1;
    if (!same) return d.full_name;
    var ln = String(d.license_number || '').replace(/\s+/g, '');
    return d.full_name + (ln ? ' (license ending ' + ln.slice(-4) + ')' : ' (no license number)') + (d.status && d.status !== 'active' ? ' · ' + d.status : '');
  }
  async function inboxConfirm(id) {
    var x = S.inbox.filter(function (z) { return z.id === id; })[0]; if (!x || !x.driver_id) return; var p = x.parsed || {};
    var existing = S.tests.filter(function (t) { return t.driver_id === x.driver_id && t.test_kind === p.kind && t.test_date === (p.collection || p.verified) && t.substance === 'drug'; });
    if (existing.length && !confirm('This driver already has a ' + (KIND_LABEL[p.kind] || '') + ' drug test on that date. Add it again?')) return;
    try { await inboxSave(x, x.driver_id, { test_kind: p.kind, test_date: p.collection || p.verified, result: p.result, mro_verified_on: p.verified }); } catch (e) { say('Error: ' + (e.message || e), 'error'); }
  }
  function inboxFix(id) {
    var x = S.inbox.filter(function (z) { return z.id === id; })[0]; if (!x) return; var p = x.parsed || {};
    var cdl = activeDrivers().filter(function (d) { return (S.dqf[d.id] || {}).cdl_holder !== false; });
    var fields = [
      { k: 'driver_id', label: 'Driver' + (p.name ? ' (report says: ' + p.name + ')' : ''), type: 'select', val: x.driver_id || '', opts: [['', 'Choose a driver']].concat(cdl.map(function (d) { return [d.id, dupLabel(d)]; })), req: true },
      { k: 'test_kind', label: 'Why was the test done?', type: 'select', val: p.kind || 'random', opts: TEST_KINDS },
      { k: 'test_date', label: 'Test date', type: 'date', val: p.collection || p.verified || todayIso(), req: true },
      { k: 'result', label: 'Result', type: 'select', val: p.result || 'pending', opts: RESULTS },
      { k: 'mro_verified_on', label: 'Date the review doctor (MRO) verified it', type: 'date', val: p.verified || '' },
      { k: 'notes', label: 'Notes (optional)', type: 'textarea' }
    ];
    openForm('Check and add this test result', 'Compare with the PDF, fix anything wrong, then save.', fields, async function (v) { await inboxSave(x, v.driver_id, v); });
  }
  async function inboxDismiss(id) {
    var why = prompt('Why is this not a test for the file? (for example: not a drug test, duplicate)'); if (!why) return;
    var r = await sb.from('da_inbox').update({ status: 'dismissed', note: why, handled_by: me() || 'Admin', handled_at: new Date().toISOString() }).eq('id', id);
    if (r.error) { say('Error: ' + r.error.message, 'error'); return; } say('Dismissed'); await refresh();
  }

  // ---------- license and medical card photos that drivers sent in (Driver Submissions) ----------
  var SUB_DOCS = [['dl_photo_path', 'license', 'License photo', 'license_expiration'], ['medical_card_photo_path', 'medical_card', 'Medical card photo', 'medical_card_expiration']];
  function subImported(sub, type) { var tag = 'From driver submission ' + sub.id + ' (' + type + ')'; return S.files.some(function (f) { return f.notes === tag; }); }
  function subTarget(sub) {
    if (sub.matched_driver_id && S.drivers.some(function (d) { return d.id === sub.matched_driver_id; })) return { id: sub.matched_driver_id, sure: true };
    var nm = (sub.full_name || '').trim().toLowerCase(), c = S.drivers.filter(function (d) { return (d.full_name || '').trim().toLowerCase() === nm; });
    if (c.length > 1) { var act = c.filter(function (d) { return !d.status || d.status === 'active'; }); if (act.length === 1) c = act; }
    return c.length === 1 ? { id: c[0].id, sure: false } : { id: null, sure: false, cands: c };
  }
  function subReady() {
    return (S.subs || []).filter(function (x) { return x.status !== 'dismissed'; }).map(function (x) {
      var todo = SUB_DOCS.filter(function (d) { return x[d[0]] && !subImported(x, d[1]); });
      return todo.length ? { sub: x, todo: todo, target: subTarget(x) } : null;
    }).filter(Boolean);
  }
  function subDocsPanel() {
    var list = subReady(); if (!list.length) return '';
    var h = '<div class="panel" style="margin-bottom:16px"><div class="panel-header"><div class="panel-title">License and medical card photos from Driver Submissions (' + list.length + ')</div></div><div class="panel-body"><div class="dq-hint">These photos were sent in by drivers. Add them to the driver file so the checklist counts them. Nothing is added until you click.</div>';
    h += list.map(function (r) {
      var x = r.sub, t = r.target, pick = '';
      if (!t.id) { var opts = (t.cands && t.cands.length ? t.cands : S.drivers.filter(function (d) { return !d.status || d.status === 'active'; })); pick = '<select id="dqf-subpick-' + x.id + '" class="form-input" style="max-width:240px;display:inline-block"><option value="">Choose the driver</option>' + opts.map(function (d) { return '<option value="' + d.id + '">' + esc(dupLabel(d)) + '</option>'; }).join('') + '</select> '; }
      var who = t.id ? dupLabel(S.drivers.filter(function (d) { return d.id === t.id; })[0]) : 'No single driver matches';
      return '<div class="dq-row"><div style="min-width:0"><b>' + esc(x.full_name) + '</b> <span class="dq-hint">→ ' + esc(who) + (t.id && !t.sure ? ' (matched by name)' : '') + '</span><div class="dq-hint" style="margin:3px 0 0">' + r.todo.map(function (d) { return esc(d[2]); }).join(' · ') + ' · sent ' + C.us(C.parse(String(x.created_at).slice(0, 10))) + '</div></div><div style="white-space:nowrap">' + r.todo.map(function (d) { return btn('View ' + (d[1] === 'license' ? 'license' : 'card'), 'DQF.viewSub(\'' + esc(x[d[0]]) + '\')'); }).join(' ') + ' ' + pick + btn('Add to driver file', 'DQF.importSub(\'' + x.id + '\')', 'action-btn') + '</div></div>';
    }).join('');
    return h + '</div></div>';
  }
  async function importSub(id) {
    var x = (S.subs || []).filter(function (z) { return z.id === id; })[0]; if (!x) return;
    var t = subTarget(x), did = t.id; if (!did) { var el = $('dqf-subpick-' + id); did = el && el.value; }
    if (!did) { say('Choose which driver this is first', 'error'); return; }
    var added = 0, failed = [];
    for (var i = 0; i < SUB_DOCS.length; i++) {
      var d = SUB_DOCS[i], path = x[d[0]]; if (!path || subImported(x, d[1])) continue;
      var ext = (/\.[A-Za-z0-9]{2,4}$/.exec(path) || ['.jpg'])[0], dest = 'driver-files/' + did + '/' + Date.now() + '-' + d[1] + ext;
      var cp = await sb.storage.from('driver-documents').copy(path, dest);
      if (cp.error) { failed.push(d[2] + ': ' + cp.error.message); continue; }
      var row = { driver_id: did, doc_type: d[1], file_path: dest, file_name: d[2] + ext, uploaded_by: (currentUser && currentUser.id) || null, doc_date: String(x.created_at).slice(0, 10), notes: 'From driver submission ' + x.id + ' (' + d[1] + ')' };
      if (x[d[3]]) row.expires_at = x[d[3]];
      var ins = await sb.from('driver_files').insert(row);
      if (ins.error) { failed.push(d[2] + ': ' + ins.error.message); try { await sb.storage.from('driver-documents').remove([dest]); } catch (e) { } continue; }
      added++;
    }
    log('Added submission photos to driver file', did, { submission: id, added: added });
    if (failed.length) say('Added ' + added + '. Problem: ' + failed.join('; '), 'error'); else say('Added ' + added + ' document' + (added === 1 ? '' : 's') + ' to the driver file ✓');
    await refresh();
  }
  function viewSub(path) { return view(path); }
  async function voidRec(table, id) {
    var why = prompt('Why are you removing this entry? (The original is kept for the record.)'); if (!why) return;
    var r = await sb.from(table).update({ voided_at: new Date().toISOString(), void_reason: why, voided_by: (currentUser && currentUser.id) || null }).eq('id', id); if (r.error) { say('Error: ' + r.error.message, 'error'); return; }
    log('Removed compliance entry', null, { table: table, reason: why }); say('Removed'); await refresh();
  }
  function addMvr() {
    var d = curDriver(); if (!d) return;
    openForm('Add a driving record (MVR)', 'Get it from the state licensing office or your MVR service.', [
      { k: 'kind', label: 'What kind?', type: 'select', val: 'annual', opts: [['annual', 'Yearly check'], ['initial', 'When hired'], ['medical_status', 'Medical card check (CDL drivers, after a new medical exam)']] },
      { k: 'mvr_date', label: 'Date the MVR was pulled', type: 'date', val: todayIso(), req: true },
      { k: 'state', label: 'State', val: d.license_state || '' },
      { k: 'reviewed_by', label: 'Reviewed by', val: me(), hint: 'The law requires the name of who reviewed it and the date.' },
      { k: 'reviewed_on', label: 'Review date', type: 'date', val: todayIso() },
      { k: 'result', label: 'Is the driver still qualified?', type: 'select', val: 'qualified', opts: [['qualified', 'Yes, qualified'], ['needs_followup', 'Needs follow-up'], ['disqualified', 'No, disqualified']] },
      { k: 'violations', label: 'Violations or notes (optional)', type: 'textarea' },
      { k: 'file', label: 'Copy of the MVR (photo or PDF)', type: 'file' }
    ], async function (v, file) {
      var r = await sb.from('driver_mvr_reviews').insert({ driver_id: d.id, kind: v.kind, mvr_date: v.mvr_date, state: v.state, reviewed_by: v.reviewed_by, reviewed_on: v.reviewed_on, result: v.result, violations: v.violations }).select('id').single(); if (r.error) throw r.error;
      if (file) await uploadFile(file, d.id, 'mvr', { doc_date: v.mvr_date, record_kind: 'mvr', record_id: r.data.id });
      log('Added MVR', d.id, { kind: v.kind }); say('Saved ✓'); await refresh();
    });
  }
  function addQuery() {
    var d = curDriver(); if (!d) return;
    openForm('Add a Clearinghouse check', 'Log in at clearinghouse.fmcsa.dot.gov, run the check, then write it down here.', [
      { k: 'query_type', label: 'Which check?', type: 'select', val: 'annual_limited', opts: [['pre_employment_full', 'Before hiring (full check)'], ['annual_limited', 'Yearly (limited check)'], ['annual_full', 'Yearly (full check)'], ['follow_on_full', 'Full check after a limited check found something']] },
      { k: 'queried_on', label: 'Date of the check', type: 'date', val: todayIso(), req: true },
      { k: 'consent_on', label: 'Date the driver gave consent', type: 'date' },
      { k: 'result', label: 'What did it show?', type: 'select', val: 'no_record', opts: [['no_record', 'Nothing found'], ['record_found', 'A record was found']], hint: 'If a limited check finds a record, run a full check within 24 hours.' },
      { k: 'notes', label: 'Notes (optional)', type: 'textarea' },
      { k: 'file', label: 'Screenshot or PDF of the result (optional)', type: 'file' }
    ], async function (v, file) {
      var r = await sb.from('driver_ch_queries').insert({ driver_id: d.id, query_type: v.query_type, queried_on: v.queried_on, consent_on: v.consent_on, result: v.result, notes: v.notes }).select('id').single(); if (r.error) throw r.error;
      if (file) await uploadFile(file, d.id, 'clearinghouse_result', { doc_date: v.queried_on, retain_years: 3, record_kind: 'ch', record_id: r.data.id });
      log('Added Clearinghouse check', d.id, { type: v.query_type }); say(v.result === 'record_found' ? 'Saved. A record was found: run a full check right away.' : 'Saved ✓', v.result === 'record_found' ? 'error' : 'success'); await refresh();
    });
  }
  function addTest(driverId) {
    var cdlDrivers = activeDrivers().filter(function (x) { return (S.dqf[x.id] || {}).cdl_holder !== false; });
    var fixed = driverId || (S.openId && curDriver() && $('dqf-driver-modal').classList.contains('open') ? S.openId : null);
    var fields = [];
    if (!fixed) fields.push({ k: 'driver_id', label: 'Driver', type: 'select', opts: cdlDrivers.map(function (x) { return [x.id, x.full_name]; }), req: true });
    fields = fields.concat([
      { k: 'test_kind', label: 'Why was the test done?', type: 'select', val: 'random', opts: TEST_KINDS },
      { k: 'substance', label: 'Drug or alcohol?', type: 'select', val: 'drug', opts: [['drug', 'Drug'], ['alcohol', 'Alcohol']] },
      { k: 'test_date', label: 'Test date', type: 'date', val: todayIso(), req: true },
      { k: 'selected_on', label: 'Random: date the driver was told', type: 'date' },
      { k: 'result', label: 'Result', type: 'select', val: 'negative', opts: RESULTS },
      { k: 'alcohol_level', label: 'Alcohol level (alcohol tests only)', type: 'number', step: '0.001', hint: '0.02 or more must be kept 5 years. 0.04 or more: driver cannot drive.' },
      { k: 'triggered_at', label: 'After an accident: when did it happen?', type: 'datetime-local', hint: 'Alcohol test within 8 hours (try for 2). Drug test within 32 hours.' },
      { k: 'tested_at', label: 'When was the sample taken?', type: 'datetime-local' },
      { k: 'mro_verified_on', label: 'Date the review doctor (MRO) verified it', type: 'date' },
      { k: 'site', label: 'Collection site', type: 'text' },
      { k: 'notes', label: 'Notes (optional)', type: 'textarea' },
      { k: 'file', label: 'Copy of the result (photo or PDF)', type: 'file' }
    ]);
    openForm('Add a drug or alcohol test', 'Only CDL drivers are tested.', fields, async function (v, file) {
      var did = fixed || v.driver_id; var level = v.alcohol_level == null ? null : parseFloat(v.alcohol_level);
      var row = { driver_id: did, test_kind: v.test_kind, substance: v.substance, test_date: v.test_date, selected_on: v.selected_on, triggered_at: v.triggered_at ? new Date(v.triggered_at).toISOString() : null, tested_at: v.tested_at ? new Date(v.tested_at).toISOString() : null, result: v.result, alcohol_level: v.substance === 'alcohol' ? level : null, mro_verified_on: v.mro_verified_on, site: v.site, notes: v.notes };
      var r = await sb.from('driver_dot_tests').insert(row).select('id').single(); if (r.error) throw r.error;
      if (file) await uploadFile(file, did, 'da_result', { doc_date: v.test_date, retain_years: C.daRetainYears(v.result, level), record_kind: 'test', record_id: r.data.id });
      var warn = '';
      if (v.test_kind === 'post_accident' && row.triggered_at && row.tested_at) { var hrs = (new Date(row.tested_at) - new Date(row.triggered_at)) / 3600000; if (v.substance === 'alcohol' && hrs > 8) warn = ' Alcohol test was after 8 hours: write down why it was late.'; if (v.substance === 'drug' && hrs > 32) warn = ' Drug test was after 32 hours: write down why it was late.'; }
      var isViol = v.result === 'positive' || v.result === 'refusal' || (v.substance === 'alcohol' && level != null && level >= 0.04);
      if (isViol) { var kind = v.result === 'refusal' ? 'refusal' : v.substance === 'alcohol' ? 'alcohol_04' : 'positive_drug'; await sb.from('driver_dot_violations').insert({ driver_id: did, test_id: r.data.id, kind: kind, occurred_on: v.test_date }); warn = ' This driver must stop driving now. Open the violation steps.' + warn; }
      log('Added drug/alcohol test', did, { kind: v.test_kind, substance: v.substance }); say('Saved ✓' + warn, isViol || warn ? 'error' : 'success'); await refresh();
    });
  }
  function editViol(id) {
    var v = S.viol.filter(function (x) { return x.id === id; })[0]; if (!v) return;
    var needsReport = v.kind !== 'positive_drug';
    openForm('Steps after a violation: ' + kindLabel(v.kind), 'The driver may not drive until the return-to-duty process is finished. Fill in each step as it happens.', [
      { k: 'removed_from_duty_on', label: 'Date taken off driving', type: 'date', val: v.removed_from_duty_on || '' },
      { k: 'sap_referral_on', label: 'Date you gave the driver the counselor (SAP) list', type: 'date', val: v.sap_referral_on || '' },
      { k: 'sap_name', label: 'Counselor (SAP) name', val: v.sap_name || '' }
    ].concat(needsReport ? [{ k: 'reported_to_clearinghouse_on', label: 'Date you reported it to the Clearinghouse', type: 'date', val: v.reported_to_clearinghouse_on || '', hint: 'Due by ' + C.us(C.addBusinessDays(C.parse(v.occurred_on), 3)) + ' (3 business days).' }] : []).concat([
      { k: 'rtd_test_on', label: 'Return-to-duty test date', type: 'date', val: v.rtd_test_on || '' },
      { k: 'rtd_result', label: 'Return-to-duty result', type: 'select', val: v.rtd_result || '', opts: [['', 'Not done yet'], ['negative', 'Negative'], ['positive', 'Positive'], ['refusal', 'Refused']] },
      { k: 'followup_tests_required', label: 'Follow-up tests the counselor requires', type: 'number', val: v.followup_tests_required == null ? '' : v.followup_tests_required, hint: 'At least 6 in the first 12 months. Record each one as a "Follow-up" test.' },
      { k: 'closed_on', label: 'Date everything is finished (closes it)', type: 'date', val: v.closed_on || '' },
      { k: 'notes', label: 'Notes', type: 'textarea', val: v.notes || '' }
    ]), async function (x) {
      var up = { removed_from_duty_on: x.removed_from_duty_on, sap_referral_on: x.sap_referral_on, sap_name: x.sap_name, rtd_test_on: x.rtd_test_on, rtd_result: x.rtd_result, followup_tests_required: x.followup_tests_required == null ? null : parseInt(x.followup_tests_required, 10), closed_on: x.closed_on, notes: x.notes };
      if (needsReport) up.reported_to_clearinghouse_on = x.reported_to_clearinghouse_on;
      var r = await sb.from('driver_dot_violations').update(up).eq('id', id); if (r.error) throw r.error;
      log('Updated violation steps', v.driver_id, {}); say('Saved ✓'); await refresh();
    });
  }
  function addProg() {
    openForm('Add a company record', 'Examples: your written policy, a manager\'s training certificate, your Clearinghouse registration.', [
      { k: 'kind', label: 'What is it?', type: 'select', val: 'policy', opts: [['policy', 'Written drug & alcohol policy'], ['educational_materials', 'Educational materials for drivers'], ['supervisor_training', 'Manager training (1 hr drugs + 1 hr alcohol)'], ['clearinghouse_registration', 'Company registered in the Clearinghouse'], ['query_plan', 'Clearinghouse query plan (paid checks)'], ['consortium', 'Testing company (consortium)'], ['mro', 'Review doctor (MRO)'], ['sap', 'Counselor (SAP)'], ['mis_report', 'Yearly testing report'], ['other', 'Other']] },
      { k: 'title', label: 'Name or title', hint: 'For training: leave this and put the manager\'s name below.' },
      { k: 'person_name', label: 'Person (for training records)' },
      { k: 'item_date', label: 'Date', type: 'date', val: todayIso() },
      { k: 'review_due', label: 'Renews / expires (if any)', type: 'date' },
      { k: 'details', label: 'Notes', type: 'textarea' },
      { k: 'file', label: 'Copy (photo or PDF, optional)', type: 'file' }
    ], async function (v, file) {
      var r = await sb.from('da_program_items').insert({ kind: v.kind, title: v.title, person_name: v.person_name, item_date: v.item_date, review_due: v.review_due, details: v.details }).select('id').single(); if (r.error) throw r.error;
      if (file) await uploadFile(file, null, v.kind === 'policy' ? 'program_policy' : v.kind === 'supervisor_training' ? 'program_training' : 'program_other', { doc_date: v.item_date, record_kind: 'program', record_id: r.data.id });
      log('Added drug/alcohol program record', null, { kind: v.kind }); say('Saved ✓'); await refresh();
    });
  }
  function voidProg(id) { voidRec('da_program_items', id); }

  // ---------- printable audit sheet for one driver ----------
  function printSheet() {
    var d = curDriver(); if (!d) return; var q = S.dqf[d.id] || {}, x = forDriver(d.id), e = C.evalDriver(d, S.dqf[d.id], x);
    var li = function (a) { return a.length ? a.join('') : '<tr><td colspan="3"><i>None</i></td></tr>'; };
    var html = '<!doctype html><meta charset="utf-8"><title>Driver file - ' + esc(d.full_name) + '</title><style>body{font:13px Arial,sans-serif;margin:24px;color:#111}h1{font-size:20px;margin:0}h2{font-size:15px;margin:20px 0 6px;border-bottom:1px solid #999}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:5px 7px;text-align:left;vertical-align:top}.ok{color:#176b36}.warn{color:#a15c00}.bad{color:#b00020;font-weight:bold}small{color:#555}</style>';
    html += '<h1>Bashka Express LLC: Driver qualification file</h1><div>USDOT 1930147 · MC 1041182 · printed ' + C.us(C.today()) + '</div><h2>' + esc(d.full_name) + ' (' + (e.cdl ? 'CDL' : 'no CDL') + ')</h2><div>License ' + esc(d.license_number || '—') + ' ' + esc(d.license_state || '') + ' · expires ' + (d.license_expiration ? C.us(C.parse(d.license_expiration)) : '—') + ' · Medical card expires ' + (d.medical_card_expiration ? C.us(C.parse(d.medical_card_expiration)) : '—') + ' · Hired ' + (q.hire_date ? C.us(C.parse(q.hire_date)) : '—') + (q.terminated_on ? ' · Left ' + C.us(C.parse(q.terminated_on)) : '') + '</div>';
    if (e.clearance) html += '<h2>Hiring decision</h2><div><b>' + esc(e.clearance.title) + '</b>' + (e.clearance.signed ? ' · signed off by ' + esc(e.clearance.cleared_by || '') + ' on ' + C.us(C.parse(e.clearance.cleared_on)) : ' · not signed off') + '</div>';
    html += '<h2>Checklist</h2><table><tr><th>Item</th><th>Status</th><th>Rule</th></tr>' + li(e.items.map(function (i) { return '<tr><td>' + esc(i.label) + '<br><small>' + esc(i.detail) + '</small></td><td class="' + i.status + '">' + { ok: 'OK', warn: 'Soon', bad: 'Missing / overdue', na: 'Not needed' }[i.status] + '</td><td><small>' + esc(i.reg) + '</small></td></tr>'; })) + '</table>';
    html += '<h2>Documents on file</h2><table><tr><th>Document</th><th>Date</th><th>Keep until</th></tr>' + li(x.files.map(function (f) { var k = C.keepUntil(f, q.terminated_on); return '<tr><td>' + esc(DOC_LABELS[f.doc_type] || f.doc_type) + '<br><small>' + esc(f.file_name || '') + '</small></td><td>' + (f.doc_date ? C.us(C.parse(f.doc_date)) : '—') + '</td><td>' + (k.date ? C.us(k.date) : esc(k.why)) + '</td></tr>'; })) + '</table>';
    html += '<h2>Driving records</h2><table><tr><th>Kind</th><th>Pulled</th><th>Reviewed by / on</th></tr>' + li(x.mvrs.map(function (m) { return '<tr><td>' + esc(m.kind) + '</td><td>' + C.us(C.parse(m.mvr_date)) + '</td><td>' + esc(m.reviewed_by || '—') + ' ' + (m.reviewed_on ? C.us(C.parse(m.reviewed_on)) : '') + '</td></tr>'; })) + '</table>';
    if (e.cdl) { html += '<h2>Clearinghouse checks</h2><table><tr><th>Type</th><th>Date</th><th>Result</th></tr>' + li(x.queries.map(function (c) { return '<tr><td>' + esc(c.query_type) + '</td><td>' + C.us(C.parse(c.queried_on)) + '</td><td>' + esc(c.result) + '</td></tr>'; })) + '</table>'; html += '<h2>Drug and alcohol tests</h2><table><tr><th>Date</th><th>Type</th><th>Result</th></tr>' + li(x.tests.map(function (t) { return '<tr><td>' + C.us(C.parse(t.test_date)) + '</td><td>' + esc(KIND_LABEL[t.test_kind]) + ' · ' + esc(t.substance) + '</td><td>' + esc(RES_LABEL[t.result]) + '</td></tr>'; })) + '</table>'; }
    html += '<script>window.onload=function(){window.print()}<\/script>';
    var w = window.open(URL.createObjectURL(new Blob([html], { type: 'text/html' })), '_blank'); if (!w) say('Allow pop-ups to print', 'error');
  }

  // ---------- badge ----------
  async function badge() {
    var b = $('dqf-badge'); if (!b) return;
    if (!S.loaded) { var ok = await load(); if (!ok) return; }
    var t = todoItems(), n = t.drivers.filter(function (i) { return i.status === 'bad'; }).length + t.company.filter(function (i) { return i.status === 'bad'; }).length;
    if (n) { b.textContent = n; b.style.display = 'inline-block'; } else b.style.display = 'none';
  }

  window.DQF = { show: show, tab: setTab, sub: setSub, open: open, closeDriver: closeDriver, closeForm: closeForm, submitForm: submitForm, former: function (v) { S.showFormer = v; render(); }, quickSetup: quickSetup, saveDetails: saveDetails, addDoc: addDoc, delDoc: delDoc, view: view, voidRec: voidRec, addMvr: addMvr, addQuery: addQuery, addTest: addTest, editViol: editViol, addProg: addProg, voidProg: voidProg, csv: csv, print: printSheet, refreshBadge: badge, signoff: signoff, viewInbox: viewInbox_, inboxConfirm: inboxConfirm, inboxFix: inboxFix, inboxDismiss: inboxDismiss, importSub: importSub, viewSub: viewSub };
})();
