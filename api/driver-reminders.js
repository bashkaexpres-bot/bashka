'use strict';
const { httpErr, sb, sameSecret, handler } = require('./_invoice');
const C = require('../driver-compliance-core.js');

// Daily driver compliance reminder. Called by a Google script (tools/driver-reminders.gs) that emails the result.
// Returns what is missing, overdue or about to expire. Sends nothing by itself. Read-only.
const PORTAL = 'https://bashka-three.vercel.app';

async function rows(table, extra) {
  const r = await sb('/rest/v1/' + table + '?select=*&limit=5000' + (extra || ''));
  if (!r.ok) throw httpErr(502, 'read_failed', 'Could not read ' + table + '.');
  return r.json();
}

function group(rowsArr, key) { const m = {}; rowsArr.forEach((x) => { (m[x[key]] = m[x[key]] || []).push(x); }); return m; }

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
  return { items: list.concat(company, inbox), unset: unset.map((d) => d.full_name) };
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
  const subject = 'Driver compliance: ' + red.length + ' need action' + (org.length ? ', ' + org.length + ' coming up' : '');
  const byName = {}; items.forEach((i) => { (byName[i.driver] = byName[i.driver] || []).push(i); });
  const lines = [];
  lines.push(red.length ? 'These need action now:' : 'Nothing is overdue. These are coming up:');
  Object.keys(byName).sort().forEach((n) => {
    lines.push('');
    lines.push(n);
    byName[n].sort((a, b) => (a.status === b.status ? 0 : a.status === 'bad' ? -1 : 1)).forEach((i) => lines.push('  ' + (i.status === 'bad' ? '[ACTION] ' : '[SOON]   ') + i.label + ': ' + i.detail));
  });
  if (unset.length) { lines.push(''); lines.push('Not set up yet (CDL or no CDL?): ' + unset.join(', ')); }
  lines.push(''); lines.push('Open the portal > Driver Compliance: ' + PORTAL);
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

module.exports._test = { worthSending, compose, digest };
