'use strict';
const { httpErr, SUPABASE_URL, handler } = require('./_invoice');

// Portal page "DOT Compliance": latest official FMCSA rule changes, proposals and notices.
// Source: the public Federal Register API (free, no key). Same sign-in + "dot" right as /api/dot-compliance.
const ANON_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_NAFw4krk8evjh7Bx0VFD9g_EcuThMES';
const FR = 'https://www.federalregister.gov/api/v1/documents.json';
const DAY = 86400000;

async function requireDotRight(req) {
  const m = /^Bearer\s+(\S+)$/.exec(String(req.headers.authorization || ''));
  if (!m) throw httpErr(401, 'unauthorized', 'Sign in to the dispatch portal first.');
  const token = m[1];
  const u = await fetch(SUPABASE_URL + '/auth/v1/user', { headers: { apikey: ANON_KEY, Authorization: 'Bearer ' + token } });
  if (!u.ok) throw httpErr(401, 'unauthorized', 'Sign in to the dispatch portal first.');
  const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/has_right', {
    method: 'POST', headers: { apikey: ANON_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_perm: 'dot' })
  });
  const ok = r.ok ? await r.json() : null;
  if (ok !== true) throw httpErr(403, 'forbidden', 'Only the owner, or someone the owner allows, can see DOT Compliance.');
}

const dayStr = (ms) => new Date(ms).toISOString().slice(0, 10);

// Turn one Federal Register item into a plain-language card with an urgency tag.
function shape(d, now) {
  const type = d.type === 'Rule' ? 'Final rule' : d.type === 'Proposed Rule' ? 'Proposed rule' : d.type === 'Notice' ? 'Notice' : String(d.type || '');
  const eff = d.effective_on ? Date.parse(d.effective_on + 'T12:00:00Z') : null;
  const cmt = d.comments_close_on ? Date.parse(d.comments_close_on + 'T12:00:00Z') : null;
  let tag = '', level = 'info';
  if (d.type === 'Rule') {
    if (eff && eff > now) { tag = 'Takes effect ' + d.effective_on; level = 'act'; }
    else { tag = 'In effect'; level = 'watch'; }
  } else if (d.type === 'Proposed Rule') {
    if (cmt && cmt > now) { tag = 'Comments open until ' + d.comments_close_on; level = 'watch'; }
    else tag = 'Proposal';
  }
  return {
    title: d.title, type, level, tag,
    date: d.publication_date, url: d.html_url,
    summary: String(d.abstract || '').replace(/\s+/g, ' ').trim().slice(0, 420)
  };
}

module.exports = handler(async (req, res) => {
  if (req.method !== 'GET') throw httpErr(405, 'method', 'Use GET.');
  await requireDotRight(req);
  const now = Date.now();
  const qs = new URLSearchParams();
  qs.append('conditions[agencies][]', 'federal-motor-carrier-safety-administration');
  qs.append('conditions[publication_date][gte]', dayStr(now - 180 * DAY));
  qs.append('order', 'newest');
  qs.append('per_page', '40');
  ['title', 'type', 'publication_date', 'html_url', 'abstract', 'effective_on', 'comments_close_on'].forEach((f) => qs.append('fields[]', f));
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
  let j;
  try {
    const r = await fetch(FR + '?' + qs.toString(), { signal: ctl.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw httpErr(502, 'fr_failed', 'The Federal Register answered with status ' + r.status + '.');
    j = await r.json();
  } catch (e) {
    if (e && e.status) throw e;
    throw httpErr(502, 'fr_failed', e && e.name === 'AbortError' ? 'The Federal Register did not answer in time.' : 'Could not reach the Federal Register.');
  } finally { clearTimeout(t); }
  const rank = { act: 0, watch: 1, info: 2 };
  const items = (j.results || []).map((d) => shape(d, now))
    .sort((a, b) => (rank[a.level] - rank[b.level]) || (a.date < b.date ? 1 : -1))
    .slice(0, 12);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.status(200).json({ fetched_at: new Date(now).toISOString(), items });
});
module.exports.shape = shape;
