'use strict';
const { httpErr, sb, sameSecret, handler } = require('./_invoice');
const C = require('../driver-compliance-core.js');
const FC = require('../fuel-core.js');
const IV = require('../invoice-core.js');

// Daily "needs your attention" email: driver compliance + fuel checker (more sections get added here as features are built).
// Daily driver compliance reminder. Called by a Google script (tools/driver-reminders.gs) that emails the result.
// Returns what is missing, overdue or about to expire. Sends nothing by itself. Read-only.
const PORTAL = 'https://bashka-three.vercel.app';

async function rows(table, extra) {
  const r = await sb('/rest/v1/' + table + '?select=*&limit=5000' + (extra || ''));
  if (!r.ok) throw httpErr(502, 'read_failed', 'Could not read ' + table + '.');
  return r.json();
}

function group(rowsArr, key) { const m = {}; rowsArr.forEach((x) => { (m[x[key]] = m[x[key]] || []).push(x); }); return m; }


// Invoices section: late customer payments, payments due soon, weekly invoices not made yet, statements not checked.
function invoiceItems(rows, now) {
  const out = [], today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  rows.forEach((r) => {
    const p = IV.payment(r, today);
    const wk = IV.money(r.total) + ' for ' + r.period_start + ' to ' + r.period_end;
    if (p.state === 'late') out.push({ driver: 'Invoices', area: 'Invoices', label: 'Payment is late: ' + IV.money(r.total), status: 'bad', detail: p.label + ' - ' + wk + '. Ask Best Link when it pays.', due: null });
    else if (p.state === 'due' && p.days >= -3) out.push({ driver: 'Invoices', area: 'Invoices', label: 'Payment due ' + (p.days === 0 ? 'today' : 'in ' + -p.days + ' day' + (p.days === -1 ? '' : 's')) + ': ' + IV.money(r.total), status: 'warn', detail: wk + '. Check your bank.', due: null });
    if (r.statement && r.statement.review && r.statement.review.bad) out.push({ driver: 'Invoices', area: 'Invoices', label: r.statement.review.bad + ' thing(s) to check on their statement', status: 'warn', detail: 'Week ' + r.period_start + '. Open Invoices > Invoices.', due: null });
  });
  const mw = IV.missingWeeks(rows, today);
  if (mw.length) out.push({ driver: 'Invoices', area: 'Invoices', label: mw.length + ' weekly invoice' + (mw.length === 1 ? '' : 's') + ' not made yet', status: 'warn', detail: 'Weeks of ' + mw.join(', ') + '. Make them in Invoices > New weekly invoice.', due: null });
  return out;
}

// Fuel section: flags from the last 7 days of the latest Mudflap upload that you have not marked as checked.
function money(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
function fuelItems(rowsDb, now) {
  if (!rowsDb.length) return [];
  const txs = rowsDb.map((r) => ({ tx_id: r.tx_id, visit_at: r.visit_at || '', day: r.day || String(r.visit_at || '').slice(0, 10), hour: String(r.visit_at || '').slice(11, 16), status: r.status || 'Posted', last4: r.last4 || '', card_name: r.card_name || '', vehicle: r.vehicle || '', stop: r.stop || '', city: r.city || '', state: r.state || '', product: r.product || '', gallons: +r.gallons || 0, price: +r.price || 0, retail: +r.retail || 0, fuel_amount: +r.fuel_amount || 0, non_fuel: +r.non_fuel || 0, paid: +r.paid || 0, savings: +r.savings || 0, network: r.network || '', checked_at: r.checked_at }));
  let last = ''; txs.forEach((r) => { if (r.day > last) last = r.day; });
  const out = [];
  const age = C.diffDays(C.parse(last), now);
  if (age > 8) out.push({ driver: 'Fuel', area: 'Fuel', label: 'Fuel report is out of date', status: 'warn', detail: 'Last Mudflap upload covers up to ' + C.us(C.parse(last)) + ' (' + age + ' days ago). Upload the new CSV in Fuel Checker.', due: null });
  const lp = C.parse(last), from = C.iso(C.addDays(lp, -6));
  const a = FC.analyze(txs.filter((r) => r.day >= from));
  const open = a.flags.filter((f) => f.level !== 'info' && !f.row.checked_at);
  const names = (list) => { const m = {}; list.forEach((f) => { const k = f.row.vehicle || f.row.card_name || ('card ' + f.row.last4); m[k] = (m[k] || 0) + 1; }); return Object.keys(m).sort((x, y) => m[y] - m[x]).slice(0, 4).map((k) => k + (m[k] > 1 ? ' x' + m[k] : '')).join(', '); };
  const of = (t) => open.filter((f) => f.type === t);
  const add = (t, status, label, detail) => { const l = of(t); if (l.length) out.push({ driver: 'Fuel', area: 'Fuel', label: label(l), status, detail: detail(l), due: null }); };
  const sum = (l, f) => l.reduce((s, x) => s + f(x), 0);
  add('non_diesel', 'bad', (l) => 'Not diesel: ' + l.length + ' fill' + (l.length === 1 ? '' : 's') + ', ' + money(sum(l, (f) => f.row.paid)), (l) => names(l));
  add('big_fill', 'bad', (l) => 'Fill over the tank limit: ' + l.length, (l) => names(l));
  add('double_fill', 'bad', (l) => 'Two fills within hours on one card: ' + l.length, (l) => names(l));
  add('out_of_network', 'bad', (l) => 'Out of network: ' + l.length + ' fill' + (l.length === 1 ? '' : 's') + ', about ' + money(sum(l, (f) => f.extra || 0)) + ' extra', (l) => names(l));
  add('premium_diesel', 'warn', (l) => 'Premium diesel: ' + l.length + ' fill' + (l.length === 1 ? '' : 's'), (l) => names(l));
  add('no_truck', 'warn', (l) => 'Fuel bought on a card with no truck: ' + l.length, (l) => names(l));
  add('tiny_fill', 'warn', (l) => 'Very small fill: ' + l.length, (l) => names(l));
  out.forEach((i) => { if (i.label.indexOf('out of date') < 0) i.detail += ' (review in Fuel Checker)'; });
  return out;
}

async function digest(now) {
  const [drivers, dqf, files, mvrs, queries, tests, viol, prog] = await Promise.all([
    rows('drivers', '&order=full_name'),
    rows('driver_dqf'),
    rows('driver_files', '&select=id,driver_id,doc_type,doc_date,expires_at'),
    rows('driver_mvr_reviews', '&voided_at=is.null'),
    rows('driver_ch_queries', '&voided_at=is.null'),
    rows('driver_dot_tests', '&voided_at=is.null'),
    rows('driver_dot_violations', '&voided_at=is.null'),
    rows('da_program_items', '&voided_at=is.null')
  ]);
  const dqfMap = {}; dqf.forEach((q) => { dqfMap[q.driver_id] = q; });
  const gf = group(files, 'driver_id'), gm = group(mvrs, 'driver_id'), gq = group(queries, 'driver_id'), gt = group(tests, 'driver_id'), gv = group(viol, 'driver_id');
  const by = {};
  drivers.forEach((d) => { by[d.id] = { files: gf[d.id] || [], mvrs: gm[d.id] || [], queries: gq[d.id] || [], tests: gt[d.id] || [], viol: gv[d.id] || [] }; });
  const setUp = drivers.filter((d) => dqfMap[d.id]);
  const unset = drivers.filter((d) => !dqfMap[d.id] && (!d.status || d.status === 'active'));
  const list = C.attentionList(setUp, dqfMap, by, now);
  const anyCdl = setUp.some((d) => dqfMap[d.id].cdl_holder !== false && (!d.status || d.status === 'active'));
  const company = C.programStatus(prog, anyCdl, now).filter((p) => p.status === 'bad' || p.status === 'warn')
    .map((p) => ({ driver: 'Company', label: p.label, status: p.status, detail: p.detail, due: null }));
  let waiting = 0;
  try { const w = await sb('/rest/v1/da_inbox?select=id&status=in.(new,needs_look)'); if (w.ok) waiting = (await w.json()).length; } catch (e) { /* table not created yet */ }
  const inbox = waiting ? [{ driver: 'Company', label: 'Test results from email waiting for you', status: 'bad', detail: waiting + ' to confirm in Driver Compliance > Test Results', due: null }] : [];
  let fuel = [];
  try { const f = await sb('/rest/v1/fuel_tx?select=*&order=visit_at.desc&limit=3000'); if (f.ok) fuel = fuelItems(await f.json(), now); } catch (e) { /* fuel table not created yet */ }
  let inv = [];
  try { const f = await sb('/rest/v1/customer_invoices?select=period_start,period_end,total,paid_on,expected_pay,statement&order=period_start.desc&limit=60'); if (f.ok) inv = invoiceItems(await f.json(), now); } catch (e) { /* invoice table not created yet */ }
  return { items: list.concat(company, inbox, fuel, inv), unset: unset.map((d) => d.full_name) };
}

// Items worth emailing: anything red, plus orange items on a few set countdown days so you are not nagged every morning.
const NUDGE_DAYS = [60, 30, 14, 7, 3, 1];
function worthSending(items, now) {
  return items.some((i) => {
    if (i.status === 'bad') return true;
    if (!i.due) return false;
    const n = C.diffDays(now, C.parse(i.due));
    return NUDGE_DAYS.indexOf(n) > -1;
  });
}

function compose(items, unset) {
  const red = items.filter((i) => i.status === 'bad'), org = items.filter((i) => i.status === 'warn');
  const subject = 'Bashka Express: ' + red.length + ' need action' + (org.length ? ', ' + org.length + ' coming up' : '');
  const lines = [];
  lines.push(red.length ? 'These need action now:' : 'Nothing is overdue. These are coming up:');
  const tag = (i) => (i.status === 'bad' ? '[ACTION] ' : '[SOON]   ');
  const sortItems = (a, b) => (a.status === b.status ? 0 : a.status === 'bad' ? -1 : 1);
  const fuel = items.filter((i) => i.area === 'Fuel'), invs = items.filter((i) => i.area === 'Invoices'), drv = items.filter((i) => i.area !== 'Fuel' && i.area !== 'Invoices');
  const byName = {}; drv.forEach((i) => { (byName[i.driver] = byName[i.driver] || []).push(i); });
  if (drv.length) { lines.push(''); lines.push('=== DRIVERS ==='); }
  Object.keys(byName).sort().forEach((n) => {
    lines.push('');
    lines.push(n);
    byName[n].sort(sortItems).forEach((i) => lines.push('  ' + tag(i) + i.label + ': ' + i.detail));
  });
  if (unset.length) { lines.push(''); lines.push('Not set up yet (CDL or no CDL?): ' + unset.join(', ')); }
  if (fuel.length) { lines.push(''); lines.push('=== FUEL (Mudflap) ==='); fuel.sort(sortItems).forEach((i) => lines.push('  ' + tag(i) + i.label + ' - ' + i.detail)); }
  if (invs.length) { lines.push(''); lines.push('=== INVOICES (Best Link) ==='); invs.sort(sortItems).forEach((i) => lines.push('  ' + tag(i) + i.label + ' - ' + i.detail)); }
  lines.push(''); lines.push('Open the portal: ' + PORTAL);
  return { subject, text: lines.join('\n') };
}

module.exports = handler(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'POST') throw httpErr(405, 'method', 'Use GET or POST.');
  const secret = process.env.REMINDER_SECRET;
  if (!secret) throw httpErr(503, 'not_configured', 'REMINDER_SECRET is not set on the server.');
  if (!sameSecret(req.headers['x-reminder-secret'] || '', secret)) throw httpErr(401, 'unauthorized', 'Wrong secret.');
  const ct = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date()); // today in Central time
  const now = C.parse(ct);
  const { items, unset } = await digest(now);
  const force = !!(req.query && req.query.force);
  const send = items.length > 0 && (force || worthSending(items, now));
  const out = { send, red: items.filter((i) => i.status === 'bad').length, soon: items.filter((i) => i.status === 'warn').length, unset: unset.length };
  if (send) Object.assign(out, compose(items, unset));
  res.status(200).json(out);
});

module.exports._test = { worthSending, compose, digest, fuelItems, invoiceItems };
