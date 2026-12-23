/* Backhaul screen (admins only): the 11 cities where trucks come back empty, a one-tap 123Loadboard list for each,
   and a quick check of any load you find (is the pay close to your own market rate?). Nothing is saved. */
(function () {
  'use strict';
  var LC = window.LaneCore;
  // [city, state, longitude, latitude, trucks that come back empty from there]  (b = 26' box, s = 53' semi)
  var CITIES = [
    ['Duluth', 'MN', -92.110529, 46.776443, 'bs'], ['Wausau', 'WI', -89.6301, 44.9591, 'bs'], ['Eau Claire', 'WI', -91.4985, 44.8113, 'b'],
    ['Green Bay', 'WI', -88.0198, 44.5192, 'b'], ['Crystal Falls', 'MI', -88.329, 46.0958, 'b'], ['Mankato', 'MN', -93.9994, 44.1636, 'b'],
    ['Mason City', 'IA', -93.201, 43.1536, 'b'], ['Clearwater', 'MN', -94.0508, 45.4194, 's'], ['La Crosse', 'WI', -91.2396, 43.8014, 'bs'],
    ['Fargo', 'ND', -96.7898, 46.8772, 's'], ['Rochester', 'MN', -92.4802, 44.0121, 'b']
  ];
  var HOME = { c: 'Minneapolis', st: 'MN', lg: -93.26501, lt: 44.97903 };
  var STATES = { MN: 'minnesota', WI: 'wisconsin', MI: 'michigan', IA: 'iowa', ND: 'north-dakota' };
  var S = { type: 'box', out: '' };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var usd = function (n) { return '$' + (+n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  function slug(c) { return c.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  // Member search: loads leaving the city (50 mi) and going toward Minneapolis (75 mi). 26' box = partial loads (LTL), 53' semi = full loads (TL).
  function mUrl(c, truck) {
    var q = ['m.t=Regular', 'm.lt=20', 'm.fs=all', 'm.sB.f=Origin', 'm.sB.dr=Ascending',
      'S.o.country=Usa', 'S.o.s%5B0%5D=' + c[1], 'S.o.c=' + encodeURIComponent(c[0]), 'S.o.lG=' + c[2], 'S.o.lT=' + c[3], 'S.o.r=50', 'S.o.t=City',
      'S.d.country=Usa', 'S.d.s%5B0%5D=' + HOME.st, 'S.d.c=' + HOME.c, 'S.d.lG=' + HOME.lg, 'S.d.lT=' + HOME.lt, 'S.d.r=75', 'S.d.t=City',
      'S.m.t=Regular', 'S.m.lt=20', 'S.m.fs=all', 'S.m.sB.f=Origin', 'S.m.sB.dr=Ascending',
      'S.lS=' + (truck === 'b' ? 'LTL' : 'TL'), 'S.wL=true', 'S.wW=true', 'S.hasAlert=false', 'S.alertExpirationDate=', 'S.cy.ts=All', 'S.hasCommodity=false', 'S.eS=None'];
    return 'https://members.123loadboard.com/loads/search/results/?' + q.join('&');
  }
  function url(c, st, kind) { return 'https://www.123loadboard.com/find-loads/' + STATES[st] + '/' + slug(c) + '/' + (kind || 'all-loads') + '/'; }

  function css() {
    if ($('bh-style')) return;
    var s = document.createElement('style'); s.id = 'bh-style';
    s.textContent = '.bh-box{border:1px solid var(--border);border-radius:12px;padding:16px;margin-bottom:14px;max-width:720px}.bh-city{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:9px 0;border-bottom:1px solid var(--border)}.bh-city b{flex:1;min-width:130px}.bh-a{padding:7px 12px;border-radius:8px;border:1px solid var(--border);color:var(--text);text-decoration:none;font-size:13px;font-weight:600}.bh-a:hover{background:rgba(255,255,255,.06)}.bh-in{width:110px;padding:9px;border:1px solid var(--border);border-radius:8px;background:transparent;color:var(--text);font-size:15px}.bh-seg{display:inline-flex;gap:6px;margin-right:10px}.bh-seg button{padding:9px 12px;border-radius:8px;border:1px solid var(--border);background:transparent;color:var(--text2);font-weight:600;cursor:pointer}.bh-seg button.on{background:var(--accent,#d95f2a);color:#fff;border-color:transparent}.bh-res{margin-top:12px;border-radius:10px;padding:12px;border:1px solid var(--border)}.bh-g{border-color:#2f9e5f;background:rgba(47,158,95,.10)}.bh-y{border-color:#e8a020;background:rgba(232,160,32,.12)}.bh-r{border-color:#d64545;background:rgba(214,69,69,.10)}.bh-sub{font-size:12px;color:var(--text3)}';
    document.head.appendChild(s);
  }

  function result() {
    return S.out ? '<div class="bh-res ' + S.out.cls + '">' + S.out.html + '</div>' : '';
  }
  function render() {
    var root = $('bh-root'); if (!root) return;
    var h = '<div class="bh-box"><b>Empty-return cities</b><div class="bh-sub" style="margin:2px 0 8px">Tap the truck that comes back from that city. Shows loads leaving it toward Minneapolis (26\u2032 box = partial loads, 53\u2032 semi = full loads). Opens 123Loadboard, signed in.</div>';
    CITIES.forEach(function (c) {
      h += '<div class="bh-city"><b>' + esc(c[0]) + ', ' + c[1] + '</b>';
      if (c[4].indexOf('b') > -1) h += '<a class="bh-a" target="_blank" rel="noopener" href="' + esc(mUrl(c, 'b')) + '">26\u2032 box</a>';
      if (c[4].indexOf('s') > -1) h += '<a class="bh-a" target="_blank" rel="noopener" href="' + esc(mUrl(c, 's')) + '">53\u2032 semi</a>';
      h += '<a class="bh-a" style="opacity:.6" target="_blank" rel="noopener" href="' + esc(url(c[0], c[1])) + '">Public</a></div>';
    });
    h += '</div>';
    h += '<div class="bh-box"><b>Check a load</b><div class="bh-sub" style="margin:2px 0 10px">Found a load? Type its miles and pay to compare with your own market rate.</div>' +
      '<div class="bh-seg"><button class="' + (S.type === 'box' ? 'on' : '') + '" onclick="BH.type(\'box\')">26\' box</button><button class="' + (S.type === 'semi' ? 'on' : '') + '" onclick="BH.type(\'semi\')">53\' semi</button></div>' +
      '<input class="bh-in" id="bh-mi" inputmode="decimal" placeholder="Miles"> <input class="bh-in" id="bh-pay" inputmode="decimal" placeholder="Pay $" onkeydown="if(event.key===\'Enter\')BH.check()"> ' +
      '<button class="action-btn action-btn-sm" onclick="BH.check()">Check</button>' + result() + '</div>';
    root.innerHTML = h;
  }

  function check() {
    var mi = parseFloat(($('bh-mi') || {}).value), pay = parseFloat(($('bh-pay') || {}).value);
    var p = LC && isFinite(mi) ? LC.price(mi, S.type) : null;
    if (!p || !isFinite(pay) || pay <= 0) { S.out = { cls: 'bh-r', html: 'Type the miles and the pay.' }; render(); keepVals(mi, pay); return; }
    var pct = Math.round(pay / p.market * 100), pm = pay / p.miles;
    var cls = pct >= 100 ? 'bh-g' : pct >= 70 ? 'bh-y' : 'bh-r';
    S.out = { cls: cls, html: '<b>' + usd(pay) + ' is ' + pct + '% of your market rate</b> (' + usd(p.market) + ' for ' + p.miles + ' mi)<br>That is ' + usd(pm) + ' per mile. Your market rate is ' + usd(p.market / p.miles) + ' per mile.<div class="bh-sub" style="margin-top:6px">Compare it with the cost of driving back empty and the fuel for those miles.</div>' };
    render(); keepVals(mi, pay);
  }
  function keepVals(mi, pay) { if ($('bh-mi') && isFinite(mi)) $('bh-mi').value = mi; if ($('bh-pay') && isFinite(pay)) $('bh-pay').value = pay; }

  window.BH = {
    show: function () { css(); render(); },
    check: check,
    type: function (t) { var mi = parseFloat(($('bh-mi') || {}).value), pay = parseFloat(($('bh-pay') || {}).value); S.type = t; S.out = ''; render(); keepVals(mi, pay); }
  };
})();
