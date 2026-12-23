/* Shared helpers for "find nearby shops", ETA and late checks.
   Used by the portal Live Map (mapops.js) and the Driver Portal (driver-app.html).
   Pure functions at the top (tested in Node); Google calls below need google.maps. */
(function (root) {
  'use strict';

  var KINDS = [
    { id: 'tire',    label: 'Tire shop',    icon: '🛞', q: 'truck tire shop' },
    { id: 'mech',    label: 'Mechanic',     icon: '🔧', q: 'diesel truck mechanic' },
    { id: 'repair',  label: 'Truck repair', icon: '🚛', q: 'semi truck repair' },
    { id: 'tow',     label: 'Towing',       icon: '🛻', q: 'heavy duty towing' },
    { id: 'road',    label: 'Roadside service', icon: '🆘', q: 'mobile truck roadside assistance' },
    { id: 'stop',    label: 'Truck stop',   icon: '⛽', q: 'truck stop' },
    { id: 'fuel',    label: 'Diesel fuel',  icon: '🟢', q: 'diesel fuel station' }
  ];
  var RADII = [10, 25, 50];

  function rad(x) { return x * Math.PI / 180; }
  function miles(a, b) {
    var R = 3958.8, dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function fmtDur(sec) {
    sec = Math.max(0, Math.round(sec));
    var m = Math.round(sec / 60);
    if (m < 60) return m + ' min';
    var h = Math.floor(m / 60), r = m % 60;
    if (h < 24) return h + ' h ' + (r ? r + ' min' : '');
    var d = Math.floor(h / 24);
    return d + ' d ' + (h % 24) + ' h';
  }
  function fmtMin(mins) {
    mins = Math.round(Math.abs(mins));
    if (mins < 60) return mins + ' min';
    var h = Math.floor(mins / 60), r = mins % 60;
    return h + ' h' + (r ? ' ' + r + ' min' : '');
  }
  /* Is the truck going to be late? etaMs / arriveByMs are timestamps (ms). */
  function lateStatus(etaMs, arriveByMs) {
    if (!arriveByMs || !etaMs) return { has: false, late: false, mins: 0 };
    var diff = (etaMs - arriveByMs) / 60000;
    return { has: true, late: diff > 0, mins: Math.round(diff) };
  }
  /* Rough ETA when Google routing is not available: road factor 1.25, 50 mph. */
  function estimate(from, to, nowMs) {
    var mi = miles(from, to) * 1.25;
    var sec = mi / 50 * 3600;
    return { miles: mi, seconds: sec, etaMs: (nowMs || Date.now()) + sec * 1000, estimate: true };
  }
  /* Keep results inside the radius, add distance, closest first. */
  function rank(results, origin, radiusMi) {
    return (results || []).map(function (r) {
      return Object.assign({}, r, { dist: miles(origin, { lat: r.lat, lng: r.lng }) });
    }).filter(function (r) { return r.dist <= radiusMi; })
      .sort(function (a, b) { return a.dist - b.dist; });
  }
  function dedupe(results) {
    var seen = {};
    return (results || []).filter(function (r) {
      var k = r.id || (r.name + '|' + r.address);
      if (seen[k]) return false;
      seen[k] = 1; return true;
    });
  }
  function telHref(phone) {
    var d = String(phone || '').replace(/[^0-9+]/g, '');
    return d.length >= 7 ? 'tel:' + d : '';
  }
  function dirUrl(dest, origin) {
    var u = 'https://www.google.com/maps/dir/?api=1&destination=' +
      encodeURIComponent(dest.lat + ',' + dest.lng);
    if (dest.id) u += '&destination_place_id=' + encodeURIComponent(dest.id);
    if (origin) u += '&origin=' + encodeURIComponent(origin.lat + ',' + origin.lng);
    return u + '&travelmode=driving';
  }
  function fmtClock(ms) {
    return new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  var core = { KINDS: KINDS, RADII: RADII, miles: miles, fmtDur: fmtDur, fmtMin: fmtMin,
    lateStatus: lateStatus, estimate: estimate, rank: rank, dedupe: dedupe, telHref: telHref,
    dirUrl: dirUrl, fmtClock: fmtClock };

  /* ---------- Google-dependent part (browser only) ---------- */
  function g() { return root.google && root.google.maps; }

  async function searchNew(origin, kind, radiusMi) {
    var lib = await g().importLibrary('places');
    var req = {
      textQuery: kind.q,
      fields: ['id', 'displayName', 'formattedAddress', 'location', 'nationalPhoneNumber',
        'rating', 'regularOpeningHours', 'googleMapsURI'],
      locationBias: { center: origin, radius: Math.min(50000, radiusMi * 1609) },
      maxResultCount: 15
    };
    var res = await lib.Place.searchByText(req);
    return (res.places || []).map(function (p) {
      var open = null;
      try { if (p.regularOpeningHours) open = p.regularOpeningHours.isOpen ? p.regularOpeningHours.isOpen() : null; } catch (e) {}
      return {
        id: p.id, name: p.displayName, address: p.formattedAddress,
        lat: p.location.lat(), lng: p.location.lng(),
        phone: p.nationalPhoneNumber || '', rating: p.rating || null, open: open,
        url: p.googleMapsURI || ''
      };
    });
  }

  function searchLegacy(origin, kind, radiusMi) {
    return new Promise(function (resolve, reject) {
      var svc = new (g().places.PlacesService)(document.createElement('div'));
      svc.textSearch({
        query: kind.q, location: origin, radius: Math.min(50000, radiusMi * 1609)
      }, function (rs, status) {
        if (status === 'ZERO_RESULTS') return resolve([]);
        if (status !== 'OK') return reject(new Error('Places: ' + status));
        var out = (rs || []).slice(0, 10).map(function (p) {
          return {
            id: p.place_id, name: p.name, address: p.formatted_address,
            lat: p.geometry.location.lat(), lng: p.geometry.location.lng(),
            phone: '', rating: p.rating || null,
            open: p.opening_hours && typeof p.opening_hours.isOpen === 'function' ? p.opening_hours.isOpen() : (p.opening_hours ? p.opening_hours.open_now : null),
            url: ''
          };
        });
        // phone numbers need a details call; do it for the closest few only
        var origin2 = origin;
        out = rank(out, origin2, 9999).slice(0, 6);
        Promise.all(out.map(function (r) {
          return new Promise(function (res2) {
            svc.getDetails({ placeId: r.id, fields: ['formatted_phone_number'] }, function (d, st) {
              if (st === 'OK' && d) r.phone = d.formatted_phone_number || '';
              res2();
            });
          });
        })).then(function () { resolve(out); });
      });
    });
  }

  /* origin {lat,lng}; kind = one of KINDS; returns ranked list inside radius. */
  async function search(origin, kind, radiusMi) {
    if (!g()) throw new Error('Map is not loaded yet');
    var list;
    try { list = await searchNew(origin, kind, radiusMi); }
    catch (e1) {
      try { list = await searchLegacy(origin, kind, radiusMi); }
      catch (e2) { throw new Error((e1 && e1.message) || (e2 && e2.message) || 'Search failed'); }
    }
    return rank(dedupe(list), origin, radiusMi).slice(0, 10);
  }

  /* Driving time with traffic. Falls back to an estimate if routing is blocked. */
  async function routeNew(from, to) {
    var lib = await g().importLibrary('routes');
    var res = await lib.Route.computeRoutes({
      origin: from, destination: to, travelMode: 'DRIVING',
      routingPreference: 'TRAFFIC_AWARE', departureTime: new Date(Date.now() + 60000),
      fields: ['distanceMeters', 'durationMillis', 'staticDurationMillis']
    });
    var r = res && res.routes && res.routes[0];
    if (!r || !r.distanceMeters) throw new Error('No route');
    var ms = r.durationMillis || r.staticDurationMillis;
    return { miles: r.distanceMeters / 1609.34, seconds: ms / 1000, etaMs: Date.now() + ms, estimate: false };
  }

  function route(from, to) {
    return new Promise(function (resolve) {
      if (!g()) return resolve(estimate(from, to));
      if (typeof g().importLibrary === 'function') {
        var done = false;
        var timer = setTimeout(function () { if (!done) { done = true; resolve(estimate(from, to)); } }, 12000);
        routeNew(from, to).then(function (r) {
          if (!done) { done = true; clearTimeout(timer); resolve(r); }
        }).catch(function () {
          // Routes API not available: try the old service, then fall back to an estimate
          if (done) return;
          legacyRoute(from, to, function (r) { if (!done) { done = true; clearTimeout(timer); resolve(r); } });
        });
        return;
      }
      legacyRoute(from, to, resolve);
    });
  }

  function legacyRoute(from, to, resolve) {
    if (!g()) return resolve(estimate(from, to));
    try {
      new (g().DirectionsService)().route({
        origin: from, destination: to, travelMode: 'DRIVING',
        drivingOptions: { departureTime: new Date(Date.now() + 60000), trafficModel: 'bestguess' }
      }, function (r, st) {
        if (st !== 'OK' || !r.routes[0]) return resolve(estimate(from, to));
        var leg = r.routes[0].legs[0];
        var sec = (leg.duration_in_traffic || leg.duration).value;
        resolve({ miles: leg.distance.value / 1609.34, seconds: sec, etaMs: Date.now() + sec * 1000, estimate: false });
      });
    } catch (e) { resolve(estimate(from, to)); }
  }

  function geocode(address) {
    return new Promise(function (resolve, reject) {
      if (!g()) return reject(new Error('Map is not loaded yet'));
      new (g().Geocoder)().geocode({ address: address, region: 'us' }, function (rs, st) {
        if (st !== 'OK' || !rs[0]) return reject(new Error('Address not found'));
        var l = rs[0].geometry.location;
        resolve({ address: rs[0].formatted_address, lat: l.lat(), lng: l.lng() });
      });
    });
  }

  core.search = search; core.route = route; core.geocode = geocode;
  root.NB = core;
  if (typeof module !== 'undefined' && module.exports) module.exports = core;
})(typeof window !== 'undefined' ? window : globalThis);
