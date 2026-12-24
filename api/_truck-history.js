'use strict';
const { httpErr, sb, requireStaff, handler, SUPABASE_URL } = require('./_invoice');

// One truck, one day (Central time), from Motive: Vehicle Gateway history, else Asset Gateway history. Read only.
const BASE = 'https://api.gomotive.com';
const unit = (u) => String(u || '').trim().replace(/^0+/, '');
const vinOf = (v) => String(v || '').trim().toUpperCase();

// The Motive key lives in Supabase, so ask through the motive-history function, as the signed-in user.
async function motive(path, auth) {
  const r = await fetch(SUPABASE_URL + '/functions/v1/motive-history', {
    method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ path })
  });
  if (!r.ok) throw httpErr(502, 'motive', 'Motive answered ' + r.status + '.');
  return r.json();
}
// Motive nests points differently per endpoint, so collect anything that looks like a GPS point.
function collect(node, out) {
  if (Array.isArray(node)) node.forEach((n) => collect(n, out));
  else if (node && typeof node === 'object') {
    if (node.lat != null && node.lon != null && node.located_at) {
      out.push({ t: node.located_at, lat: Number(node.lat), lng: Number(node.lon), speed: node.speed == null ? null : Number(node.speed), place: node.description || node.address || '' });
    } else Object.values(node).forEach((n) => collect(n, out));
  }
  return out;
}
async function listAll(path, key, auth) {
  let all = [];
  for (let p = 1; p <= 20; p++) {
    const d = await motive(path + '?per_page=100&page_no=' + p, auth);
    const rows = d[key] || [];
    all = all.concat(rows);
    if (rows.length < 100) break;
  }
  return all;
}
// Same matching as the live sync: unit number first, then VIN; a numbered name whose VIN points elsewhere is skipped.
function isTruck(name, vin, truck) {
  const numeric = /^\d+$/.test(String(name || '').trim());
  if (numeric) return unit(name) === unit(truck.unit_number);
  return !!vinOf(vin) && vinOf(vin) === vinOf(truck.vin);
}
const shift = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const central = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(iso));

module.exports = handler(async (req, res) => {
  await requireStaff(req);
  const auth = req.headers.authorization;
  const id = String((req.query && req.query.vehicle_id) || '');
  const day = String((req.query && req.query.date) || '');
  if (!/^[0-9a-f-]{1,40}$/i.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw httpErr(400, 'bad_request', 'Pick a truck and a date.');
  const r = await sb('/rest/v1/vehicles?select=id,unit_number,vin&id=eq.' + id);
  const truck = r.ok ? (await r.json())[0] : null;
  if (!truck) throw httpErr(404, 'not_found', 'Truck not found.');
  const range = 'start_date=' + shift(day, -1) + '&end_date=' + shift(day, 1);
  const onDay = (pts) => pts.filter((p) => central(p.t) === day);

  let points = [], source = null;
  const vehicles = await listAll('/v1/vehicle_locations', 'vehicles', auth);
  const v = vehicles.map((x) => x.vehicle || x).find((x) => isTruck(x.number, x.vin, truck));
  if (v) { points = onDay(collect(await motive('/v3/vehicle_locations/' + v.id + '?' + range, auth), [])); source = 'Vehicle Gateway'; }
  if (points.length < 2) {
    const assets = await listAll('/v1/asset_locations', 'assets', auth);
    const a = assets.map((x) => x.asset || x).find((x) => isTruck(x.name, x.vin, truck));
    if (a) {
      let cursor = '', found = [];
      for (let n = 0; n < 20; n++) {
        const d = await motive('/v2/asset_locations/' + a.id + '?' + range + '&per_page=500' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''), auth);
        collect(d.breadcrumbs || (d.asset && d.asset.breadcrumbs) || d, found);
        cursor = d.cursor || (d.pagination && d.pagination.cursor) || '';
        if (!cursor) break;
      }
      if (onDay(found).length > points.length) { points = onDay(found); source = 'Asset Gateway'; }
    }
  }
  res.status(200).json({ unit: truck.unit_number, date: day, source: points.length ? source : null, points });
});
