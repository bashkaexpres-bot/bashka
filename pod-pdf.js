/* Proof of Delivery PDF. Leaves out driver name and truck number on purpose. */
(function () {
  function load(src) {
    return new Promise(function (res, rej) {
      if (window.jspdf) return res();
      var s = document.createElement('script');
      s.src = src; s.onload = res;
      s.onerror = function () { rej(new Error('Could not load the PDF tool')); };
      document.head.appendChild(s);
    });
  }
  async function image(url) {
    var r = await fetch(url);
    if (!r.ok) throw new Error('A photo could not be loaded');
    var blob = await r.blob();
    var data = await new Promise(function (res, rej) {
      var f = new FileReader(); f.onload = function () { res(f.result); }; f.onerror = rej; f.readAsDataURL(blob);
    });
    var img = await new Promise(function (res, rej) {
      var i = new Image(); i.onload = function () { res(i); }; i.onerror = rej; i.src = data;
    });
    return { data: data, w: img.width, h: img.height, type: /png/.test(blob.type) ? 'PNG' : 'JPEG' };
  }
  function fit(doc, im, x, y, maxW, maxH) {
    var k = Math.min(maxW / im.w, maxH / im.h);
    doc.addImage(im.data, im.type, x, y, im.w * k, im.h * k);
  }
  window.bxPodPdf = async function (pod, urlFor) {
    await load('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
    var doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'letter' });
    var L = 40, R = 572, W = R - L, y = 40;
    var NAVY = [20, 33, 61], RED = [200, 16, 46], GREY = [110, 110, 110], LINE = [190, 195, 205];
    function text(t, x, ty, size, bold, color, opt) {
      doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor.apply(doc, color || [20, 20, 20]);
      doc.text(t, x, ty, opt);
    }
    function wrap(t, width, size) {
      doc.setFont('helvetica', 'normal').setFontSize(size);
      return doc.splitTextToSize(String(t || '-'), width);
    }
    function box(x, by, w, h) { doc.setDrawColor.apply(doc, LINE).setLineWidth(0.7).rect(x, by, w, h); }
    function bar(title, x, by, w) {
      doc.setFillColor.apply(doc, NAVY).rect(x, by, w, 18, 'F');
      text(title, x + 8, by + 12.5, 8.5, true, [255, 255, 255]);
    }
    function cell(label, value, x, cy, w, h) {
      box(x, cy, w, h);
      text(label, x + 8, cy + 13, 7.5, true, GREY);
      text(wrap(value, w - 16, 10.5).slice(0, 2), x + 8, cy + 28, 10.5);
    }

    try { fit(doc, await image('/pod-logo.png'), L, y, 150, 66); }
    catch (e) { text('BASHKA EXPRESS LLC', L, y + 24, 17, true, NAVY); }
    text('PROOF OF DELIVERY', R, y + 14, 18, true, NAVY, { align: 'right' });
    text('Delivery Receipt', R, y + 28, 9, false, GREY, { align: 'right' });
    text('POD No.  ' + (pod.job || '-'), R, y + 48, 12, true, RED, { align: 'right' });
    text('Run date  ' + (pod.runDate ? pod.runDate.toLocaleDateString() : '-'), R, y + 62, 9, false, GREY, { align: 'right' });
    y += 76;
    text('Bashka Express LLC  |  Eagan, MN  |  USDOT 1930147  |  MC 1041182', L, y, 8.5, false, GREY);
    doc.setDrawColor.apply(doc, RED).setLineWidth(2).line(L, y + 8, R, y + 8);
    y += 22;

    var half = (W - 10) / 2;
    [['PICKUP (SHIPPER)', [pod.shipper, pod.pickup].filter(Boolean).join('\n'), L], ['DELIVERY (CONSIGNEE)', [pod.consignee, pod.drop].filter(Boolean).join('\n'), L + half + 10]].forEach(function (p) {
      bar(p[0], p[2], y, half);
      box(p[2], y + 18, half, 46);
      text(wrap(p[1], half - 16, 10.5).slice(0, 3), p[2] + 8, y + 34, 10.5);
    });
    y += 74;

    bar('SHIPMENT DETAILS', L, y, W);
    y += 18;
    cell('ROUTE / CUSTOMER', pod.customer || pod.route, L, y, W * 0.4, 40);
    cell('PO / BOL NO.', pod.reference || ' ', L + W * 0.4, y, W * 0.25, 40);
    cell('PIECES / PALLETS', pod.pieces || ' ', L + W * 0.65, y, W * 0.17, 40);
    cell('CONDITION', pod.condition || ' ', L + W * 0.82, y, W * 0.18, 40);
    y += 40;
    cell('DESCRIPTION OF FREIGHT', pod.freight || ' ', L, y, W * 0.75, 40);
    cell('WEIGHT', pod.weight || ' ', L + W * 0.75, y, W * 0.25, 40);
    y += 50;

    var notes = wrap(pod.notes || (pod.unsigned ? ' ' : 'None'), W - 16, 10);
    var nh = Math.max(40, notes.length * 12 + 26);
    if (y + nh > 470) { notes = notes.slice(0, 12); nh = notes.length * 12 + 26; }
    box(L, y, W, nh);
    text('EXCEPTIONS / NOTES', L + 8, y + 13, 7.5, true, GREY);
    text(notes, L + 8, y + 27, 10);
    y += nh + 10;

    bar('RECEIVER CONFIRMATION', L, y, W);
    y += 18;
    if (!pod.unsigned) {
      box(L, y, W, 24);
      text('Received the shipment described above in good order and condition, except as noted.', L + 8, y + 15, 9.5);
      y += 24;
    }
    cell('PRINTED NAME', pod.unsigned ? ' ' : pod.recipient, L, y, W / 2, 40);
    cell('DATE AND TIME SIGNED', pod.unsigned ? ' ' : pod.at.toLocaleString(), L + W / 2, y, W / 2, 40);
    y += 40;
    box(L, y, W, 84);
    text('SIGNATURE', L + 8, y + 13, 7.5, true, GREY);
    if (pod.sigs.length) fit(doc, await image(urlFor(pod.sigs[0])), L + 90, y + 5, 280, 74);
    y += 84;
    cell('GPS LOCATION AT SIGNING', pod.location || (pod.unsigned ? ' ' : 'Not available'), L, y, W, 40);
    y += 56;

    for (var i = 0; i < pod.photos.length; i++) {
      var col = i % 2;
      if (i === 0 || (col === 0 && y + 232 > 740)) {
        if (i > 0 || y + 250 > 740) { doc.addPage(); y = 40; }
        bar('DELIVERY PHOTOS  -  POD ' + (pod.job || ''), L, y, W);
        y += 28;
      }
      fit(doc, await image(urlFor(pod.photos[i])), L + col * (half + 10), y, half, 200);
      text('Photo ' + (i + 1) + ' of ' + pod.photos.length, L + col * (half + 10), y + 214, 8, false, GREY);
      if (col === 1) y += 232;
    }

    var pages = doc.getNumberOfPages();
    for (var n = 1; n <= pages; n++) {
      doc.setPage(n);
      text(pod.unsigned ? 'Delivery record from dispatch - unsigned' : 'Electronically signed delivery record', L, 768, 8, false, GREY);
      text('Page ' + n + ' of ' + pages, R, 768, 8, false, GREY, { align: 'right' });
    }
    return doc;
  };
})();
