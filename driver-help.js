/* Driver Portal: "Need help" (nearby tire shop, mechanic, towing...) and "Truck broke down".
   Needs: sb, driverRecord, myLat, myLng (from driver-app.html) and NB (nearby.js). */
(function () {
  'use strict';
  var KEY = 'AIzaSyAjAFQFOs7IDsLWZm-WOAvUZ_qnbXUo90U';
  var D = { open: false, kind: null, radius: 25, results: null, busy: false, err: '', sent: false, sending: false, loaded: null };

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
  function loadMaps() {
    if (window.google && window.google.maps) return Promise.resolve();
    if (D.loaded) return D.loaded;
    D.loaded = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = 'https://maps.googleapis.com/maps/api/js?key=' + KEY + '&libraries=places';
      s.async = true; s.onload = res; s.onerror = function () { rej(new Error('Could not load maps')); };
      document.head.appendChild(s);
    });
    return D.loaded;
  }
  function where() {
    return new Promise(function (resolve, reject) {
      if (typeof myLat === 'number' && typeof myLng === 'number' && myLat && myLng) return resolve({ lat: myLat, lng: myLng });
      if (!navigator.geolocation) return reject(new Error('Location is turned off. Turn it on for this app.'));
      navigator.geolocation.getCurrentPosition(function (p) { resolve({ lat: p.coords.latitude, lng: p.coords.longitude }); },
        function () { reject(new Error('Could not get your location. Turn location on for this app.')); },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
    });
  }

  async function run(kind) {
    D.kind = kind; D.busy = true; D.err = ''; D.results = null; render();
    try {
      var me = await where();
      await loadMaps();
      D.me = me;
      D.results = await NB.search(me, kind, D.radius);
    } catch (e) { D.err = (e && e.message) || 'Search failed'; }
    D.busy = false; render();
  }

  async function sendBreakdown(note) {
    if (D.sending) return; D.sending = true; render();
    try {
      var me = await where();
      var code = null;
      try {
        var v = await sb.from('vehicles').select('vehicle_code,unit_number').eq('assigned_driver', driverRecord.id).maybeSingle();
        if (v.data) code = v.data.unit_number || v.data.vehicle_code;
      } catch (x) {}
      var r = await sb.from('breakdown_alerts').insert({
        driver_id: driverRecord.id, driver_name: driverRecord.full_name || null, truck_code: code,
        lat: me.lat, lng: me.lng, note: note || null
      });
      if (r.error) throw new Error(/does not exist|relation|schema cache/i.test(r.error.message) ? 'Breakdown alerts are not set up yet. Call dispatch.' : r.error.message);
      D.sent = true;
      run(NB.KINDS.filter(function (k) { return k.id === 'tow'; })[0] || NB.KINDS[0]); // show towing first
    } catch (e) { D.err = (e && e.message) || 'Could not send'; }
    D.sending = false; render();
  }

  function overlay() {
    var o = document.getElementById('help-overlay');
    if (!o) {
      o = h('div', { id: 'help-overlay', style: 'position:fixed;inset:0;z-index:10000;background:var(--bg,#080b10);color:var(--text,#E8EDF8);overflow-y:auto;display:none;padding:16px 16px 40px;font-family:inherit' });
      document.body.appendChild(o);
    }
    return o;
  }
  function btnStyle(on) {
    return 'padding:14px 10px;border-radius:12px;border:1px solid var(--border,#26304a);font-size:15px;font-weight:700;cursor:pointer;' +
      (on ? 'background:#2563eb;color:#fff;border-color:#2563eb;' : 'background:var(--surface,#111620);color:var(--text,#E8EDF8);');
  }
  function render() {
    var o = overlay();
    if (!D.open) { o.style.display = 'none'; return; }
    o.style.display = 'block'; o.textContent = '';
    var top = h('div', { style: 'display:flex;justify-content:space-between;align-items:center;margin-bottom:12px' });
    top.appendChild(h('div', { style: 'font-size:22px;font-weight:800', text: 'Need help' }));
    top.appendChild(h('button', { type: 'button', text: 'Close', onclick: function () { D.open = false; render(); }, style: btnStyle(false) + 'padding:8px 14px' }));
    o.appendChild(top);

    if (D.sent) {
      o.appendChild(h('div', { style: 'background:#14532d;border-radius:12px;padding:12px 14px;font-weight:700;margin-bottom:12px;line-height:1.4', text: '✔ Dispatch has been alerted with your location. Stay safe. Towing shops near you are below.' }));
    } else {
      var bd = h('div', { style: 'background:#7f1d1d;border-radius:12px;padding:12px;margin-bottom:14px' });
      bd.appendChild(h('div', { style: 'font-weight:800;font-size:16px;margin-bottom:6px', text: '🆘 Truck broke down?' }));
      var note = h('textarea', { placeholder: 'What happened? (optional)', style: 'width:100%;box-sizing:border-box;min-height:56px;border-radius:8px;border:1px solid #fca5a5;background:#fff;color:#111;padding:8px;font-size:14px' });
      bd.appendChild(note);
      bd.appendChild(h('button', { type: 'button', text: D.sending ? 'Sending…' : 'Send breakdown alert to dispatch', onclick: function () { sendBreakdown(note.value.trim()); },
        style: 'width:100%;margin-top:8px;padding:14px;border-radius:10px;border:0;background:#ef4444;color:#fff;font-size:16px;font-weight:800' }));
      o.appendChild(bd);
    }

    o.appendChild(h('div', { style: 'font-size:12px;letter-spacing:1px;text-transform:uppercase;color:var(--text3,#5A6485);margin:4px 0 8px', text: 'Find near me' }));
    var grid = h('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:8px' });
    NB.KINDS.forEach(function (k) {
      grid.appendChild(h('button', { type: 'button', text: k.icon + ' ' + k.label, onclick: function () { run(k); }, style: btnStyle(D.kind && D.kind.id === k.id) }));
    });
    o.appendChild(grid);
    var sel = h('select', { style: 'margin-top:10px;padding:10px;border-radius:10px;border:1px solid var(--border,#26304a);background:var(--surface,#111620);color:var(--text,#E8EDF8);font-size:14px' },
      NB.RADII.map(function (r) { var op = h('option', { value: String(r), text: 'Within ' + r + ' miles' }); if (r === D.radius) op.selected = true; return op; }));
    sel.onchange = function () { D.radius = +sel.value; if (D.kind) run(D.kind); };
    o.appendChild(sel);

    if (D.busy) o.appendChild(h('div', { style: 'margin-top:12px;color:var(--text2,#8B96B8)', text: 'Searching near you…' }));
    if (D.err) o.appendChild(h('div', { style: 'margin-top:12px;color:#f87171;font-weight:600;line-height:1.4', text: D.err }));
    if (D.results) {
      if (!D.results.length) o.appendChild(h('div', { style: 'margin-top:12px;color:var(--text2,#8B96B8)', text: 'Nothing found within ' + D.radius + ' miles. Try a bigger distance or call dispatch.' }));
      D.results.forEach(function (r, i) {
        var c = h('div', { style: 'margin-top:10px;padding:12px;border-radius:12px;background:var(--surface,#111620);border:1px solid var(--border,#26304a)' });
        c.appendChild(h('div', { style: 'font-weight:800;font-size:16px', text: (i + 1) + '. ' + r.name }));
        c.appendChild(h('div', { style: 'font-size:13px;color:var(--text2,#8B96B8);margin-top:2px', text: r.address || '' }));
        c.appendChild(h('div', { style: 'font-size:13px;margin-top:4px;' + (r.open === false ? 'color:#f87171' : ''), text: r.dist.toFixed(1) + ' mi' + (r.open === true ? ' · Open now' : (r.open === false ? ' · Closed now' : '')) + (r.rating ? ' · ★ ' + r.rating : '') }));
        var acts = h('div', { style: 'display:flex;gap:8px;margin-top:8px' });
        var tel = NB.telHref(r.phone);
        if (tel) acts.appendChild(h('a', { href: tel, text: '📞 Call', style: 'flex:1;text-align:center;padding:12px;border-radius:10px;background:#16a34a;color:#fff;font-weight:800;text-decoration:none' }));
        acts.appendChild(h('a', { href: NB.dirUrl(r, D.me), target: '_blank', rel: 'noopener', text: '🧭 Directions', style: 'flex:1;text-align:center;padding:12px;border-radius:10px;background:#2563eb;color:#fff;font-weight:800;text-decoration:none' }));
        c.appendChild(acts);
        o.appendChild(c);
      });
      if (D.results.length) o.appendChild(h('div', { style: 'font-size:12px;color:var(--text3,#5A6485);margin-top:12px', text: 'Google listings. Call first to confirm they work on trucks like yours.' }));
    }
  }

  function addButton() {
    if (document.getElementById('help-fab')) return;
    var b = h('button', { id: 'help-fab', type: 'button', text: '🆘 Help', onclick: function () { D.open = true; D.sent = false; D.err = ''; render(); },
      style: 'position:fixed;right:14px;bottom:96px;z-index:900;padding:12px 16px;border-radius:99px;border:2px solid #fff;background:#ef4444;color:#fff;font-size:15px;font-weight:800;box-shadow:0 4px 14px rgba(0,0,0,.5);display:none' });
    document.body.appendChild(b);
    // only show once the driver is signed in and the app is visible
    setInterval(function () {
      var app = document.getElementById('app');
      b.style.display = (app && app.style.display !== 'none' && typeof driverRecord !== 'undefined' && driverRecord) ? 'block' : 'none';
    }, 1000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addButton); else addButton();
  window.DRVHELP = { open: function () { D.open = true; render(); } };
})();
