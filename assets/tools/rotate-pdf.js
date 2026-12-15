/* Rotate PDF pages permanently (pdf-lib). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var input = $('fileInput');
  if (!input || !window.ZU) return;

  var state = { doc: null, total: 0, name: 'document' };
  var err = $('err'), panel = $('panel');

  function fail(msg) { ZU.error(err, msg); ZU.setBusy($('rotateBtn'), false); }

  ZU.dropzone(input, function (files) {
    var file = files[0];
    if (!file) return;
    if (!/pdf$/i.test(file.name) && file.type !== 'application/pdf') return fail(ZU.t('invalid_pdf'));
    ZU.clearError(err);
    state.name = ZU.baseName(file.name);
    ZU.loadScript(ZU.vendor('pdf-lib.min.js')).then(function () {
      return file.arrayBuffer();
    }).then(function (buf) {
      return window.PDFLib.PDFDocument.load(buf, { ignoreEncryption: false });
    }).then(function (doc) {
      state.doc = doc;
      state.total = doc.getPageCount();
      $('fileName').textContent = file.name;
      $('pageCount').textContent = '· ' + ZU.t('pages', { n: state.total });
      panel.hidden = false;
      $('dropzone').hidden = true;
      chips([]);
    }).catch(function (e) {
      fail(ZU.t('failed', { msg: (e && e.message) || 'PDF' }));
    });
  });

  function chips(selected) {
    var grid = $('pageGrid');
    grid.innerHTML = '';
    var set = {};
    selected.forEach(function (i) { set[i] = 1; });
    for (var p = 1; p <= state.total; p++) {
      var card = document.createElement('div');
      card.className = 'page-card';
      var body = document.createElement('div');
      body.className = 'pc-body';
      var label = document.createElement('span');
      label.className = 'pc-label';
      label.textContent = 'p.' + p;
      var mark = document.createElement('span');
      mark.className = 'pc-dl';
      mark.style.cursor = 'default';
      mark.textContent = set[p - 1] ? '✓' : '';
      body.appendChild(label);
      body.appendChild(mark);
      card.appendChild(body);
      grid.appendChild(card);
    }
  }

  $('range').addEventListener('input', function () {
    if (!state.total) return;
    var text = this.value.trim();
    if (!text) return chips([]);
    try { chips(ZU.parseRange(text, state.total)); } catch (e) { /* typing */ }
  });

  $('rotateBtn').addEventListener('click', function () {
    if (!state.doc) return fail(ZU.t('need_file'));
    var button = this;
    var delta = parseInt($('angle').value, 10) || 90;
    var text = $('range').value.trim();
    var idx;
    try {
      idx = text ? ZU.parseRange(text, state.total) : state.doc.getPageIndices();
    } catch (e) {
      return fail(ZU.t('bad_range'));
    }
    ZU.clearError(err);
    ZU.setBusy(button, true, ZU.t('rotating'));
    try {
      var degrees = window.PDFLib.degrees;
      idx.forEach(function (i) {
        var page = state.doc.getPage(i);
        var current = page.getRotation().angle || 0;
        page.setRotation(degrees(((current + delta) % 360 + 360) % 360));
      });
    } catch (e) {
      return fail(ZU.t('failed', { msg: (e && e.message) || 'rotate' }));
    }
    state.doc.save().then(function (bytes) {
      ZU.download(new Blob([bytes], { type: 'application/pdf' }), state.name + '-rotated.pdf');
      $('summary').textContent = ZU.t('done') + ' · ' + idx.length;
      ZU.setBusy(button, false);
    }).catch(function (e) {
      fail(ZU.t('failed', { msg: (e && e.message) || 'save' }));
    });
  });

  $('resetBtn').addEventListener('click', function () {
    state = { doc: null, total: 0, name: 'document' };
    panel.hidden = true;
    $('dropzone').hidden = false;
    $('pageGrid').innerHTML = '';
    $('summary').textContent = '';
    ZU.clearError(err);
  });
})();
