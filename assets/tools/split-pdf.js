/* Split / extract PDF pages (pdf-lib). Pages are copied, never re-rendered. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var input = $('fileInput');
  if (!input || !window.ZU) return;

  var state = { doc: null, total: 0, name: 'document', buf: null };
  var err = $('err'), panel = $('panel');

  function fail(msg) { ZU.error(err, msg); ZU.setBusy($('splitBtn'), false); }

  ZU.dropzone(input, function (files) {
    var file = files[0];
    if (!file) return;
    if (!/pdf$/i.test(file.name) && file.type !== 'application/pdf') return fail(ZU.t('invalid_pdf'));
    ZU.clearError(err);
    state.name = ZU.baseName(file.name);
    ZU.loadScript(ZU.vendor('pdf-lib.min.js')).then(function () {
      return file.arrayBuffer();
    }).then(function (buf) {
      state.buf = buf;
      return window.PDFLib.PDFDocument.load(buf, { ignoreEncryption: false });
    }).then(function (doc) {
      state.doc = doc;
      state.total = doc.getPageCount();
      $('fileName').textContent = file.name;
      $('pageCount').textContent = '· ' + ZU.t('pages', { n: state.total });
      panel.hidden = false;
      $('dropzone').hidden = true;
      $('range').value = state.total > 1 ? '1-' + Math.min(state.total, 3) : '1';
      renderChips([]);
    }).catch(function (e) {
      fail(ZU.t('failed', { msg: (e && e.message) || 'PDF' }));
    });
  });

  function renderChips(selected) {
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

  function indices() {
    var text = $('range').value.trim();
    if (!text) {
      var all = [];
      for (var i = 0; i < state.total; i++) all.push(i);
      return all;
    }
    return ZU.parseRange(text, state.total);
  }

  $('range').addEventListener('input', function () {
    if (!state.total) return;
    try {
      renderChips(indices());
      ZU.clearError(err);
    } catch (e) { /* keep quiet while typing */ }
  });

  $('splitBtn').addEventListener('click', function () {
    if (!state.doc) return fail(ZU.t('need_file'));
    var button = this;
    var idx;
    try {
      idx = indices();
    } catch (e) {
      return fail(ZU.t('bad_range'));
    }
    if (!idx.length) return fail(ZU.t('bad_range'));
    var mode = $('mode').value;
    ZU.clearError(err);
    ZU.setBusy(button, true, ZU.t('splitting'));
    var PDFDocument = window.PDFLib.PDFDocument;

    function makeDoc(pageIdx) {
      return PDFDocument.create().then(function (out) {
        return out.copyPages(state.doc, pageIdx).then(function (pages) {
          pages.forEach(function (p) { out.addPage(p); });
          return out.save();
        });
      });
    }

    var work;
    if (mode === 'one') {
      work = makeDoc(idx).then(function (bytes) {
        ZU.download(new Blob([bytes], { type: 'application/pdf' }), zipName(idx));
        return { count: 1 };
      });
    } else {
      var groups;
      if (mode === 'perPage') {
        groups = idx.map(function (i) { return [i]; });
      } else {
        try {
          groups = ZU.pagesFromRanges($('range').value, state.total);
        } catch (e) {
          ZU.setBusy(button, false);
          return fail(ZU.t('bad_range'));
        }
      }
      work = groups.reduce(function (chain, group) {
        return chain.then(function (acc) {
          return makeDoc(group).then(function (bytes) {
            acc.push({ name: zipName(group), blob: new Blob([bytes], { type: 'application/pdf' }) });
            return acc;
          });
        });
      }, Promise.resolve([])).then(function (files) {
        return ZU.zip(files).then(function (blob) {
          ZU.download(blob, state.name + '-split.zip');
          return { count: files.length };
        });
      });
    }

    work.then(function (res) {
      $('summary').textContent = ZU.t('done') + ' · ' + res.count;
      ZU.setBusy(button, false);
    }).catch(function (e) {
      fail(ZU.t('failed', { msg: (e && e.message) || 'split' }));
    });
  });

  function zipName(pageIdx) {
    var parts = [];
    var start = null, prev = null;
    pageIdx.forEach(function (i) {
      var p = i + 1;
      if (start === null) { start = p; prev = p; return; }
      if (p === prev + 1) { prev = p; return; }
      parts.push(start === prev ? String(start) : start + '-' + prev);
      start = p; prev = p;
    });
    if (start !== null) parts.push(start === prev ? String(start) : start + '-' + prev);
    return state.name + '-p' + parts.join('_') + '.pdf';
  }

  $('resetBtn').addEventListener('click', function () {
    state = { doc: null, total: 0, name: 'document', buf: null };
    panel.hidden = true;
    $('dropzone').hidden = false;
    $('pageGrid').innerHTML = '';
    $('summary').textContent = '';
    ZU.clearError(err);
  });
})();
