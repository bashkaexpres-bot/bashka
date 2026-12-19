/* Fuel checker rules for Mudflap "All Transactions" CSV reports. No browser or database code here, so it can be tested
   and reused later by a daily job. Works in the browser (window.FuelCore) and in Node (require). */
(function (root) {
  'use strict';

  var DEFAULTS = { maxGallons: 150, tinyGallons: 2, doubleHours: 4, priceHigh: 1.1 };

  // ---- CSV reading (handles quotes, commas inside quotes, Windows line ends, BOM)
  function parseCsvRows(text) {
    text = String(text || '').replace(/^\uFEFF/, '');
    var rows = [], row = [], cur = '', q = false, i, c;
    for (i = 0; i < text.length; i++) {
      c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (c === '\r') { /* skip */ }
      else cur += c;
    }
    if (cur.length || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return String(x).trim() !== ''; }); });
  }
  function money(s) { var n = parseFloat(String(s == null ? '' : s).replace(/[$,\s]/g, '')); return isNaN(n) ? 0 : n; }
  function num(s) { var n = parseFloat(String(s == null ? '' : s).replace(/,/g, '')); return isNaN(n) ? 0 : n; }
  function r2(n) { return Math.round(n * 100) / 100; }

  // Reads the CSV text into clean transactions. Returns { ok, rows, error }.
  function parseMudflap(text) {
    var raw = parseCsvRows(text);
    if (raw.length < 2) return { ok: false, rows: [], error: 'The file is empty.' };
    var head = raw[0].map(function (h) { return String(h).trim().toLowerCase(); });
    var col = function (n) { return head.indexOf(n.toLowerCase()); };
    var need = ['transaction id', 'date of visit', 'status', 'name', 'fuel type', 'gallons dispensed', 'cost', 'network type'];
    var missing = need.filter(function (n) { return col(n) < 0; });
    if (missing.length) return { ok: false, rows: [], error: 'This does not look like the Mudflap "All Transactions" CSV (missing: ' + missing.join(', ') + ').' };
    var ix = {
      id: col('transaction id'), visit: col('date of visit'), posted: col('posted date'), status: col('status'), last4: col('card last4'), name: col('name'),
      veh: col('vehicle #'), odo: col('odometer'), stop: col('truck stop'), city: col('city'), state: col('state'), fuel: col('fuel type'), gal: col('gallons dispensed'),
      cost: col('cost'), retail: col('retail $/gal'), fuelAmt: col('fuel amount'), nonFuel: col('non-fuel amount'), paid: col('paid'), sav: col('savings'), net: col('network type')
    };
    var g = function (r, k) { return k < 0 ? '' : String(r[k] == null ? '' : r[k]).trim(); };
    var rows = [];
    for (var i = 1; i < raw.length; i++) {
      var r = raw[i], id = g(r, ix.id);
      if (!id) continue;
      var visit = g(r, ix.visit);
      var product = g(r, ix.fuel);
      rows.push({
        tx_id: id, visit_at: visit, day: visit.slice(0, 10), hour: visit.length >= 16 ? visit.slice(11, 16) : '',
        posted: g(r, ix.posted), status: g(r, ix.status) || 'Posted', last4: g(r, ix.last4), card_name: g(r, ix.name), vehicle: g(r, ix.veh).replace(/\?+/g, ''),
        stop: g(r, ix.stop), city: g(r, ix.city), state: g(r, ix.state), product: product === '-' ? '' : product,
        gallons: num(g(r, ix.gal)), price: money(g(r, ix.cost)), retail: money(g(r, ix.retail)), fuel_amount: money(g(r, ix.fuelAmt)),
        non_fuel: money(g(r, ix.nonFuel)), paid: money(g(r, ix.paid)), savings: money(g(r, ix.sav)), network: g(r, ix.net)
      });
    }
    return { ok: true, rows: rows };
  }

  // ---- product kinds
  function kind(row) {
    var p = String(row.product || '').toLowerCase();
    if (!p) return 'none';
    if (p === 'def' || /^def\b|diesel exhaust/.test(p)) return 'def';
    if (/non[ -]?fuel/.test(p)) return 'nonfuel';
    if (/diesel/.test(p)) return /premium/.test(p) ? 'premium' : 'diesel';
    return 'other';        // gasoline, ethanol, anything else
  }
  function isOut(row) { return /out/i.test(row.network || ''); }
  function truckKey(row) { return row.vehicle || row.card_name || ('Card ' + row.last4); }
  function medianOf(a) { if (!a.length) return 0; a = a.slice().sort(function (x, y) { return x - y; }); var m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }
  function avg(a) { return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : 0; }
  function minutes(r) { var d = r.visit_at; if (!d || d.length < 16) return null; return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), +d.slice(11, 13), +d.slice(14, 16)) / 60000; }

  var FLAG_INFO = {
    non_diesel: { label: 'Not diesel', level: 'bad', order: 1, why: 'Gas or ethanol on a diesel fleet card. Ask the driver what vehicle it was for.' },
    big_fill: { label: 'Fill too big', level: 'bad', order: 2, why: 'More gallons than the tank limit. Could be a second vehicle or cans.' },
    double_fill: { label: 'Two fills close together', level: 'bad', order: 3, why: 'The same card filled twice within a few hours.' },
    out_of_network: { label: 'Out of network', level: 'warn', order: 4, why: 'Outside the Mudflap network. You pay more per gallon here.' },
    premium_diesel: { label: 'Premium diesel', level: 'warn', order: 5, why: 'Premium costs more than regular diesel and is not needed.' },
    no_truck: { label: 'No truck on card', level: 'warn', order: 6, why: 'No truck number on this card, so you cannot tell whose fuel it is.' },
    tiny_fill: { label: 'Very small fill', level: 'warn', order: 7, why: 'Almost no fuel. Could be a test charge or a can.' },
    fees: { label: 'Fees on a fill', level: 'info', order: 8, why: 'Store items or fees added to a diesel fill.' }
  };

  // Main check. rows = clean transactions (posted and pending). opts override DEFAULTS.
  function analyze(rows, opts) {
    var o = {}; Object.keys(DEFAULTS).forEach(function (k) { o[k] = (opts && opts[k] != null) ? opts[k] : DEFAULTS[k]; });
    var posted = rows.filter(function (r) { return /posted/i.test(r.status) && kind(r) !== 'none'; });
    var pending = rows.filter(function (r) { return !/posted/i.test(r.status) || kind(r) === 'none'; });
    var fuelRows = posted.filter(function (r) { var k = kind(r); return k === 'diesel' || k === 'premium' || k === 'other'; });

    // Price to compare against: regular diesel in network, same city, else same state, else everywhere (this report)
    var base = posted.filter(function (r) { return kind(r) === 'diesel' && !isOut(r) && r.gallons > 0 && r.price > 0; });
    var allBase = avg(base.map(function (r) { return r.price; }));
    function baseFor(r) {
      var sameCity = base.filter(function (b) { return b.city && b.city === r.city && b.state === r.state; });
      if (sameCity.length >= 1) return { price: avg(sameCity.map(function (b) { return b.price; })), where: r.city };
      var sameState = base.filter(function (b) { return b.state && b.state === r.state; });
      if (sameState.length >= 2) return { price: avg(sameState.map(function (b) { return b.price; })), where: r.state };
      return { price: allBase, where: 'all stops' };
    }
    // cheapest in-network stop used in the same city (idea: cheaper stop nearby)
    function cheapestNear(r) {
      var near = base.filter(function (b) { return b.city === r.city && b.state === r.state; });
      if (!near.length) return null;
      near.sort(function (a, b) { return a.price - b.price; });
      return near[0];
    }

    var flags = [];
    function add(r, type, detail, extra) {
      var f = { tx_id: r.tx_id, type: type, level: FLAG_INFO[type].level, detail: detail, row: r };
      if (extra) Object.keys(extra).forEach(function (k) { f[k] = extra[k]; });
      flags.push(f);
    }
    posted.forEach(function (r) {
      var k = kind(r);
      if (k === 'other') add(r, 'non_diesel', r.product + ', ' + r.gallons.toFixed(1) + ' gal, $' + r2(r.paid).toFixed(2));
      if ((k === 'diesel' || k === 'premium') && r.gallons > o.maxGallons) add(r, 'big_fill', r.gallons.toFixed(1) + ' gal (limit ' + o.maxGallons + ')');
      if ((k === 'diesel' || k === 'premium' || k === 'other') && r.gallons > 0 && r.gallons < o.tinyGallons) add(r, 'tiny_fill', r.gallons.toFixed(2) + ' gal, $' + r2(r.paid).toFixed(2));
      if (k === 'premium') {
        var extraCost = base.length ? Math.max(0, (r.price - allBase) * r.gallons) : 0;
        add(r, 'premium_diesel', r.gallons.toFixed(1) + ' gal at $' + r.price.toFixed(2) + '/gal', { extra: r2(extraCost) });
      }
      if ((k === 'diesel' || k === 'premium') && isOut(r)) {
        var b = baseFor(r), over = b.price ? Math.max(0, (r.price - b.price) * r.gallons) : 0, c = cheapestNear(r);
        var d = '$' + r.price.toFixed(2) + '/gal vs $' + (b.price ? b.price.toFixed(2) : '?') + ' in network' + (b.where && b.where !== 'all stops' ? ' (' + b.where + ')' : '') + ', ' + r.gallons.toFixed(1) + ' gal';
        if (c) d += '. In-network stop used here: ' + c.stop.split(' - ')[0] + ' at $' + c.price.toFixed(2);
        add(r, 'out_of_network', d, { extra: r2(over) });
      }
      if ((k === 'diesel' || k === 'premium' || k === 'other') && !r.vehicle) add(r, 'no_truck', 'Card: ' + (r.card_name || 'unknown') + (r.last4 ? ' (…' + r.last4 + ')' : ''));
      if ((k === 'diesel' || k === 'premium') && r.non_fuel > 0.005) add(r, 'fees', '$' + r2(r.non_fuel).toFixed(2) + ' added to the fill');
    });
    // two fills on the same card within a few hours
    var byCard = {};
    fuelRows.forEach(function (r) { if (r.gallons >= 5) (byCard[r.last4 || r.card_name] = byCard[r.last4 || r.card_name] || []).push(r); });
    Object.keys(byCard).forEach(function (key) {
      var list = byCard[key].filter(function (r) { return minutes(r) != null; }).sort(function (a, b) { return minutes(a) - minutes(b); });
      for (var i = 1; i < list.length; i++) {
        var gap = (minutes(list[i]) - minutes(list[i - 1])) / 60;
        if (gap <= o.doubleHours) add(list[i], 'double_fill', 'Second fill ' + (gap < 1 ? Math.round(gap * 60) + ' min' : gap.toFixed(1) + ' hours') + ' after the one at ' + list[i - 1].stop.split(' - ')[0] + ' (' + (list[i - 1].gallons + list[i].gallons).toFixed(0) + ' gal together)');
      }
    });
    flags.sort(function (a, b) { return FLAG_INFO[a.type].order - FLAG_INFO[b.type].order || (b.row.visit_at > a.row.visit_at ? 1 : -1); });

    // totals
    var sum = function (arr, f) { return arr.reduce(function (s, r) { return s + f(r); }, 0); };
    var diesel = posted.filter(function (r) { var k = kind(r); return k === 'diesel' || k === 'premium'; });
    var outFlags = flags.filter(function (f) { return f.type === 'out_of_network'; });
    var counts = {}; Object.keys(FLAG_INFO).forEach(function (t) { counts[t] = flags.filter(function (f) { return f.type === t; }).length; });
    var flaggedIds = {}; flags.forEach(function (f) { if (FLAG_INFO[f.type].level !== 'info') flaggedIds[f.tx_id] = 1; });

    // per truck
    var trucks = {};
    posted.forEach(function (r) {
      var k = kind(r); if (k === 'def' || k === 'nonfuel') { var t0 = trucks[truckKey(r)] = trucks[truckKey(r)] || newTruck(r); t0.other_paid += r.paid; return; }
      var t = trucks[truckKey(r)] = trucks[truckKey(r)] || newTruck(r);
      t.fills++; t.gallons += r.gallons; t.fuel += r.fuel_amount; t.paid += r.paid; if (isOut(r)) t.out++; if (flaggedIds[r.tx_id]) t.flagged++;
    });
    function newTruck(r) { return { truck: truckKey(r), card: r.card_name, fills: 0, gallons: 0, fuel: 0, paid: 0, other_paid: 0, out: 0, flagged: 0 }; }
    var fleetPpg = sum(diesel, function (r) { return r.fuel_amount; }) / Math.max(1, sum(diesel, function (r) { return r.gallons; }));
    var truckList = Object.keys(trucks).map(function (k) {
      var t = trucks[k]; t.ppg = t.gallons ? t.fuel / t.gallons : 0; t.high = t.gallons > 20 && t.ppg > fleetPpg * o.priceHigh; return t;
    }).sort(function (a, b) { return b.paid - a.paid; });

    return {
      flags: flags, counts: counts, trucks: truckList, options: o,
      totals: {
        transactions: rows.length, posted: posted.length, pending: pending.length, paid: r2(sum(posted, function (r) { return r.paid; })),
        gallons: r2(sum(diesel, function (r) { return r.gallons; })), fleetPpg: r2(fleetPpg * 100) / 100,
        flaggedFills: Object.keys(flaggedIds).length, overpay: r2(sum(outFlags, function (f) { return f.extra || 0; })),
        outFills: outFlags.length, nonDieselPaid: r2(sum(flags.filter(function (f) { return f.type === 'non_diesel'; }), function (f) { return f.row.paid; })),
        fees: r2(sum(flags.filter(function (f) { return f.type === 'fees'; }), function (f) { return f.row.non_fuel; })), baseline: r2(allBase * 100) / 100
      }
    };
  }

  // Text for a Mudflap dispute / question email
  function disputeText(flags) {
    var pick = flags.filter(function (f) { return f.type === 'non_diesel' || f.type === 'out_of_network'; });
    if (!pick.length) return '';
    var seen = {}, lines = [];
    pick.forEach(function (f) {
      if (seen[f.tx_id]) return; seen[f.tx_id] = 1; var r = f.row;
      lines.push(r.visit_at + ' | ' + r.stop + ' | card ' + (r.card_name || '') + ' …' + r.last4 + ' | ' + (r.product || '') + ' | ' + r.gallons.toFixed(2) + ' gal | $' + r.price.toFixed(2) + '/gal | paid $' + r.paid.toFixed(2) + ' | ' + r.network + ' | ' + r.tx_id);
    });
    return 'Bashka Express LLC: please review these transactions.\n\n' + lines.join('\n');
  }

  var api = { DEFAULTS: DEFAULTS, FLAG_INFO: FLAG_INFO, parseMudflap: parseMudflap, parseCsvRows: parseCsvRows, analyze: analyze, disputeText: disputeText, kind: kind, isOut: isOut, truckKey: truckKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FuelCore = api;
})(typeof window !== 'undefined' ? window : this);
