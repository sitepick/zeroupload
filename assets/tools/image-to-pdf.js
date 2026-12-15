/* Images -> single PDF with pdf-lib. Thumbnails + reordering happen locally. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var input = $('fileInput');
  if (!input || !window.ZU) return;

  var items = [];            // {file, id, url, w, h}
  var err = $('err'), panel = $('panel'), list = $('fileList');
  var seq = 0;

  function fail(msg) { ZU.error(err, msg); }

  ZU.dropzone(input, function (files) {
    ZU.clearError(err);
    files.forEach(function (file) {
      var mime = ZU.guessMime(file);
      if (!/^image\//.test(mime) && !/hei[cf]/i.test(mime)) {
        return fail(ZU.t('unsupported') + ' ' + file.name);
      }
      var item = { file: file, id: ++seq, url: URL.createObjectURL(file), w: 0, h: 0 };
      items.push(item);
      if (mime !== 'image/heic' && mime !== 'image/heif') {
        var img = new Image();
        img.onload = function () { item.w = img.naturalWidth; item.h = img.naturalHeight; };
        img.src = item.url;
      }
    });
    render();
  });

  function render() {
    panel.hidden = items.length === 0;
    list.innerHTML = '';
    items.forEach(function (item, idx) {
      var li = document.createElement('li');
      li.className = 'file-item';

      var img = document.createElement('img');
      img.className = 'thumb';
      img.alt = '';
      img.src = item.url;
      img.loading = 'lazy';

      var name = document.createElement('span');
      name.className = 'fi-name';
      name.textContent = item.file.name;

      var size = document.createElement('span');
      size.className = 'fi-size';
      size.textContent = (idx + 1) + '/' + items.length + ' · ' + ZU.fmtBytes(item.file.size);

      var acts = document.createElement('span');
      acts.className = 'fi-actions';
      acts.appendChild(iconBtn('↑', 'move up', function () { move(idx, -1); }, idx === 0));
      acts.appendChild(iconBtn('↓', 'move down', function () { move(idx, 1); }, idx === items.length - 1));
      acts.appendChild(iconBtn('✕', 'remove', function () { remove(idx); }, false));

      li.appendChild(img);
      li.appendChild(name);
      li.appendChild(size);
      li.appendChild(acts);
      list.appendChild(li);
    });
    $('summary').textContent = items.length ? ZU.t('files_selected', { n: items.length }) : '';
  }

  function iconBtn(label, aria, fn, disabled) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'icon-btn';
    b.textContent = label;
    b.setAttribute('aria-label', aria);
    b.disabled = !!disabled;
    b.addEventListener('click', fn);
    return b;
  }

  function move(idx, delta) {
    var to = idx + delta;
    if (to < 0 || to >= items.length) return;
    var t = items[idx];
    items[idx] = items[to];
    items[to] = t;
    render();
  }

  function remove(idx) {
    URL.revokeObjectURL(items[idx].url);
    items.splice(idx, 1);
    render();
    ZU.clearError(err);
  }

  function embed(doc, file) {
    var mime = ZU.guessMime(file);
    var toBytes = function (blob) {
      return blob.arrayBuffer ? blob.arrayBuffer() : new Promise(function (res, rej) {
        var r = new FileReader();
        r.onload = function () { res(r.result); };
        r.onerror = function () { rej(new Error('read')); };
        r.readAsArrayBuffer(blob);
      });
    };
    if (mime === 'image/jpeg') return toBytes(file).then(function (b) { return doc.embedJpg(b); });
    if (mime === 'image/png') return toBytes(file).then(function (b) { return doc.embedPng(b); });
    // WebP / HEIC / GIF / SVG → draw once, embed as JPEG (PDF has no WebP).
    return ZU.toDrawable(file, mime).then(function (dec) {
      var canvas = document.createElement('canvas');
      canvas.width = dec.width;
      canvas.height = dec.height;
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(dec.image, 0, 0, dec.width, dec.height);
      URL.revokeObjectURL(dec.url);
      return ZU.canvasEncode(canvas, 'image/jpeg', 0.92).then(toBytes).then(function (b) {
        return doc.embedJpg(b);
      });
    });
  }

  var MM = 72 / 25.4;                   // points per millimetre
  var SIZES = { a4: [595.28, 841.89], letter: [612, 792] };

  $('createBtn').addEventListener('click', function () {
    if (!items.length) return fail(ZU.t('need_file'));
    var btn = this;
    ZU.clearError(err);
    ZU.setBusy(btn, true, ZU.t('creating'));
    ZU.loadScript(ZU.vendor('pdf-lib.min.js')).then(function () {
      var PDFDocument = window.PDFLib.PDFDocument;
      return PDFDocument.create().then(function (doc) {
        var sizeKey = $('pageSize').value;
        var margin = parseFloat($('margin').value) * MM;
        return items.reduce(function (chain, item) {
          return chain.then(function () {
            return embed(doc, item.file).then(function (emb) {
              var iw = item.w || emb.width;
              var ih = item.h || emb.height;
              if (sizeKey === 'fit') {
                var page = doc.addPage([Math.max(24, iw * 0.75), Math.max(24, ih * 0.75)]);
                page.drawImage(emb, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
                return;
              }
              var base = SIZES[sizeKey] || SIZES.a4;
              var landscape = iw > ih;
              var pw = landscape ? base[1] : base[0];
              var ph = landscape ? base[0] : base[1];
              var page2 = doc.addPage([pw, ph]);
              var availW = Math.max(1, pw - margin * 2);
              var availH = Math.max(1, ph - margin * 2);
              var scale = Math.min(availW / iw, availH / ih);
              var dw = iw * scale;
              var dh = ih * scale;
              page2.drawImage(emb, {
                x: (pw - dw) / 2,
                y: (ph - dh) / 2,
                width: dw,
                height: dh
              });
            });
          });
        }, Promise.resolve()).then(function () {
          return doc.save();
        });
      });
    }).then(function (bytes) {
      ZU.download(new Blob([bytes], { type: 'application/pdf' }), suggestName() + '.pdf');
      $('summary').textContent = ZU.t('done');
      ZU.setBusy(btn, false);
    }).catch(function (e) {
      fail(ZU.t('failed', { msg: (e && e.message) || 'pdf' }));
      ZU.setBusy(btn, false);
    });
  });

  function suggestName() {
    if (items.length === 1) return ZU.baseName(items[0].file.name);
    return ZU.baseName(items[0].file.name) + '-' + items.length;
  }

  $('resetBtn').addEventListener('click', function () {
    items.forEach(function (i) { URL.revokeObjectURL(i.url); });
    items = [];
    render();
    ZU.clearError(err);
  });
})();
