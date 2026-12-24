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
    var y = 48;
    try { fit(doc, await image('/driver-icon-192.png'), 48, y - 8, 44, 44); } catch (e) {}
    doc.setFont('helvetica', 'bold').setFontSize(18).setTextColor(20, 33, 61).text('BASHKA EXPRESS LLC', 102, y + 10);
    doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(90).text('USDOT 1930147  |  MC 1041182', 102, y + 26);
    doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(20).text('PROOF OF DELIVERY', 564, y + 10, { align: 'right' });
    y += 48;
    doc.setDrawColor(200, 16, 46).setLineWidth(2).line(48, y, 564, y);
    y += 26;
    function row(label, value) {
      if (!value) return;
      var lines = doc.setFont('helvetica', 'normal').setFontSize(11).splitTextToSize(String(value), 370);
      if (y + lines.length * 14 > 744) { doc.addPage(); y = 56; }
      doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(110).text(label, 48, y);
      doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(20).text(lines, 180, y);
      y += lines.length * 14 + 8;
    }
    row('POD number', pod.job);
    row('Run date', pod.runDate && pod.runDate.toLocaleDateString());
    row('Route / customer', pod.customer || pod.route);
    row('Pickup', pod.pickup);
    row('Drop-off', pod.drop);
    row('Received by', pod.recipient);
    row('Signed', pod.at.toLocaleString());
    row('Location', pod.location);
    row('Notes', pod.notes);
    if (pod.sigs.length) {
      if (y > 640) { doc.addPage(); y = 56; }
      doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(110).text("Receiver's signature", 48, y + 4);
      fit(doc, await image(urlFor(pod.sigs[0])), 180, y - 8, 260, 80);
      y += 86;
    }
    for (var i = 0; i < pod.photos.length; i++) {
      var col = i % 2;
      if (col === 0 && (i > 0 ? y + 240 > 750 : y + 200 > 750)) { doc.addPage(); y = 56; }
      fit(doc, await image(urlFor(pod.photos[i])), 48 + col * 264, y, 252, 230);
      if (col === 1 || i === pod.photos.length - 1) y += 240;
    }
    return doc;
  };
})();
