/* PDF -> JPG/PNG. Runs entirely in the tab: pdf.js renders, canvas encodes. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var input = $('fileInput');
  if (!input || !window.ZU) return;

  var state = { pdf: null, pages: [], blobs: [], name: 'document', busy: false, sig: '', pending: false };
  function sig() { return [$('format').value, $('scale').value, $('quality').value].join('|'); }
  var err = $('err'), panel = $('panel');

  function fail(msg) { ZU.error(err, msg); ZU.setBusy($('zipBtn'), false); state.busy = false; }

  ZU.dropzone(input, function (files) {
    var file = files[0];
    if (!file) return;
    if (!/pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      return fail(ZU.t('invalid_pdf'));
    }
    open(file);
  });

  function open(file) {
    ZU.clearError(err);
    state.name = ZU.baseName(file.name);
    var bufPromise = file.arrayBuffer ? file.arrayBuffer() : readAsArrayBuffer(file);
    bufPromise.then(function (buf) {
      if (!window.pdfjsLib) {
        return ZU.loadScript(ZU.vendor('pdf.min.js')).then(function () {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = ZU.vendor('pdf.worker.min.js');
        }).then(function () { return buf; });
      }
      return buf;
    }).then(function (buf) {
      return window.pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    }).then(function (pdf) {
      state.pdf = pdf;
      $('fileName').textContent = file.name;
      $('pageCount').textContent = '· ' + ZU.t('pages', { n: pdf.numPages });
      panel.hidden = false;
      $('dropzone').hidden = true;
      return renderAll();
    }).catch(function (e) {
      fail(e && e.name === 'PasswordException' ? ZU.t('invalid_pdf') : ZU.t('failed', { msg: (e && e.message) || 'PDF' }));
    });
  }

  function readAsArrayBuffer(file) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { res(r.result); };
      r.onerror = function () { rej(new Error('read failed')); };
      r.readAsArrayBuffer(file);
    });
  }

  function renderAll() {
    if (state.busy) { state.pending = true; return; }
    state.busy = true;
    state.pending = false;
    state.sig = sig();
    ZU.clearError(err);
    var fmt = $('format').value === 'png' ? 'image/png' : 'image/jpeg';
    var quality = parseInt($('quality').value, 10) / 100;
    var scale = parseFloat($('scale').value) || 2;
    var grid = $('pageGrid');
    grid.innerHTML = '';
    state.blobs = [];
    var progress = $('progress'), bar = $('bar'), ptxt = $('progressText');
    progress.hidden = false;
    ZU.setBusy($('zipBtn'), true, ZU.t('working'));
    var total = state.pdf.numPages;
    var i = 0;

    function next() {
      if (i >= total) {
        progress.hidden = true;
        ZU.setBusy($('zipBtn'), false);
        $('summary').textContent = ZU.t('pages', { n: total });
        state.busy = false;
        // options may have changed while rendering — redo with the new ones
        if (sig() !== state.sig) renderAll();
        return;
      }
      var pageNo = i + 1;
      i++;
      ptxt.textContent = ZU.t('rendering', { i: pageNo, n: total });
      bar.style.width = Math.round((pageNo / total) * 100) + '%';
      state.pdf.getPage(pageNo).then(function (page) {
        var viewport = page.getViewport({ scale: scale });
        var canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        var ctx = canvas.getContext('2d', { alpha: fmt === 'image/png' });
        if (fmt === 'image/jpeg') {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        return page.render({ canvasContext: ctx, viewport: viewport }).promise.then(function () {
          return new Promise(function (res) {
            canvas.toBlob(function (blob) { res({ blob: blob, canvas: canvas, pageNo: pageNo }); },
              fmt, quality);
          });
        });
      }).then(function (out) {
        if (!out.blob) throw new Error('encode failed');
        state.blobs.push(out.blob);
        grid.appendChild(card(out, fmt));
        next();
      }).catch(function (e) {
        fail(ZU.t('failed', { msg: (e && e.message) || 'render' }));
      });
    }
    next();
  }

  function card(out, fmt) {
    var ext = fmt === 'image/png' ? 'png' : 'jpg';
    var wrap = document.createElement('div');
    wrap.className = 'page-card';
    var img = document.createElement('img');
    img.className = 'pc-canvas';
    img.loading = 'lazy';
    img.alt = ZU.t('pages', { n: out.pageNo });
    img.src = out.canvas.toDataURL('image/jpeg', 0.7);
    var body = document.createElement('div');
    body.className = 'pc-body';
    var label = document.createElement('span');
    label.className = 'pc-label';
    label.textContent = 'p.' + out.pageNo;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pc-dl';
    btn.textContent = '↓';
    btn.setAttribute('aria-label', ZU.t('download_start') + ' p.' + out.pageNo);
    btn.addEventListener('click', function () {
      ZU.download(out.blob, state.name + '-p' + out.pageNo + '.' + ext);
    });
    body.appendChild(label);
    body.appendChild(btn);
    wrap.appendChild(img);
    wrap.appendChild(body);
    return wrap;
  }

  $('format').addEventListener('change', function () {
    $('qualityField').style.display = $('format').value === 'png' ? 'none' : '';
    if (state.pdf) renderAll();
  });
  $('scale').addEventListener('change', function () { if (state.pdf) renderAll(); });
  var qTimer = null;
  $('quality').addEventListener('input', function () {
    $('qualityOut').textContent = this.value;
    clearTimeout(qTimer);
    qTimer = setTimeout(function () { if (state.pdf && $('format').value === 'jpg') renderAll(); }, 350);
  });
  $('zipBtn').addEventListener('click', function () {
    if (!state.blobs.length) return;
    var ext = $('format').value === 'png' ? 'png' : 'jpg';
    ZU.setBusy(this, true, ZU.t('zip'));
    var items = state.blobs.map(function (b, idx) {
      return { name: state.name + '-p' + (idx + 1) + '.' + ext, blob: b };
    });
    ZU.zip(items).then(function (blob) {
      ZU.download(blob, state.name + '-' + ext + '.zip');
      ZU.setBusy($('zipBtn'), false);
    }).catch(function (e) { fail(ZU.t('failed', { msg: (e && e.message) || 'zip' })); });
  });
  $('resetBtn').addEventListener('click', function () {
    state = { pdf: null, pages: [], blobs: [], name: 'document', busy: false };
    panel.hidden = true;
    $('dropzone').hidden = false;
    $('pageGrid').innerHTML = '';
    ZU.clearError(err);
    $('summary').textContent = '';
  });
})();
