/* Turns GPS points [{t,lat,lng,speed,place}] into a Motive-style timeline of drives, stops and signal gaps. */
(function (root) {
  'use strict';
  var STOP_M = 200, STOP_MIN = 5, GAP_MIN = 30;
  function meters(a, b) {
    var R = 6371000, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lng - a.lng) * r;
    var s = Math.pow(Math.sin(dLa / 2), 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.pow(Math.sin(dLo / 2), 2);
    return 2 * R * Math.asin(Math.sqrt(s));
  }
  var mins = function (a, b) { return (new Date(b.t) - new Date(a.t)) / 60000; };
  function analyze(points, limit) {
    var p = points.filter(function (x) { return x.lat != null && x.lng != null && x.t; })
      .sort(function (a, b) { return new Date(a.t) - new Date(b.t); });
    var stops = [], i = 0;
    while (i < p.length) {
      var j = i;
      while (j + 1 < p.length && meters(p[i], p[j + 1]) <= STOP_M) j++;
      if (mins(p[i], p[j]) >= STOP_MIN) { stops.push({ a: i, b: j }); i = j + 1; } else i++;
    }
    var events = [], at = 0;
    function drive(a, b) {
      // split a moving stretch wherever the tracker went quiet for a long time
      var s = a;
      for (var k = a + 1; k <= b; k++) {
        if (mins(p[k - 1], p[k]) >= GAP_MIN) {
          leg(s, k - 1);
          events.push({ type: 'gap', from: p[k - 1].t, to: p[k].t, mins: mins(p[k - 1], p[k]), a: k - 1, b: k, miles: meters(p[k - 1], p[k]) / 1609.344 });
          s = k;
        }
      }
      leg(s, b);
    }
    function leg(a, b) {
      if (b <= a) return;
      var m = 0, top = 0;
      for (var k = a; k <= b; k++) { if (k > a) m += meters(p[k - 1], p[k]); if (p[k].speed > top) top = p[k].speed; }
      if (m < STOP_M) return;
      events.push({ type: 'drive', from: p[a].t, to: p[b].t, mins: mins(p[a], p[b]), miles: m / 1609.344, top: Math.round(top), a: a, b: b });
    }
    stops.forEach(function (s) {
      drive(at, s.a);
      events.push({ type: 'stop', from: p[s.a].t, to: p[s.b].t, mins: mins(p[s.a], p[s.b]), a: s.a, b: s.b, lat: p[s.a].lat, lng: p[s.a].lng, place: p[s.a].place || '' });
      at = s.b;
    });
    if (p.length) drive(at, p.length - 1);
    var sum = function (type, key) { return events.reduce(function (n, e) { return n + (e.type === type ? e[key] : 0); }, 0); };
    return {
      points: p, events: events,
      totals: {
        miles: sum('drive', 'miles'), driveMins: sum('drive', 'mins'), stopMins: sum('stop', 'mins'),
        stops: events.filter(function (e) { return e.type === 'stop'; }).length,
        top: Math.round(p.reduce(function (n, x) { return Math.max(n, x.speed || 0); }, 0)),
        overLimit: p.filter(function (x) { return x.speed > (limit || 70); }).length
      }
    };
  }
  var api = { analyze: analyze, meters: meters };
  if (typeof module !== 'undefined') module.exports = api; else root.HISTORY = api;
})(this);
