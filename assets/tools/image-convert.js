/* Bulk image format conversion (canvas + heic2any). File names are preserved. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var input = $('fileInput');
  if (!input || !window.ZU) return;

  var items = [];   // {file, name, url, status, blob, outName}
  var err = $('err'), panel = $('panel'), list = $('fileList'), seq = 0;

  function fail(msg) { ZU.error(err, msg); }

  // AVIF encoders are not universal: check once, then disable the option.
  if (!ZU.supportsType('image/avif')) {
    var opt = $('target').querySelector('option[value="image/avif"]');
    if (opt) {
      opt.disabled = true;
      opt.textContent = opt.textContent + ' — ' + 'n/a';
    }
    $('target').addEventListener('change', function () {
      if (this.value === 'image/avif') {
        this.value = 'image/webp';
        fail(ZU.t('no_avif'));
      }
    });
  }

  ZU.dropzone(input, function (files) {
    ZU.clearError(err);
    files.forEach(function (file) {
      var mime = ZU.guessMime(file);
      if (!/^image\//.test(mime) && !/hei[cf]/i.test(mime)) {
        return fail(ZU.t('unsupported') + ' ' + file.name);
      }
      items.push({
        file: file,
        name: file.name,
        url: URL.createObjectURL(file),
        status: '',
        blob: null,
        outName: ''
      });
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
      img.loading = 'lazy';
      img.src = item.url;
      img.onerror = function () {
        var tag = document.createElement('span');
        tag.className = 'thumb';
        tag.style.display = 'flex';
        tag.style.alignItems = 'center';
        tag.style.justifyContent = 'center';
        tag.style.fontSize = '.62rem';
        tag.style.fontWeight = '800';
        tag.textContent = (item.name.split('.').pop() || 'IMG').toUpperCase().slice(0, 4);
        if (img.parentNode) img.parentNode.replaceChild(tag, img);
      };

      var name = document.createElement('span');
      name.className = 'fi-name';
      name.textContent = item.outName || item.name;

      var status = document.createElement('span');
      status.className = 'status' + (item.blob ? ' ok' : (item.status === ZU.t('failed', { msg: '' }) ? ' bad' : ''));
      status.textContent = item.status || ZU.fmtBytes(item.file.size);

      var acts = document.createElement('span');
      acts.className = 'fi-actions';
      var dl = document.createElement('button');
      dl.type = 'button';
      dl.className = 'icon-btn';
      dl.textContent = '↓';
      dl.setAttribute('aria-label', 'download');
      dl.disabled = !item.blob;
      dl.addEventListener('click', function () {
        if (item.blob) ZU.download(item.blob, item.outName);
      });
      var rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'icon-btn';
      rm.textContent = '✕';
      rm.setAttribute('aria-label', 'remove');
      rm.addEventListener('click', function () {
        URL.revokeObjectURL(item.url);
        items.splice(idx, 1);
        render();
      });
      acts.appendChild(dl);
      acts.appendChild(rm);

      li.appendChild(img);
      li.appendChild(name);
      li.appendChild(status);
      li.appendChild(acts);
      list.appendChild(li);
    });
    $('summary').textContent = items.length ? ZU.t('files_selected', { n: items.length }) : '';
  }

  function targetMime() { return $('target').value; }

  function outNameFor(file, mime, used) {
    var base = ZU.baseName(file.name) + '.' + ZU.extFor(mime);
    if (!used) return base;
    if (!used[base]) { used[base] = 1; return base; }
    var stem = ZU.baseName(file.name);
    var ext = ZU.extFor(mime);
    var n = 2;
    while (used[stem + '-' + n + '.' + ext]) n++;
    var name = stem + '-' + n + '.' + ext;
    used[name] = 1;
    return name;
  }

  function convertOne(item, mime, quality, bg) {
    return ZU.toDrawable(item.file, ZU.guessMime(item.file)).then(function (dec) {
      var w = dec.width;
      var h = dec.height;
      if (mime === 'image/svg+xml') {
        // Wrap: raster -> SVG container (no vectorisation of a photo).
        return ZU.canvasEncode(canvasFrom(dec, w, h, 'keep', '#ffffff'), 'image/png').then(function (png) {
          return blobToDataUrl(png).then(function (dataUrl) {
            var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h +
              '" viewBox="0 0 ' + w + ' ' + h + '"><image href="' + dataUrl +
              '" width="' + w + '" height="' + h + '"/></svg>';
            return new Blob([svg], { type: 'image/svg+xml' });
          });
        });
      }
      var canvas = canvasFrom(dec, w, h, mime === 'image/jpeg' ? bg : 'keep', '#ffffff');
      return ZU.canvasEncode(canvas, mime, quality);
    });
  }

  function canvasFrom(dec, w, h, bg, fallback) {
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    if (bg && bg !== 'keep') {
      ctx.fillStyle = bg === 'black' ? '#000000' : (bg || fallback);
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(dec.image, 0, 0, w, h);
    if (dec.url) URL.revokeObjectURL(dec.url);
    return canvas;
  }

  function blobToDataUrl(blob) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { res(r.result); };
      r.onerror = function () { rej(new Error('read')); };
      r.readAsDataURL(blob);
    });
  }

  $('qualityField').style.display = '';

  $('convertBtn').addEventListener('click', function () {
    if (!items.length) return fail(ZU.t('need_file'));
    var button = this;
    var mime = targetMime();
    var quality = parseInt($('quality').value, 10) / 100;
    var bg = $('bg').value;
    if (mime === 'image/avif' && !ZU.supportsType('image/avif')) return fail(ZU.t('no_avif'));
    ZU.clearError(err);
    ZU.setBusy(button, true, ZU.t('working'));
    zipBtn.disabled = true;
    var done = 0;
    var used = {};

    items.reduce(function (chain, item) {
      return chain.then(function () {
        item.status = ZU.t('working');
        render();
        return convertOne(item, mime, quality, bg).then(function (blob) {
          item.blob = blob;
          item.outName = outNameFor(item.file, mime, used);
          item.status = ZU.fmtBytes(blob.size);
          done++;
        }).catch(function (e) {
          item.blob = null;
          item.status = ZU.t('failed', { msg: '' }).trim();
          fail(ZU.t('invalid_image') + ' ' + item.name);
        }).then(render).then(syncZip);
      });
    }, Promise.resolve()).then(function () {
      ZU.setBusy(button, false);
      zipBtn.disabled = false;
      syncZip();
      $('summary').textContent = ZU.t('converted', { n: done });
    });
  });

  // ZIP of everything converted
  var zipBtn = $('zipBtn');
  zipBtn.addEventListener('click', function () {
    var ready = items.filter(function (i) { return i.blob; });
    if (!ready.length) return;
    ZU.setBusy(zipBtn, true, ZU.t('zip'));
    ZU.zip(ready.map(function (i) { return { name: i.outName, blob: i.blob }; })).then(function (blob) {
      ZU.download(blob, 'converted-images.zip');
      ZU.setBusy(zipBtn, false);
    }).catch(function (e) {
      fail(ZU.t('failed', { msg: (e && e.message) || 'zip' }));
      ZU.setBusy(zipBtn, false);
    });
  });

  // show the ZIP button once at least one file is converted
  function syncZip() {
    var ready = items.some(function (i) { return i.blob; });
    zipBtn.hidden = !ready;
  }

  var obs = new MutationObserver(syncZip);
  obs.observe(list, { childList: true, subtree: true });

  $('target').addEventListener('change', function () {
    $('qualityField').style.display = this.value === 'image/png' ? 'none' : '';
    $('bg').closest('.field').style.display = (this.value === 'image/jpeg') ? '' : 'none';
  });

  $('resetBtn').addEventListener('click', function () {
    items.forEach(function (i) { URL.revokeObjectURL(i.url); });
    items = [];
    render();
    ZU.clearError(err);
  });
})();
