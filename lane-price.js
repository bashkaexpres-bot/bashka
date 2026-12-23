/* Lane price screen (admins only): two addresses in, miles from Google, price range out.
   Rules live in lane-core.js. Nothing is saved to the database; the rates you change are kept in this browser only. */
(function () {
  'use strict';
  var LC = window.LaneCore;
  var KEY = 'lane_rates_v1';
  var S = { type: 'box', from: '', to: '', busy: false, res: null, err: null, cfg: null, showRates: false };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var usd = function (n) { return '$' + (+n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };

  function loadCfg() {
    try { var raw = localStorage.getItem(KEY); S.cfg = LC.clean(raw ? JSON.parse(raw) : null); }
    catch (e) { S.cfg = LC.clean(null); }
  }
  function saveCfg() { try { localStorage.setItem(KEY, JSON.stringify(S.cfg)); } catch (e) { /* private mode: ignore */ } }

  function css() {
    if ($('lane-style')) return;
    var s = document.createElement('style'); s.id = 'lane-style';
    s.textContent = '.ln-box{border:1px solid var(--border);border-radius:12px;padding:16px;margin-bottom:14px;max-width:720px}.ln-row{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px}.ln-row label{display:block;font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:.04em;margin-bottom:4px}.ln-in{width:100%;padding:11px;border:1px solid var(--border);border-radius:8px;background:transparent;color:var(--text);font-size:15px;box-sizing:border-box}.ln-col{flex:1;min-width:220px}.ln-seg{display:flex;gap:6px}.ln-seg button{flex:1;padding:11px;border-radius:8px;border:1px solid var(--border);background:transparent;color:var(--text2);font-weight:600;cursor:pointer;font-size:14px}.ln-seg button.on{background:var(--accent,#d95f2a);color:#fff;border-color:transparent}.ln-big{font-size:34px;font-weight:800;line-height:1.1}.ln-sub{font-size:12px;color:var(--text3)}.ln-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:12px 0}.ln-cell{border:1px solid var(--border);border-radius:10px;padding:10px;text-align:center}.ln-cell b{display:block;font-size:18px}.ln-cell span{font-size:11px;color:var(--text3);text-transform:uppercase}.ln-ours{border-color:#2f9e5f;background:rgba(47,158,95,.10)}.ln-tbl{width:100%;border-collapse:collapse;font-size:14px}.ln-tbl td{padding:6px 0;border-bottom:1px solid var(--border)}.ln-tbl td:last-child{text-align:right;white-space:nowrap}.ln-warn{background:rgba(232,160,32,.15);border:1px solid #e8a020;border-radius:8px;padding:9px 11px;font-size:13px;margin:10px 0}.ln-err{background:rgba(214,69,69,.12);border:1px solid #d64545;border-radius:8px;padding:9px 11px;font-size:13px;margin:10px 0}.ln-num{width:90px;padding:6px;border:1px solid var(--border);border-radius:6px;background:transparent;color:var(--text);text-align:right}@media(max-width:520px){.ln-grid{grid-template-columns:1fr}}';
    document.head.appendChild(s);
  }

  function rateRows() {
    var c = S.cfg, h = '';
    ['box', 'semi'].forEach(function (k) {
      var t = c[k];
      h += '<tr><td>' + esc(t.label) + '</td><td>$<input class="ln-num" id="ln-' + k + '-base" value="' + t.base + '"> start</td><td>$<input class="ln-num" id="ln-' + k + '-pm" value="' + t.perMile + '"> /mile</td><td><input class="ln-num" id="ln-' + k + '-fsc" value="' + Math.round(t.fsc * 100) + '">% fuel</td></tr>';
    });
    return '<table class="ln-tbl">' + h + '</table>' +
      '<div class="ln-row" style="margin-top:10px"><div>Discount off market: <input class="ln-num" id="ln-disc" value="' + Math.round(c.discount * 1000) / 10 + '">%</div><div>Range around market: <input class="ln-num" id="ln-band" value="' + Math.round(c.band * 1000) / 10 + '">%</div></div>' +
      '<button class="action-btn action-btn-sm" onclick="LANE.saveRates()">Save rates</button> <button class="action-btn-neutral action-btn-sm" onclick="LANE.resetRates()">Back to starting rates</button>' +
      '<div class="ln-sub" style="margin-top:8px">Starting rates were fitted to the 8 on-demand runs already billed. Saved on this computer only.</div>';
  }

  function result() {
    var r = S.res; if (!r) return '';
    var h = '<div class="ln-box"><div class="ln-sub">' + esc(r.fromAddr) + ' to ' + esc(r.toAddr) + '</div>';
    h += '<div class="ln-big">' + usd(r.p.total) + '</div><div class="ln-sub">what to bill (price + fuel surcharge) for the ' + esc(r.p.label) + '</div>';
    if (r.estimate) h += '<div class="ln-warn">Google could not give driving miles, so this is a straight-line estimate. Check the miles before you quote.</div>';
    h += '<div class="ln-grid"><div class="ln-cell"><span>Market low</span><b>' + usd(r.p.low) + '</b></div><div class="ln-cell"><span>Market</span><b>' + usd(r.p.market) + '</b></div><div class="ln-cell"><span>Market high</span><b>' + usd(r.p.high) + '</b></div></div>';
    h += '<table class="ln-tbl"><tr><td>Driving miles (one way)</td><td>' + r.p.miles.toLocaleString('en-US', { maximumFractionDigits: 1 }) + ' mi</td></tr>' +
      '<tr><td>Your price (' + Math.round(r.p.discountPct * 1000) / 10 + '% under market)</td><td>' + usd(r.p.yourPrice) + '</td></tr>' +
      '<tr><td>Fuel surcharge (' + Math.round(r.p.fscPct * 100) + '%)</td><td>' + usd(r.p.fsc) + '</td></tr>' +
      '<tr><td><b>Total to bill</b></td><td><b>' + usd(r.p.total) + '</b></td></tr>' +
      '<tr><td>Price per mile (before fuel)</td><td>' + usd(r.p.perMile) + '</td></tr></table>';
    h += '<div class="ln-sub" style="margin-top:10px">Based on your own past on-demand prices. Live market rates from DAT and 123Loadboard will show here once those accounts are connected.</div></div>';
    return h;
  }

  function render() {
    var root = $('lane-root'); if (!root) return;
    var h = '<div class="ln-box"><div class="ln-row"><div class="ln-col"><label>Truck</label><div class="ln-seg"><button class="' + (S.type === 'box' ? 'on' : '') + '" onclick="LANE.type(\'box\')">26\' box</button><button class="' + (S.type === 'semi' ? 'on' : '') + '" onclick="LANE.type(\'semi\')">53\' semi</button></div></div></div>' +
      '<div class="ln-row"><div class="ln-col"><label>Pick up (address or city)</label><input class="ln-in" id="ln-from" value="' + esc(S.from) + '" placeholder="Clear Lake, IA" onkeydown="if(event.key===\'Enter\')LANE.go()"></div>' +
      '<div class="ln-col"><label>Deliver to (address or city)</label><input class="ln-in" id="ln-to" value="' + esc(S.to) + '" placeholder="Minneapolis, MN" onkeydown="if(event.key===\'Enter\')LANE.go()"></div></div>' +
      '<button class="action-btn" onclick="LANE.go()"' + (S.busy ? ' disabled' : '') + '>' + (S.busy ? 'Working...' : 'Get price') + '</button> ' +
      '<button class="action-btn-neutral action-btn-sm" onclick="LANE.rates()">' + (S.showRates ? 'Hide rates' : 'Change rates') + '</button>';
    if (S.err) h += '<div class="ln-err">' + esc(S.err) + '</div>';
    if (S.showRates) h += '<div style="margin-top:14px">' + rateRows() + '</div>';
    h += '</div>' + result();
    root.innerHTML = h;
  }

  function keep() { var f = $('ln-from'), t = $('ln-to'); if (f) S.from = f.value; if (t) S.to = t.value; }

  async function go() {
    keep();
    var a = S.from.trim(), b = S.to.trim();
    if (!a || !b) { S.err = 'Type both addresses.'; render(); return; }
    S.busy = true; S.err = null; S.res = null; render();
    try {
      if (typeof window.loadGoogleMapsScript !== 'function' || !window.NB) throw new Error('Map tools are not loaded. Reload the page and try again.');
      await window.loadGoogleMapsScript();
      var ga = await NB.geocode(a), gb = await NB.geocode(b);
      var rt = await NB.route({ lat: ga.lat, lng: ga.lng }, { lat: gb.lat, lng: gb.lng });
      var p = LC.price(rt.miles, S.type, S.cfg);
      if (!p) throw new Error('Could not work out the miles for that trip.');
      S.res = { p: p, fromAddr: ga.address, toAddr: gb.address, estimate: !!rt.estimate };
    } catch (e) { S.err = (e && e.message) || 'Something went wrong.'; }
    S.busy = false; render();
  }

  function readNum(id, f) { var e = $(id); var v = e ? parseFloat(e.value) : NaN; return isFinite(v) ? v : f; }
  function saveRates() {
    keep();
    var c = S.cfg, n = {};
    ['box', 'semi'].forEach(function (k) {
      n[k] = { base: readNum('ln-' + k + '-base', c[k].base), perMile: readNum('ln-' + k + '-pm', c[k].perMile), fsc: readNum('ln-' + k + '-fsc', c[k].fsc * 100) / 100 };
    });
    n.discount = readNum('ln-disc', c.discount * 100) / 100; n.band = readNum('ln-band', c.band * 100) / 100;
    S.cfg = LC.clean(n); saveCfg();
    if (S.res) { var p = LC.price(S.res.p.miles, S.type, S.cfg); if (p) S.res.p = p; }
    if (window.toast) window.toast('Rates saved');
    render();
  }
  function resetRates() { S.cfg = LC.clean(null); try { localStorage.removeItem(KEY); } catch (e) { } if (S.res) S.res.p = LC.price(S.res.p.miles, S.type, S.cfg); render(); }

  window.LANE = {
    show: function () { css(); loadCfg(); render(); },
    go: go, saveRates: saveRates, resetRates: resetRates,
    type: function (t) { keep(); S.type = t; if (S.res) { var p = LC.price(S.res.p.miles, t, S.cfg); if (p) S.res.p = p; } render(); },
    rates: function () { keep(); S.showRates = !S.showRates; render(); }
  };
})();
