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
      b.style.color = on ? '#3b82f6' : 'var(--text2)';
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
    body.appendChild(note('Trailer locations are not on the map yet. No trackers are installed in the trailers.'));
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

  /* ---------- History (Motive truck GPS: drives, stops, playback) ---------- */
  var LIMIT = 70;
  var field = 'padding:9px;border:1px solid var(--border);border-radius:8px;background:transparent;color:var(--text);font-size:13px';
  function dur(m) { m = Math.round(m); return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm'; }
  function clock(iso) { return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }); }
  function today() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date()); }
  function button(text, fn, main) { return h('button', { type: 'button', text: text, onclick: fn, style: main ? 'padding:9px 16px;border-radius:8px;border:0;background:#2563eb;color:#fff;font-weight:700;cursor:pointer' : field + ';cursor:pointer' }); }
  function dot(pos, color, scale, label, title) {
    var m = new google.maps.Marker({ position: pos, map: hist.map, title: title, label: label ? { text: label, color: '#fff', fontSize: '11px', fontWeight: '700' } : null,
      icon: { path: google.maps.SymbolPath.CIRCLE, scale: scale, fillColor: color, fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 } });
    hist.marks.push(m); return m;
  }
  function csv(data, unit, date) {
    var q = function (v) { v = String(v == null ? '' : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    var lines = [['Truck', 'Date', 'Type', 'From', 'To', 'Minutes', 'Miles', 'Top mph', 'Place']].concat(data.events.map(function (e) {
      return [unit, date, e.type, clock(e.from), clock(e.to), Math.round(e.mins), e.miles == null ? '' : e.miles.toFixed(1), e.top || '', e.place || data.points[e.b].place || ''];
    })).map(function (r) { return r.map(q).join(','); });
    var a = h('a', { href: URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/csv' })), download: 'truck-' + unit + '-' + date + '.csv' });
    document.body.appendChild(a); a.click(); a.remove();
  }
  async function vHistory() {
    var tr = await sb.from('vehicles').select('id,unit_number').order('unit_number');
    var sel = h('select', { style: field }, [h('option', { value: '', text: 'Choose a truck' })].concat((tr.data || []).map(function (v) { return h('option', { value: v.id, text: 'Truck ' + v.unit_number }); })));
    var day = h('input', { type: 'date', style: field, value: today(), max: today() });
    day.value = today();
    var out = h('div', { style: 'margin-top:10px;font-size:13px;color:var(--text3)', text: 'Pick a truck and a day.' });
    var cards = h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-top:10px' });
    var list = h('div', { style: 'flex:1 1 260px;max-height:520px;overflow-y:auto' });
    var mapDiv = h('div', { style: 'flex:3 1 340px;height:520px;border-radius:12px' });
    var split = h('div', { style: 'display:none;flex-wrap:wrap;gap:10px;margin-top:10px' }, [list, mapDiv]);
    var slider = h('input', { type: 'range', min: '0', max: '0', value: '0', style: 'flex:1;min-width:160px' });
    var readout = h('div', { style: 'font-size:13px;min-width:200px;color:var(--text)' });
    var playBtn = button('▶ Play', function () { playing() ? stop() : play(); });
    var bar2 = h('div', { style: 'display:none;flex-wrap:wrap;gap:8px;align-items:center;margin-top:10px' }, [playBtn, slider, readout]);
    var data = null, truckMark = null, timer = null, seq = 0;
    function playing() { return timer !== null; }
    function stop() { clearInterval(timer); timer = null; playBtn.textContent = '▶ Play'; }
    function at(i) {
      var p = data.points[i]; if (!p) return;
      slider.value = i; truckMark.setPosition({ lat: p.lat, lng: p.lng });
      readout.textContent = clock(p.t) + (p.speed == null ? '' : ' · ' + Math.round(p.speed) + ' mph') + (p.place ? ' · ' + p.place : '');
    }
    function play() {
      if (+slider.value >= data.points.length - 1) at(0);
      playBtn.textContent = '❚❚ Pause';
      var step = Math.max(1, Math.round(data.points.length / 300));
      timer = setInterval(function () {
        var i = Math.min(+slider.value + step, data.points.length - 1);
        if (!slider.isConnected) return stop();
        at(i); if (i === data.points.length - 1) stop();
      }, 100);
    }
    slider.oninput = function () { stop(); at(+slider.value); };
    function focus(e) {
      var b = new google.maps.LatLngBounds();
      data.points.slice(e.a, e.b + 1).forEach(function (p) { b.extend({ lat: p.lat, lng: p.lng }); });
      stop(); at(e.a);
      if (e.type === 'stop') { hist.map.setCenter({ lat: e.lat, lng: e.lng }); hist.map.setZoom(17); } else hist.map.fitBounds(b, 50);
    }
    async function load() {
      var mine = ++seq; stop(); data = null;
      cards.textContent = ''; list.textContent = ''; split.style.display = 'none'; bar2.style.display = 'none';
      if (!sel.value) { out.textContent = 'Choose a truck first.'; return; }
      out.textContent = 'Loading from Motive…';
      var j;
      try {
        var s = await sb.auth.getSession();
        var r = await fetch('/api/truck-history?vehicle_id=' + encodeURIComponent(sel.value) + '&date=' + day.value, { headers: { Authorization: 'Bearer ' + s.data.session.access_token } });
        j = await r.json().catch(function () { return {}; });
        if (!r.ok) throw new Error(j.message || j.error || ('Error ' + r.status));
      } catch (e) { if (mine === seq) out.textContent = 'Could not load: ' + e.message; return; }
      if (mine !== seq) return;
      data = HISTORY.analyze(j.points || [], LIMIT);
      if (data.points.length < 2) { out.textContent = 'Motive has no route for that truck on that day.'; return; }
      var T = data.totals, unit = j.unit;
      out.textContent = 'Truck ' + unit + ' · ' + j.source + ' · ' + data.points.length + ' GPS points (Central time)';
      [['Miles', T.miles.toFixed(0)], ['Driving', dur(T.driveMins)], ['Stopped', dur(T.stopMins)], ['Stops', T.stops], ['Top speed', T.top ? T.top + ' mph' : '—'], ['Points over ' + LIMIT, T.overLimit]].forEach(function (c) {
        cards.appendChild(h('div', { style: 'padding:8px 14px;border:1px solid var(--border);border-radius:10px;min-width:90px' }, [h('div', { text: c[0], style: 'font-size:11px;color:var(--text3);text-transform:uppercase' }), h('div', { text: String(c[1]), style: 'font-size:18px;font-weight:800;color:var(--text)' })]));
      });
      cards.appendChild(button('Download CSV', function () { csv(data, unit, day.value); }));
      var n = 0;
      data.events.forEach(function (e) {
        if (e.type === 'stop') e.n = ++n;
        var title = e.type === 'stop' ? 'Stop ' + e.n + ' · ' + dur(e.mins) : e.type === 'drive' ? 'Drove ' + e.miles.toFixed(1) + ' mi · ' + dur(e.mins) : 'No signal · ' + dur(e.mins);
        var color = e.type === 'stop' ? (e.mins >= 60 ? '#b91c1c' : '#d97706') : e.type === 'drive' ? '#16a34a' : '#6b7280';
        var place = e.type === 'stop' ? e.place : e.type === 'drive' ? 'Top ' + e.top + ' mph' : '';
        list.appendChild(h('div', { style: 'padding:10px;border-left:4px solid ' + color + ';border-bottom:1px solid var(--border);cursor:pointer', onclick: function () { focus(e); } }, [
          h('div', { text: title, style: 'font-weight:700;color:var(--text);font-size:13px' }),
          h('div', { text: clock(e.from) + ' – ' + clock(e.to), style: 'font-size:12px;color:var(--text3)' }),
          place ? h('div', { text: place, style: 'font-size:12px;color:var(--text3)' }) : null]));
      });
      split.style.display = 'flex'; bar2.style.display = 'flex';
      await loadGoogleMapsScript();
      if (mine !== seq) return;
      if (!hist.map) hist.map = new google.maps.Map(mapDiv, { center: data.points[0], zoom: 10, mapTypeId: 'hybrid', gestureHandling: 'greedy', streetViewControl: false, maxZoom: 21 });
      if (hist.line) hist.line.setMap(null); hist.marks.forEach(function (m) { m.setMap(null); }); hist.marks = [];
      var path = data.points.map(function (p) { return { lat: p.lat, lng: p.lng }; });
      hist.line = new google.maps.Polyline({ path: path, map: hist.map, strokeColor: '#ff2d95', strokeWeight: 4, strokeOpacity: .95,
        icons: [{ icon: { path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW, scale: 2.5, strokeColor: '#fff' }, offset: '40px', repeat: '110px' }] });
      var bnd = new google.maps.LatLngBounds(); path.forEach(function (p) { bnd.extend(p); }); hist.map.fitBounds(bnd, 50);
      dot(path[0], '#16a34a', 8, null, 'Start ' + clock(data.points[0].t));
      dot(path[path.length - 1], '#111827', 8, null, 'Last ' + clock(data.points[data.points.length - 1].t));
      data.events.forEach(function (e) {
        if (e.type === 'stop') dot({ lat: e.lat, lng: e.lng }, e.mins >= 60 ? '#b91c1c' : '#d97706', 11, String(e.n), 'Stop ' + e.n + ' · ' + dur(e.mins)).addListener('click', function () { focus(e); });
      });
      truckMark = dot(path[0], '#2563eb', 9, null, 'Truck');
      slider.max = data.points.length - 1; at(0);
    }
    function move(n) { var d = new Date(day.value + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); var v = d.toISOString().slice(0, 10); if (v <= today()) { day.value = v; load(); } }
    sel.onchange = load; day.onchange = load;
    var body = h('div', { style: 'padding:12px' }, [
      h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;align-items:center' }, [sel, button('‹', function () { move(-1); }), day, button('›', function () { move(1); }), button('Show history', load, true)]),
      out, cards, split, bar2]);
    hist.map = null;
    wrapPanel('History', body);
  }

  window.FLEETVIEW = { show: show, mount: mount, _tabs: TABS };
  // set up the tab bar the first time the Fleet View page opens
  var t0 = setInterval(function () { if (mount()) { paintTabs(); clearInterval(t0); } }, 500);
})();
