/* Lane price rules (pure, no screen code). Used by lane-price.js and tested in Node.
   Price = base + miles x per-mile rate, by truck type. The defaults were fitted to the on-demand runs
   already billed (26' box: 10 mi $215, 30 mi $265, ~125 mi $446.51; 53' semi: ~75 mi $475, ~235 mi $925). */
(function (root) {
  'use strict';
  var r2 = function (n) { return Math.round(((+n || 0) + 1e-9) * 100) / 100; };

  var DEFAULTS = {
    box: { label: "26' box truck", base: 200, perMile: 2.0, fsc: 0.10 },
    semi: { label: "53' semi", base: 265, perMile: 2.8, fsc: 0.30 },
    discount: 0.05,   // small discount off market for the big customer
    band: 0.10        // market low / high = market -/+ 10%
  };

  function clean(cfg) {
    var d = DEFAULTS, c = cfg || {};
    function num(v, f, lo, hi) { v = +v; return isFinite(v) && v >= lo && v <= hi ? v : f; }
    var out = { discount: num(c.discount, d.discount, 0, 0.5), band: num(c.band, d.band, 0, 0.5) };
    ['box', 'semi'].forEach(function (k) {
      var x = c[k] || {};
      out[k] = {
        label: d[k].label,
        base: num(x.base, d[k].base, 0, 5000),
        perMile: num(x.perMile, d[k].perMile, 0, 50),
        fsc: num(x.fsc, d[k].fsc, 0, 1)
      };
    });
    return out;
  }

  /* miles: one-way driving miles. type: 'box' | 'semi'. Returns null if miles are not usable. */
  function price(miles, type, cfg) {
    miles = +miles;
    if (!isFinite(miles) || miles <= 0 || miles > 4000) return null;
    var c = clean(cfg), t = c[type === 'semi' ? 'semi' : 'box'];
    var market = t.base + miles * t.perMile;
    var ours = market * (1 - c.discount);
    var yours = r2(ours), fsc = r2(ours * t.fsc);
    return {
      type: type === 'semi' ? 'semi' : 'box',
      label: t.label,
      miles: r2(miles),
      low: r2(market * (1 - c.band)),
      market: r2(market),
      high: r2(market * (1 + c.band)),
      discountPct: c.discount,
      yourPrice: yours,
      fscPct: t.fsc,
      fsc: fsc,
      total: r2(yours + fsc),
      perMile: r2(ours / miles)
    };
  }

  var core = { DEFAULTS: DEFAULTS, clean: clean, price: price };
  root.LaneCore = core;
  if (typeof module !== 'undefined' && module.exports) module.exports = core;
})(typeof window !== 'undefined' ? window : globalThis);
