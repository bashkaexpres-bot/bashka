/* Fleet View tabs (Motive style): Live | History | Vehicles | Drivers | Assets | Trips.
   Live is the existing map. The others are views built here. Admin/dispatcher portal only. */
(function () {
  'use strict';
  var TABS = [['live', 'Live'], ['history', 'History'], ['vehicles', 'Vehicles'], ['drivers', 'Drivers'], ['assets', 'Assets'], ['trips', 'Trips']];
  var cur = 'live', bar = null, view = null, hist = { map: null, line: null, marks: [] };

  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'style') e.style.cssText = attrs[k];
      else if (k === 'text') e.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') e[k] = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function ago(iso) {
    if (!iso) return '—';
    var s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return 'just now';
    var m = Math.floor(s / 60); if (m < 60) return m + 'm ago';
    var hh = Math.floor(m / 60); if (hh < 24) return hh + 'h ago';
    return Math.floor(hh / 24) + 'd ago';
  }
  function when(iso) { return iso ? new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'; }
  function table(cols, rows, onRow) {
    var t = h('table', { style: 'width:100%;border-collapse:collapse;font-size:13px' });
    var tr = h('tr'); cols.forEach(function (c) { tr.appendChild(h('th', { text: c, style: 'text-align:left;padding:9px 12px;font-size:11px;letter-spacing:.5px;text-transform:uppercase;color:var(--text3);border-bottom:1px solid var(--border);white-space:nowrap' })); });
    t.appendChild(h('thead', null, [tr]));
    var tb = h('tbody');
    rows.forEach(function (r) {
      var row = h('tr', { style: 'border-bottom:1px solid var(--border);' + (onRow ? 'cursor:pointer' : '') });
      r.cells.forEach(function (c) {
        var td = h('td', { style: 'padding:9px 12px;vertical-align:top' });
        if (c && c.nodeType) td.appendChild(c); else td.textContent = c == null ? '—' : String(c);
        row.appendChild(td);
      });
      if (onRow) row.onclick = function () { onRow(r); };
      tb.appendChild(row);
    });
    t.appendChild(tb);
    return h('div', { style: 'overflow-x:auto' }, [t]);
  }
  function pill(text, color) { return h('span', { text: text, style: 'display:inline-block;padding:2px 9px;border-radius:99px;font-size:11px;font-weight:700;color:#fff;background:' + color }); }
  function note(text) { return h('div', { style: 'padding:14px;color:var(--text3);font-size:13px;line-height:1.5', text: text }); }
  function bust(e) { return e && /does not exist|relation|schema cache/i.test(e.message || ''); }

  /* ---------- tab bar ---------- */
  function mount() {
    var sec = document.getElementById('dash-map');
    if (!sec || bar) return !!bar;
    var panel = sec.querySelector('.panel');
    if (!panel) return false;
    bar = h('div', { style: 'display:flex;gap:4px;border-bottom:1px solid var(--border);margin-bottom:12px;overflow-x:auto' });
    TABS.forEach(function (t) {
      bar.appendChild(h('button', { type: 'button', id: 'fv-tab-' + t[0], text: t[1], onclick: function () { show(t[0]); },
        style: 'padding:11px 18px;background:none;border:0;border-bottom:3px solid transparent;color:var(--text2);font-size:14px;font-weight:700;cursor:pointer;white-space:nowrap' }));
    });
    view = h('div', { id: 'fv-view', style: 'display:none' });
    sec.insertBefore(bar, panel);
    sec.appendChild(view);
    return true;
  }
  function paintTabs() {
    TABS.forEach(function (t) {
      var b = document.getElementById('fv-tab-' + t[0]); if (!b) return;
      var on = t[0] === cur;
      b.style.borderBottomColor = on ? '#2563eb' : 'transparent';
      b.style.color = on ? '#3b82f6' : '';
    });
  }
  function show(name) {
    if (!mount()) return;
    cur = name; paintTabs();
    var panel = document.getElementById('dash-map').querySelector('.panel');
    if (name === 'live') {
      view.style.display = 'none'; panel.style.display = '';
      if (window.gMap) setTimeout(function () { google.maps.event.trigger(gMap, 'resize'); }, 50);
      return;
    }
    panel.style.display = 'none'; view.style.display = 'block'; view.textContent = '';
    view.appendChild(h('div', { style: 'padding:14px;color:var(--text3)', text: 'Loading…' }));
    ({ history: vHistory, vehicles: vVehicles, drivers: vDrivers, assets: vAssets, trips: vTrips })[name]();
  }
  function goLive(truckId, spot) {
    show('live');
    var tries = 0, w = setInterval(function () {
      tries++;
      if (window.gMap && window.truckListData) {
        clearInterval(w);
        if (truckId && typeof focusTruck === 'function') focusTruck(truckId);
        else if (spot) { gMap.panTo(spot); gMap.setZoom(16); }
      } else if (tries > 40) clearInterval(w);
    }, 250);
  }
  function wrapPanel(title, body) {
    view.textContent = '';
    view.appendChild(h('div', { class: 'panel' }, [
      h('div', { class: 'panel-header' }, [h('div', { class: 'panel-title', text: title })]),
      h('div', { class: 'panel-body', style: 'padding:0' }, [body])
    ]));
  }

  /* ---------- Vehicles ---------- */
  async function vVehicles() {
    var r = await sb.from('vehicles').select('*').order('unit_number');
    var dr = await sb.from('drivers').select('id,full_name');
    if (r.error) return wrapPanel('Vehicles', note('Could not load vehicles: ' + r.error.message));
    var names = {}; (dr.data || []).forEach(function (d) { names[d.id] = d.full_name; });
    var S = (window.MAPOPS && MAPOPS._S) || { dest: {}, eta: {} };
    var rows = (r.data || []).map(function (v) {
      var hasGps = v.motive_lat != null;
      var stale = !v.motive_located_at || (Date.now() - new Date(v.motive_located_at).getTime()) > 6 * 3600 * 1000;
      var d = S.dest[v.id], e = S.eta[v.id], dest = '—';
      if (d) dest = d.address + (e ? (e.arrived ? ' · Arrived' : ' · ETA ' + new Date(e.etaMs).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + (e.late ? ' · LATE ' + NB.fmtMin(e.lateMins) : '')) : '');
      return { id: v.id, hasGps: hasGps, cells: [
        h('b', { text: v.unit_number || v.vehicle_code || '—' }),
        [v.year, v.make, v.model].filter(Boolean).join(' ') || '—',
        names[v.assigned_driver] || '—',
        v.status || '—',
        !hasGps ? pill('No GPS', '#6b7280') : (stale ? pill('Stale ' + ago(v.motive_located_at), '#6b7280') : pill('Live · ' + ago(v.motive_located_at), '#d10074')),
        dest
      ] };
    });
    wrapPanel('Vehicles (' + rows.length + ')', rows.length ? table(['Truck', 'Make / model', 'Driver', 'Status', 'Location', 'Destination / ETA'], rows, function (row) { if (row.hasGps) goLive(row.id); else toast('This truck has no GPS yet', 'error'); }) : note('No vehicles yet.'));
  }

  /* ---------- Drivers ---------- */
  async function vDrivers() {
    var r = await sb.from('drivers').select('id,full_name,status,current_lat,current_lng,last_ping');
    var v = await sb.from('vehicles').select('unit_number,vehicle_code,assigned_driver');
    if (r.error) return wrapPanel('Drivers', note('Could not load drivers: ' + r.error.message));
    var truckOf = {}; (v.data || []).forEach(function (x) { if (x.assigned_driver) truckOf[x.assigned_driver] = x.unit_number || x.vehicle_code; });
    var data = (r.data || []).slice().sort(function (a, b) { return String(b.last_ping || '').localeCompare(String(a.last_ping || '')); });
    var rows = data.map(function (d) {
      var live = d.last_ping && (Date.now() - new Date(d.last_ping).getTime()) < 15 * 60 * 1000;
      return { d: d, cells: [h('b', { text: d.full_name || '—' }), truckOf[d.id] || '—', d.status || '—',
        d.current_lat == null ? pill('No location', '#6b7280') : (live ? pill('Live · ' + ago(d.last_ping), '#16a34a') : pill('Last ' + ago(d.last_ping), '#6b7280'))] };
    });
    wrapPanel('Drivers (' + rows.length + ')', rows.length ? table(['Driver', 'Truck', 'Status', 'Phone location'], rows, function (row) {
      if (row.d.current_lat != null) goLive(null, { lat: row.d.current_lat, lng: row.d.current_lng }); else toast('No location for this driver yet', 'error');
    }) : note('No drivers yet.'));
  }

  /* ---------- Assets (trailers) ---------- */
  async function vAssets() {
    var r = await sb.from('trailers').select('*').order('unit_number');
    if (r.error) return wrapPanel('Assets', note('Could not load trailers: ' + r.error.message));
    var rows = (r.data || []).map(function (t) {
      return { cells: [h('b', { text: t.unit_number || '—' }), t.type || t.trailer_type || '—', t.status || '—', t.plate || t.license_plate || '—', pill('No location yet', '#6b7280')] };
    });
    var body = h('div');
    body.appendChild(note('Trailer locations are not on the map yet. Motive trailer trackers do not send their location to us. We are waiting on Motive support to enable it.'));
    if (rows.length) body.appendChild(table(['Unit', 'Type', 'Status', 'Plate', 'Location'], rows));
    wrapPanel('Assets (' + rows.length + ')', body);
  }

  /* ---------- Trips (shipments) ---------- */
  async function vTrips() {
    var r = await sb.from('jobs').select('*').order('created_at', { ascending: false }).limit(100);
    var dr = await sb.from('drivers').select('id,full_name');
    if (r.error) return wrapPanel('Trips', note('Could not load trips: ' + r.error.message));
    var names = {}; (dr.data || []).forEach(function (d) { names[d.id] = d.full_name; });
    var col = { delivered: '#16a34a', in_transit: '#2563eb', assigned: '#d97706', pending: '#6b7280', cancelled: '#b91c1c', failed: '#b91c1c' };
    var rows = (r.data || []).map(function (j) {
      return { cells: [h('b', { text: j.job_number || String(j.id).slice(0, 8) }), j.customer_name || '—', pill(String(j.status || '—').replace('_', ' '), col[j.status] || '#6b7280'),
        (j.pickup_address || '—') + ' → ' + (j.drop_address || '—'), names[j.assigned_driver] || '—', when(j.picked_up_at || j.created_at), j.delivered_at ? when(j.delivered_at) : '—'] };
    });
    wrapPanel('Trips (latest ' + rows.length + ')', rows.length ? table(['Job', 'Customer', 'Status', 'Route', 'Driver', 'Started', 'Delivered'], rows) : note('No trips yet.'));
  }

  /* ---------- History (driver phone breadcrumb trail) ---------- */
  async function vHistory() {
    var dr = await sb.from('drivers').select('id,full_name').order('full_name');
    var body = h('div', { style: 'padding:12px' });
    var sel = h('select', { style: 'padding:9px;border:1px solid var(--border);border-radius:8px;background:transparent;color:var(--text);font-size:13px' },
      [h('option', { value: '', text: 'Choose a driver' })].concat((dr.data || []).map(function (d) { return h('option', { value: d.id, text: d.full_name }); })));
    var day = h('input', { type: 'date', style: 'padding:9px;border:1px solid var(--border);border-radius:8px;background:transparent;color:var(--text);font-size:13px' });
    var d0 = new Date(); d0.setMinutes(d0.getMinutes() - d0.getTimezoneOffset()); day.value = d0.toISOString().slice(0, 10);
    var out = h('div', { style: 'margin-top:10px;font-size:13px;color:var(--text3)', text: 'Pick a driver and a day to see where the phone traveled.' });
    var mapDiv = h('div', { style: 'height:520px;border-radius:12px;margin-top:10px;display:none' });
    var go = h('button', { type: 'button', text: 'Show route', style: 'padding:9px 16px;border-radius:8px;border:0;background:#2563eb;color:#fff;font-weight:700;cursor:pointer' });
    go.onclick = async function () {
      if (!sel.value) { out.textContent = 'Choose a driver first.'; return; }
      out.textContent = 'Loading…';
      var a = new Date(day.value + 'T00:00:00'), b = new Date(day.value + 'T23:59:59.999');
      var r = await sb.from('location_pings').select('lat,lng,timestamp').eq('driver_id', sel.value).gte('timestamp', a.toISOString()).lte('timestamp', b.toISOString()).order('timestamp', { ascending: true }).limit(5000);
      if (r.error) { out.textContent = 'Could not load: ' + r.error.message; return; }
      var pts = r.data || [];
      if (pts.length < 2) { out.textContent = 'No route saved for that driver on that day.'; mapDiv.style.display = 'none'; return; }
      var mi = 0; for (var i = 1; i < pts.length; i++) mi += NB.miles(pts[i - 1], pts[i]);
      out.textContent = pts.length + ' points · ' + mi.toFixed(0) + ' mi · ' + when(pts[0].timestamp) + ' to ' + when(pts[pts.length - 1].timestamp) + ' (driver phone GPS)';
      mapDiv.style.display = 'block';
      await loadGoogleMapsScript();
      if (!hist.map) hist.map = new google.maps.Map(mapDiv, { center: { lat: pts[0].lat, lng: pts[0].lng }, zoom: 10, mapTypeId: 'hybrid', gestureHandling: 'greedy', streetViewControl: false, maxZoom: 21 });
      if (hist.line) hist.line.setMap(null); hist.marks.forEach(function (m) { m.setMap(null); }); hist.marks = [];
      var path = pts.map(function (p) { return { lat: p.lat, lng: p.lng }; });
      hist.line = new google.maps.Polyline({ path: path, map: hist.map, strokeColor: '#ff2d95', strokeWeight: 4, strokeOpacity: .95 });
      var bnd = new google.maps.LatLngBounds(); path.forEach(function (p) { bnd.extend(p); }); hist.map.fitBounds(bnd, 50);
      [[path[0], '#16a34a', 'Start ' + when(pts[0].timestamp)], [path[path.length - 1], '#b91c1c', 'End ' + when(pts[pts.length - 1].timestamp)]].forEach(function (m) {
        hist.marks.push(new google.maps.Marker({ position: m[0], map: hist.map, title: m[2], icon: { path: google.maps.SymbolPath.CIRCLE, scale: 9, fillColor: m[1], fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 } }));
      });
    };
    body.appendChild(h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;align-items:center' }, [sel, day, go]));
    body.appendChild(out); body.appendChild(mapDiv);
    body.appendChild(note('Route history comes from each driver\'s phone. History for the truck\'s own Motive GPS needs saving, which I can add next.'));
    hist.map = null;
    wrapPanel('History', body);
  }

  window.FLEETVIEW = { show: show, mount: mount, _tabs: TABS };
  // set up the tab bar the first time the Fleet View page opens
  var t0 = setInterval(function () { if (mount()) { paintTabs(); clearInterval(t0); } }, 500);
})();
