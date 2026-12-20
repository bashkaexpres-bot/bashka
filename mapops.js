/* Live Map extras: destination + ETA + late alert, nearby shops, right-click search,
   location search box, and breakdown alerts from drivers. Admin/dispatcher portal only.
   Needs: sb (Supabase), gMap, truckListData, truckMarkers, renderTruckList, toast, NB (nearby.js). */
(function () {
  'use strict';
  var S = {
    sel: null, dest: {}, eta: {}, kind: null, radius: 25, results: null, busy: false,
    origin: null, originLabel: '', shopMarkers: [], spotMarker: null, missing: false,
    destLoaded: false, ctxWin: null, alerts: [], alertTimer: null, form: false, err: ''
  };
  var ETA_MAX_AGE = 5 * 60 * 1000;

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
  function btn(text, on, style) {
    return h('button', { type: 'button', text: text, onclick: on,
      style: 'padding:7px 10px;border-radius:8px;border:1px solid var(--border);background:rgba(255,255,255,.06);color:var(--text);font-size:12px;font-weight:600;cursor:pointer;' + (style || '') });
  }
  function truck(id) { return (window.truckListData || []).find(function (t) { return t.id === id; }); }
  function box() { return document.getElementById('map-detail'); }

  /* ---------- destinations + ETA ---------- */
  async function loadDest() {
    try {
      var r = await sb.from('truck_destinations').select('*').eq('active', true);
      if (r.error) { S.missing = /does not exist|relation|schema cache/i.test(r.error.message || ''); S.dest = {}; return; }
      S.missing = false; S.dest = {};
      (r.data || []).forEach(function (d) { S.dest[d.vehicle_id] = d; });
      S.destLoaded = true;
    } catch (e) { S.dest = {}; }
  }
  async function computeEta(t, force) {
    var d = S.dest[t.id]; if (!d) return null;
    var cur = S.eta[t.id];
    var moved = cur ? NB.miles({ lat: cur.fromLat, lng: cur.fromLng }, t) : 99;
    if (!force && cur && Date.now() - cur.at < ETA_MAX_AGE && moved < 0.5) return cur;
    var arrived = NB.miles(t, d) < 0.3;
    var r = arrived ? { miles: 0, seconds: 0, etaMs: Date.now(), estimate: false } : await NB.route({ lat: t.lat, lng: t.lng }, { lat: d.lat, lng: d.lng });
    var arriveBy = d.arrive_by ? new Date(d.arrive_by).getTime() : null;
    var st = NB.lateStatus(r.etaMs, arriveBy);
    S.eta[t.id] = { at: Date.now(), fromLat: t.lat, fromLng: t.lng, miles: r.miles, seconds: r.seconds,
      etaMs: r.etaMs, estimate: r.estimate, arrived: arrived, late: !arrived && st.late, lateMins: st.mins, has: st.has, stale: !!t.stale };
    return S.eta[t.id];
  }
  async function tick() {
    if (!window.gMap || !window.NB) return;
    if (!S.destLoaded || Date.now() - (S.destAt || 0) > 60000) { await loadDest(); S.destAt = Date.now(); }
    var list = window.truckListData || [];
    for (var i = 0; i < list.length; i++) { if (S.dest[list[i].id]) await computeEta(list[i], false); }
    if (typeof renderTruckList === 'function') renderTruckList();
    if (S.sel && !S.form) render();
  }
  function decorateRow(row, t) {
    var e = S.eta[t.id]; if (!S.dest[t.id] || !e) return;
    var tag = h('div', { style: 'font-size:11px;font-weight:700;margin-top:2px;' });
    if (e.arrived) { tag.textContent = '✔ Arrived'; tag.style.color = '#16a34a'; }
    else if (e.late) { tag.textContent = '⚠ LATE ' + NB.fmtMin(e.lateMins); tag.style.color = '#ef4444'; }
    else { tag.textContent = '→ ETA ' + new Date(e.etaMs).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); tag.style.color = '#16a34a'; }
    var cell = row.lastChild; if (cell) cell.appendChild(tag);
    if (e.late) row.style.background = 'rgba(239,68,68,.15)';
  }

  /* ---------- nearby shops ---------- */
  function clearShops() { S.shopMarkers.forEach(function (m) { m.setMap(null); }); S.shopMarkers = []; }
  function pinShops(list) {
    clearShops();
    list.forEach(function (r, i) {
      var m = new google.maps.Marker({ position: { lat: r.lat, lng: r.lng }, map: gMap, zIndex: 500,
        label: { text: String(i + 1), color: '#fff', fontWeight: '700', fontSize: '12px' },
        icon: { path: google.maps.SymbolPath.CIRCLE, scale: 13, fillColor: '#2563eb', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 },
        title: r.name });
      m.addListener('click', function () { var el = document.getElementById('shop-' + i); if (el) el.scrollIntoView({ block: 'nearest' }); });
      S.shopMarkers.push(m);
    });
  }
  async function runSearch(kind) {
    if (!S.origin) return;
    S.kind = kind; S.busy = true; S.err = ''; S.results = null; render();
    try {
      S.results = await NB.search({ lat: S.origin.lat, lng: S.origin.lng }, kind, S.radius);
      pinShops(S.results);
      if (S.results.length) {
        var b = new google.maps.LatLngBounds(); b.extend(S.origin);
        S.results.slice(0, 5).forEach(function (r) { b.extend({ lat: r.lat, lng: r.lng }); });
        gMap.fitBounds(b, 60);
      }
    } catch (e) {
      S.err = 'Shop search is not available yet. ' + ((e && e.message) || '') + ' (Google Places may need to be switched on for the map key.)';
    }
    S.busy = false; render();
  }

  /* ---------- panel ---------- */
  function section(title) { return h('div', { style: 'font-family:var(--mono);font-size:10px;letter-spacing:1px;text-transform:uppercase;color:var(--text3);margin:10px 0 6px' , text: title }); }

  function destBlock(t) {
    var wrap = h('div');
    wrap.appendChild(section('Destination & ETA'));
    if (S.missing) { wrap.appendChild(h('div', { style: 'font-size:12px;color:#f59e0b', text: 'One-time setup needed (run tools/map-ops.sql).' })); return wrap; }
    var d = S.dest[t.id], e = S.eta[t.id];
    if (d && !S.form) {
      wrap.appendChild(h('div', { style: 'font-size:13px;font-weight:600;line-height:1.35', text: d.address }));
      if (e) {
        var line = e.arrived ? '✔ Arrived at destination' : NB.fmtDur(e.seconds) + ' · ' + e.miles.toFixed(0) + ' mi left';
        wrap.appendChild(h('div', { style: 'font-size:13px;margin-top:4px', text: line }));
        if (!e.arrived) wrap.appendChild(h('div', { style: 'font-size:13px', text: 'ETA ' + NB.fmtClock(e.etaMs) + (e.estimate ? ' (estimate)' : '') }));
        if (d.arrive_by) wrap.appendChild(h('div', { style: 'font-size:12px;color:var(--text3)', text: 'Arrive by ' + NB.fmtClock(new Date(d.arrive_by).getTime()) }));
        if (e.stale) wrap.appendChild(h('div', { style: 'font-size:12px;color:#f59e0b;margin-top:2px', text: 'Location is old, ETA may be wrong.' }));
        var tagText = e.arrived ? 'ARRIVED' : (e.late ? 'LATE by ' + NB.fmtMin(e.lateMins) : (e.has ? 'ON TIME' : 'NO ARRIVE-BY TIME'));
        var col = e.arrived ? '#16a34a' : (e.late ? '#ef4444' : (e.has ? '#16a34a' : '#6b7280'));
        wrap.appendChild(h('div', { style: 'display:inline-block;margin-top:6px;padding:3px 9px;border-radius:99px;font-size:11px;font-weight:800;color:#fff;background:' + col, text: tagText }));
      } else wrap.appendChild(h('div', { style: 'font-size:12px;color:var(--text3)', text: 'Working out the ETA…' }));
      wrap.appendChild(h('div', { style: 'display:flex;gap:6px;margin-top:8px' }, [
        btn('Edit', function () { S.form = true; render(); }),
        btn('Done / cancel', function () { endDest(t); })
      ]));
      return wrap;
    }
    var addr = h('input', { type: 'text', placeholder: 'Destination address', style: 'width:100%;box-sizing:border-box;padding:8px;border:1px solid var(--border);border-radius:8px;background:transparent;color:var(--text);font-size:13px' });
    var when = h('input', { type: 'datetime-local', style: 'width:100%;box-sizing:border-box;margin-top:6px;padding:8px;border:1px solid var(--border);border-radius:8px;background:transparent;color:var(--text);font-size:13px' });
    if (d) { addr.value = d.address; if (d.arrive_by) { var dt = new Date(d.arrive_by); dt.setMinutes(dt.getMinutes() - dt.getTimezoneOffset()); when.value = dt.toISOString().slice(0, 16); } }
    try { if (google.maps.places && google.maps.places.Autocomplete) new google.maps.places.Autocomplete(addr, { componentRestrictions: { country: 'us' } }); } catch (x) {}
    wrap.appendChild(addr);
    wrap.appendChild(h('div', { style: 'font-size:11px;color:var(--text3);margin-top:6px', text: 'Arrive by (optional)' }));
    wrap.appendChild(when);
    var msg = h('div', { style: 'font-size:12px;color:#ef4444;margin-top:4px' });
    var go = btn(d ? 'Save' : 'Start tracking', async function () {
      if (!addr.value.trim()) { msg.textContent = 'Type an address first.'; return; }
      go.disabled = true; msg.textContent = '';
      try {
        var g = await NB.geocode(addr.value.trim());
        var ab = when.value ? new Date(when.value).toISOString() : null;
        await saveDest(t, g, ab);
      } catch (er) { msg.textContent = (er && er.message) || 'Could not save'; go.disabled = false; }
    }, 'background:#2563eb;border-color:#2563eb;color:#fff;margin-top:8px;width:100%');
    wrap.appendChild(go); wrap.appendChild(msg);
    if (S.form) wrap.appendChild(btn('Cancel', function () { S.form = false; render(); }, 'margin-top:6px;width:100%'));
    return wrap;
  }
  async function saveDest(t, g, arriveBy) {
    await sb.from('truck_destinations').update({ active: false }).eq('vehicle_id', t.id).eq('active', true);
    var r = await sb.from('truck_destinations').insert({ vehicle_id: t.id, address: g.address, lat: g.lat, lng: g.lng, arrive_by: arriveBy, active: true }).select().single();
    if (r.error) throw new Error(r.error.message);
    if (typeof logActivity === 'function') { try { logActivity('Map destination set', 'Truck ' + t.code + ' → ' + g.address); } catch (x) {} }
    S.dest[t.id] = r.data; delete S.eta[t.id]; S.form = false; render();
    await computeEta(t, true); renderTruckList(); render();
    toast('Tracking truck ' + t.code);
  }
  async function endDest(t) {
    await sb.from('truck_destinations').update({ active: false }).eq('vehicle_id', t.id).eq('active', true);
    delete S.dest[t.id]; delete S.eta[t.id]; S.form = false; renderTruckList(); render();
  }

  function shopsBlock() {
    var wrap = h('div');
    wrap.appendChild(section(S.originLabel ? 'Find help near ' + S.originLabel : 'Find help nearby'));
    var row = h('div', { style: 'display:flex;flex-wrap:wrap;gap:5px' });
    NB.KINDS.forEach(function (k) {
      row.appendChild(btn(k.icon + ' ' + k.label, function () { runSearch(k); }, S.kind && S.kind.id === k.id ? 'background:#2563eb;border-color:#2563eb;color:#fff' : ''));
    });
    wrap.appendChild(row);
    var sel = h('select', { style: 'margin-top:6px;padding:6px;border-radius:8px;border:1px solid var(--border);background:transparent;color:var(--text);font-size:12px' },
      NB.RADII.map(function (r) { var o = h('option', { value: String(r), text: 'Within ' + r + ' miles' }); if (r === S.radius) o.selected = true; return o; }));
    sel.onchange = function () { S.radius = +sel.value; if (S.kind) runSearch(S.kind); };
    wrap.appendChild(sel);
    if (S.busy) wrap.appendChild(h('div', { style: 'font-size:12px;color:var(--text3);margin-top:8px', text: 'Searching…' }));
    if (S.err) wrap.appendChild(h('div', { style: 'font-size:12px;color:#ef4444;margin-top:8px', text: S.err }));
    if (S.results) {
      if (!S.results.length) wrap.appendChild(h('div', { style: 'font-size:12px;color:var(--text3);margin-top:8px', text: 'Nothing found within ' + S.radius + ' miles. Try a bigger distance.' }));
      S.results.forEach(function (r, i) {
        var card = h('div', { id: 'shop-' + i, style: 'margin-top:8px;padding:8px;border:1px solid var(--border);border-radius:8px;font-size:12px;line-height:1.4' });
        card.appendChild(h('div', { style: 'font-weight:700;font-size:13px', text: (i + 1) + '. ' + r.name }));
        card.appendChild(h('div', { style: 'color:var(--text3)', text: r.address || '' }));
        var meta = r.dist.toFixed(1) + ' mi' + (r.open === true ? ' · Open now' : (r.open === false ? ' · Closed now' : '')) + (r.rating ? ' · ★ ' + r.rating : '');
        card.appendChild(h('div', { text: meta, style: 'margin-top:2px;' + (r.open === false ? 'color:#ef4444' : '') }));
        var acts = h('div', { style: 'display:flex;gap:6px;margin-top:6px' });
        var tel = NB.telHref(r.phone);
        if (tel) acts.appendChild(h('a', { href: tel, text: '📞 ' + r.phone, style: 'padding:6px 9px;border-radius:8px;background:#16a34a;color:#fff;font-weight:700;text-decoration:none' }));
        else acts.appendChild(h('span', { text: 'No phone listed', style: 'color:var(--text3);padding:6px 0' }));
        acts.appendChild(h('a', { href: NB.dirUrl(r, S.origin), target: '_blank', rel: 'noopener', text: 'Directions', style: 'padding:6px 9px;border-radius:8px;border:1px solid var(--border);color:var(--text);font-weight:700;text-decoration:none' }));
        card.appendChild(acts);
        wrap.appendChild(card);
      });
      if (S.results.length) wrap.appendChild(h('div', { style: 'font-size:11px;color:var(--text3);margin-top:8px', text: 'Google listings. Call first to confirm they work on semi trucks.' }));
    }
    return wrap;
  }

  function render() {
    var el = box(); if (!el) return;
    el.textContent = '';
    var t = S.sel ? truck(S.sel) : null;
    if (!t && !S.origin) { el.style.display = 'none'; return; }
    el.style.display = 'block';
    if (S.sel !== S._shown) { S._shown = S.sel; var sd = document.getElementById('map-side'); if (sd && sd.style.display === 'none' && window.toggleMapSide) toggleMapSide(false); }
    var head = h('div', { style: 'display:flex;justify-content:space-between;align-items:center' });
    head.appendChild(h('b', { style: 'font-size:16px', text: t ? 'Truck ' + t.code : 'Selected spot' }));
    head.appendChild(btn('✕', close, 'padding:3px 8px'));
    el.appendChild(head);
    if (t) {
      el.appendChild(h('div', { style: 'font-size:12px;color:var(--text3)', text: (t.stale ? 'Stale · ' : '') + 'last seen ' + t.ago }));
      el.appendChild(destBlock(t));
    }
    el.appendChild(shopsBlock());
  }
  function close() { S.sel = null; S.origin = null; S.results = null; S.kind = null; S.form = false; clearShops(); if (S.spotMarker) { S.spotMarker.setMap(null); S.spotMarker = null; } render(); }

  async function select(id) {
    var t = truck(id); if (!t) return;
    var changed = S.sel !== id;
    S.sel = id; S.origin = { lat: t.lat, lng: t.lng }; S.originLabel = 'truck ' + t.code;
    if (changed) { S.results = null; S.kind = null; S.form = false; S.err = ''; clearShops(); }
    render();
    if (!S.destLoaded) { await loadDest(); S.destLoaded = true; }
    if (S.dest[id]) { await computeEta(t, false); renderTruckList(); }
    render();
  }
  function selectSpot(latLng, label) {
    S.sel = null; S.origin = { lat: latLng.lat(), lng: latLng.lng() }; S.originLabel = label || 'this spot';
    S.results = null; S.kind = null; S.err = ''; clearShops();
    if (S.spotMarker) S.spotMarker.setMap(null);
    S.spotMarker = new google.maps.Marker({ position: latLng, map: gMap, zIndex: 400, title: 'Selected spot' });
    render();
  }

  /* ---------- map controls ---------- */
  var inited = false;
  function init() {
    if (inited || !window.gMap) return; inited = true;
    // location search box
    var wrap = h('div', { style: 'margin:10px 0 0 10px;display:flex;gap:4px' });
    var inp = h('input', { type: 'search', placeholder: 'Search a place or address', style: 'width:230px;padding:8px 10px;border:1px solid #9ca3af;border-radius:8px;font-size:13px;background:#fff;color:#111' });
    try { if (google.maps.places && google.maps.places.Autocomplete) new google.maps.places.Autocomplete(inp, { componentRestrictions: { country: 'us' } }); } catch (x) {}
    var go = async function () {
      if (!inp.value.trim()) return;
      try { var g = await NB.geocode(inp.value.trim()); var ll = new google.maps.LatLng(g.lat, g.lng); gMap.panTo(ll); gMap.setZoom(15); selectSpot(ll, g.address.split(',')[0]); }
      catch (e) { toast((e && e.message) || 'Not found', 'error'); }
    };
    inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); setTimeout(go, 60); } });
    wrap.appendChild(inp); wrap.appendChild(h('button', { type: 'button', text: 'Go', onclick: go, style: 'padding:8px 12px;border-radius:8px;border:1px solid #9ca3af;background:#fff;color:#111;font-weight:700;cursor:pointer' }));
    gMap.controls[google.maps.ControlPosition.TOP_LEFT].push(wrap);
    // right-click menu
    gMap.addListener('rightclick', function (ev) {
      if (S.ctxWin) S.ctxWin.close();
      var c = h('div', { style: 'color:#111;font-family:Arial,sans-serif;font-size:13px;max-width:220px' });
      c.appendChild(h('div', { style: 'font-weight:700;margin-bottom:6px', text: 'Search nearby here' }));
      var rw = h('div', { style: 'display:flex;flex-wrap:wrap;gap:4px' });
      NB.KINDS.forEach(function (k) {
        rw.appendChild(h('button', { type: 'button', text: k.icon + ' ' + k.label, style: 'padding:5px 7px;border:1px solid #9ca3af;border-radius:6px;background:#f3f4f6;color:#111;font-size:12px;cursor:pointer',
          onclick: function () { S.ctxWin.close(); selectSpot(ev.latLng, 'this spot'); runSearch(k); } }));
      });
      c.appendChild(rw);
      S.ctxWin = new google.maps.InfoWindow({ content: c, position: ev.latLng });
      S.ctxWin.open(gMap);
    });
  }

  /* ---------- breakdown alerts (from drivers) ---------- */
  function ago(iso) { var m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 60 ? m + ' min ago' : Math.floor(m / 60) + ' h ago'; }
  function renderAlerts() {
    var bar = document.getElementById('bd-bar');
    if (!bar) {
      bar = h('div', { id: 'bd-bar', style: 'position:fixed;top:0;left:0;right:0;z-index:9999;display:none;background:#b91c1c;color:#fff;font-size:14px;font-weight:600;box-shadow:0 2px 10px rgba(0,0,0,.4)' });
      document.body.appendChild(bar);
    }
    bar.textContent = '';
    if (!S.alerts.length) { bar.style.display = 'none'; return; }
    bar.style.display = 'block';
    S.alerts.forEach(function (a) {
      var row = h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 14px;border-bottom:1px solid rgba(255,255,255,.25)' });
      row.appendChild(h('span', { text: '🆘 Truck ' + (a.truck_code || '?') + ' broke down · ' + (a.driver_name || 'Driver') + ' · ' + ago(a.created_at) + (a.note ? ' · "' + a.note + '"' : ''), style: 'flex:1;min-width:200px' }));
      if (a.lat != null) row.appendChild(btn('Show on map', function () { openMapFor(a); }, 'background:#fff;color:#b91c1c;border-color:#fff'));
      row.appendChild(btn('Resolved', async function () {
        await sb.from('breakdown_alerts').update({ status: 'resolved', resolved_at: new Date().toISOString() }).eq('id', a.id);
        pollAlerts();
      }, 'background:transparent;color:#fff;border-color:#fff'));
      bar.appendChild(row);
    });
  }
  function openMapFor(a) {
    var navBtn = document.querySelector("[onclick*=\"showDash('map'\"]");
    if (navBtn) navBtn.click();
    var tries = 0;
    var wait = setInterval(function () {
      tries++;
      if (window.gMap) {
        clearInterval(wait);
        var ll = new google.maps.LatLng(a.lat, a.lng);
        gMap.panTo(ll); gMap.setZoom(14);
        selectSpot(ll, 'truck ' + (a.truck_code || 'breakdown'));
      } else if (tries > 40) clearInterval(wait);
    }, 250);
  }
  var seen = {};
  async function pollAlerts() {
    try {
      var r = await sb.from('breakdown_alerts').select('*').eq('status', 'open').order('created_at', { ascending: false }).limit(10);
      if (r.error) return;
      S.alerts = r.data || [];
      S.alerts.forEach(function (a) { if (!seen[a.id]) { seen[a.id] = 1; if (seen.__init) { toast('🆘 Truck ' + (a.truck_code || '') + ' broke down'); } } });
      seen.__init = 1;
      renderAlerts();
    } catch (e) {}
  }
  function startAlerts() { if (S.alertTimer) return; pollAlerts(); S.alertTimer = setInterval(pollAlerts, 30000); }

  window.MAPOPS = { init: init, select: select, tick: tick, decorateRow: decorateRow, startAlerts: startAlerts, _S: S };
})();
