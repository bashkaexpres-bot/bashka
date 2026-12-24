'use strict';
// One serverless function for several small endpoints: the Vercel Hobby plan allows only 12 per deployment.
// vercel.json rewrites the old addresses (/api/push-key and so on) to here.
const routes = {
  'push-key': require('./_push-key'),
  'fmcsa-updates': require('./_fmcsa-updates'),
  'truck-history': require('./_truck-history')
};

module.exports = (req, res) => {
  const fn = String((req.query && req.query.fn) || '');
  if (!Object.prototype.hasOwnProperty.call(routes, fn)) return res.status(404).json({ error: 'not_found' });
  return routes[fn](req, res);
};
