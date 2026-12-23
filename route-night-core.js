'use strict';
// Midnight route email: pure text builder (no network), so it can be tested.
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function isWeekday(iso) { const d = new Date(iso + 'T12:00:00Z').getUTCDay(); return d >= 1 && d <= 5; }
function nice(iso) { const d = new Date(iso + 'T12:00:00Z'); return DAYS[d.getUTCDay()] + ' ' + (d.getUTCMonth() + 1) + '/' + d.getUTCDate(); }

// data = { assigned:[{driver,route,edited}], idle_drivers:[name], unassigned_routes:[{route,customer,pickup}], waiting_shipments:n }
function compose(data, iso, portal) {
  const a = data.assigned || [], un = data.unassigned_routes || [], idle = data.idle_drivers || [], w = +data.waiting_shipments || 0;
  const subject = "Tonight's routes (" + nice(iso) + '): ' + a.length + ' assigned' + (un.length ? ', ' + un.length + ' NOT assigned' : ', all covered');
  const L = [];
  L.push(un.length ? 'ACTION: ' + un.length + ' route' + (un.length === 1 ? ' has' : 's have') + ' no driver yet.' : 'Every route has a driver.');
  L.push('');
  L.push('=== ASSIGNED (' + a.length + ') ===');
  if (!a.length) L.push('  Nobody is assigned to a route.');
  const by = {}; a.forEach((x) => { (by[x.driver] = by[x.driver] || []).push(x); });
  Object.keys(by).sort().forEach((n) => L.push('  ' + n + ' - ' + by[n].map((x) => x.route + (x.edited ? ' (changed for today)' : '')).join(', ')));
  L.push('');
  L.push('=== NOT ASSIGNED (' + un.length + ') ===');
  if (!un.length) L.push('  None.');
  un.forEach((x) => L.push('  [NEEDS DRIVER] ' + x.route + (x.customer ? ' - ' + x.customer : '') + (x.pickup ? ' - pickup ' + x.pickup : '')));
  if (idle.length) { L.push(''); L.push('Drivers with no route today: ' + idle.join(', ')); }
  if (w) { L.push(''); L.push(w + ' shipment' + (w === 1 ? ' is' : 's are') + ' still waiting for a driver in Shipments (use Assign, or Bulk assign).'); }
  L.push(''); L.push('Open the portal: ' + portal);
  return { subject, text: L.join('\n') };
}

module.exports = { compose, isWeekday, nice };
