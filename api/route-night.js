'use strict';
const { httpErr, sb, sameSecret, handler } = require('./_invoice');
const R = require('../route-night-core.js');

// Midnight route email. A Google script (tools/driver-reminders.gs) calls this around 12:10 AM Central and emails the result.
// Read-only. Sends nothing by itself. Weekdays only (routes run Mon-Fri).
const PORTAL = 'https://bashka-three.vercel.app';

module.exports = handler(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'POST') throw httpErr(405, 'method', 'Use GET or POST.');
  const secret = process.env.REMINDER_SECRET;
  if (!secret) throw httpErr(503, 'not_configured', 'REMINDER_SECRET is not set on the server.');
  if (!sameSecret(req.headers['x-reminder-secret'] || '', secret)) throw httpErr(401, 'unauthorized', 'Wrong secret.');
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date()); // today in Central time
  const force = !!(req.query && req.query.force);
  if (!force && !R.isWeekday(day)) return res.status(200).json({ send: false, reason: 'weekend' });
  const r = await sb('/rest/v1/rpc/report_route_assignments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p_date: day }) });
  if (!r.ok) throw httpErr(502, 'read_failed', 'Could not read the route assignments.');
  const data = await r.json();
  res.status(200).json(Object.assign({ send: true, day, assigned: (data.assigned || []).length, unassigned: (data.unassigned_routes || []).length }, R.compose(data, day, PORTAL)));
});
