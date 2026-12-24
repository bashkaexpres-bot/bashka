/* Who ships and who receives, worked out from the run's name. First match wins. */
window.bxPodParties = function (name) {
  var n = String(name || ''), to = 'Capital';
  if (/(^|[^A-Za-z0-9'’])O($|[^A-Za-z0-9'’])/i.test(n)) return { shipper: 'Capital', consignee: 'McKesson' };
  if (/madison/i.test(n)) return { shipper: 'Walmart', consignee: to };
  if (/\bFMC(?!SA)/i.test(n)) return { shipper: 'Walgreens', consignee: to };
  if (/\btire/i.test(n) && /rochester/i.test(n)) return { shipper: 'TGK Tire', consignee: to };
  if (/\bABC/i.test(n)) return { shipper: 'Cencora', consignee: to };
  return { shipper: '', consignee: to };
};
