/* Weather alert emails (pure, tested in Node). Takes National Weather Service alerts for the 11 empty-return cities
   and writes (a) one evening summary and (b) one urgent email per new storm warning. Road closures are not in NWS data,
   so every email carries the state road-condition links. */
(function (root) {
  'use strict';
  var CITIES = [
    { n: 'Duluth, MN', lat: 46.7867, lng: -92.1005 }, { n: 'Wausau, WI', lat: 44.9591, lng: -89.6301 },
    { n: 'Eau Claire, WI', lat: 44.8113, lng: -91.4985 }, { n: 'Green Bay, WI', lat: 44.5192, lng: -88.0198 },
    { n: 'Crystal Falls, MI', lat: 46.0958, lng: -88.329 }, { n: 'Mankato, MN', lat: 44.1636, lng: -93.9994 },
    { n: 'Mason City, IA', lat: 43.1536, lng: -93.201 }, { n: 'Clearwater, MN', lat: 45.4194, lng: -94.0508 },
    { n: 'La Crosse, WI', lat: 43.8014, lng: -91.2396 }, { n: 'Fargo, ND', lat: 46.8772, lng: -96.7898 },
    { n: 'Rochester, MN', lat: 44.0121, lng: -92.4802 }
  ];
  var LINKS = ['Minnesota: https://511mn.org', 'Wisconsin: https://511wi.gov', 'Iowa: https://511ia.org', 'Michigan: https://mdotjboss.state.mi.us/MiDrive/', 'North Dakota: https://travel.dot.nd.gov'];
  var DRIVING = /(blizzard|winter storm|ice storm|winter weather|freezing rain|wind chill|extreme cold|high wind|snow squall|dense fog|flood|tornado|severe thunderstorm|lake effect)/i;

  function relevant(ev) { return DRIVING.test(String((ev && ev.event) || '')); }
  /* urgent = a Warning, or a Blizzard / Ice Storm / Snow Squall / Tornado of any kind. Advisories and watches go in the evening summary only. */
  function urgent(ev) { var e = String(ev.event || ''); return /warning/i.test(e) || /(blizzard|ice storm|snow squall|tornado)/i.test(e); }
  function level(ev) { var e = String(ev.event || ''); return urgent(ev) ? 3 : /watch/i.test(e) ? 2 : 1; }
  function clock(iso) {
    try { return new Date(iso).toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'short', hour: 'numeric', minute: '2-digit' }) + ' Central'; } catch (e) { return ''; }
  }
  /* features = NWS "features" array for one city. Returns a clean, de-duplicated list. */
  function clean(features) {
    var seen = {}, out = [];
    (features || []).forEach(function (f) {
      var p = (f && f.properties) || {};
      if (!relevant(p) || !p.id || seen[p.id]) return;
      seen[p.id] = 1;
      out.push({ id: p.id, event: p.event, headline: p.headline || p.event, ends: p.ends || p.expires || '', instruction: p.instruction || '', area: p.areaDesc || '' });
    });
    return out.sort(function (a, b) { return level(b) - level(a); });
  }
  /* byCity = [{ city, alerts:[clean alerts] }] */
  function digest(byCity, now) {
    var hit = byCity.filter(function (c) { return c.alerts.length; }), L = [];
    L.push(hit.length ? hit.length + ' of 11 cities have weather alerts tonight.' : 'No winter-weather alerts for any of the 11 cities right now.');
    hit.sort(function (a, b) { return level(b.alerts[0]) - level(a.alerts[0]); }).forEach(function (c) {
      L.push(''); L.push((urgent(c.alerts[0]) ? '🔴 ' : level(c.alerts[0]) === 2 ? '🟠 ' : '🟡 ') + c.city);
      c.alerts.slice(0, 3).forEach(function (a) { L.push('  - ' + a.event + (a.ends ? ' until ' + clock(a.ends) : '')); });
    });
    var clear = byCity.filter(function (c) { return !c.alerts.length; }).map(function (c) { return c.city; });
    if (clear.length) { L.push(''); L.push('No alerts: ' + clear.join(', ')); }
    L.push(''); L.push('Road closures are not part of weather alerts. Check before dispatch:'); LINKS.forEach(function (l) { L.push(l); });
    return { subject: (hit.some(function (c) { return urgent(c.alerts[0]); }) ? '🔴 ' : '🌨 ') + 'Weather tonight: ' + hit.length + ' of 11 cities with alerts', text: L.join('\n') };
  }
  function alertEmail(city, a) {
    var L = [a.headline, ''];
    if (a.ends) L.push('Until: ' + clock(a.ends));
    if (a.instruction) L.push('', String(a.instruction).slice(0, 400));
    L.push('', 'Check road closures before sending a truck:'); LINKS.forEach(function (l) { L.push(l); });
    return { id: a.id + '|' + city, subject: '⚠️ ' + city + ': ' + a.event, text: L.join('\n') };
  }
  var core = { CITIES: CITIES, LINKS: LINKS, clean: clean, digest: digest, alertEmail: alertEmail, urgent: urgent, relevant: relevant };
  root.WeatherCore = core;
  if (typeof module !== 'undefined' && module.exports) module.exports = core;
})(typeof window !== 'undefined' ? window : globalThis);
