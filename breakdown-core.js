/* Breakdown alert email text (pure, tested in Node). One email per breakdown, with a map pin you can tap on a phone. */
(function (root) {
  'use strict';
  function clock(iso) {
    try { return new Date(iso).toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' Central'; }
    catch (e) { return String(iso || ''); }
  }
  function good(n) { return n != null && n !== '' && isFinite(+n); }
  function pin(lat, lng) { return 'https://www.google.com/maps/search/?api=1&query=' + (+lat).toFixed(6) + ',' + (+lng).toFixed(6); }
  function digits(p) { return String(p || '').replace(/[^0-9+]/g, ''); }

  /* a = one row from take_new_breakdowns(). Returns { subject, text }. */
  function compose(a) {
    var truck = a.truck ? 'Truck ' + a.truck : 'A truck', who = a.driver || 'driver';
    var L = [];
    L.push(truck + ' broke down. Driver: ' + who + '.');
    L.push('Time: ' + clock(a.at));
    if (a.note) L.push('Driver note: ' + String(a.note).slice(0, 300));
    L.push('');
    if (good(a.lat) && good(a.lng)) { L.push('Location (tap to open the pin):'); L.push(pin(a.lat, a.lng)); }
    else L.push('No location came with this alert. Call the driver.');
    if (digits(a.phone)) { L.push(''); L.push('Call driver: ' + a.phone); }
    L.push('');
    L.push('Dispatch Portal > Fleet View shows the pin and nearby tow, tire and roadside help. Tap Resolved there when it is handled.');
    return { subject: '🆘 ' + truck + ' broke down - ' + who, text: L.join('\n') };
  }
  var core = { compose: compose, pin: pin };
  root.BreakdownCore = core;
  if (typeof module !== 'undefined' && module.exports) module.exports = core;
})(typeof window !== 'undefined' ? window : globalThis);
