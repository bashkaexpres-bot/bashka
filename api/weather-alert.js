'use strict';
const { httpErr, sameSecret, handler } = require('./_invoice');
const W = require('../weather-core.js');

// Weather alerts for the 11 empty-return cities, from the National Weather Service (free, no key).
// ?mode=digest  -> one evening summary email.  ?mode=check -> one email per active storm warning (the Google script remembers what it already sent).
// Same secret as the other reminder endpoints.
async function nws(c) {
  const r = await fetch('https://api.weather.gov/alerts/active?point=' + c.lat + ',' + c.lng, {
    headers: { 'User-Agent': 'BashkaExpress dispatch (ali@bashkaexpress.com)', Accept: 'application/geo+json' }
  });
  if (!r.ok) throw new Error('nws ' + r.status);
  return W.clean((await r.json()).features);
}
module.exports = handler(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'POST') throw httpErr(405, 'method', 'Use GET or POST.');
  const secret = process.env.REMINDER_SECRET;
  if (!secret) throw httpErr(503, 'not_configured', 'REMINDER_SECRET is not set on the server.');
  if (!sameSecret(req.headers['x-reminder-secret'] || '', secret)) throw httpErr(401, 'unauthorized', 'Wrong secret.');
  const mode = (req.query && req.query.mode) || 'digest';
  const got = await Promise.all(W.CITIES.map((c) => nws(c).then((a) => ({ city: c.n, alerts: a }), () => null)));
  const byCity = got.filter(Boolean);
  if (!byCity.length) throw httpErr(502, 'nws_failed', 'Could not reach the National Weather Service.');
  if (mode === 'check') {
    const emails = [];
    byCity.forEach((c) => c.alerts.filter(W.urgent).forEach((a) => emails.push(W.alertEmail(c.city, a))));
    return res.status(200).json({ count: emails.length, emails });
  }
  res.status(200).json({ emails: [W.digest(byCity)], failed: got.length - byCity.length });
});
