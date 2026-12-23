'use strict';
const { httpErr, sb, sameSecret, handler } = require('./_invoice');
const B = require('../breakdown-core.js');

// Breakdown alert email. A Google script (tools/driver-reminders.gs) calls this every minute and emails each new breakdown to Ali.
// Each breakdown is handed out once (the database marks it). Same secret as the other reminder endpoints.
module.exports = handler(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'POST') throw httpErr(405, 'method', 'Use GET or POST.');
  const secret = process.env.REMINDER_SECRET;
  if (!secret) throw httpErr(503, 'not_configured', 'REMINDER_SECRET is not set on the server.');
  if (!sameSecret(req.headers['x-reminder-secret'] || '', secret)) throw httpErr(401, 'unauthorized', 'Wrong secret.');
  const r = await sb('/rest/v1/rpc/take_new_breakdowns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  if (!r.ok) throw httpErr(502, 'read_failed', 'Could not read the breakdown alerts.');
  const rows = await r.json();
  res.status(200).json({ count: rows.length, emails: rows.map((a) => B.compose(a)) });
});
