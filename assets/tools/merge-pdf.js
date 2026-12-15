/* Merge PDFs with pdf-lib — page objects are copied, nothing is re-rendered. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var input = $('fileInput');
  if (!input || !window.ZU) return;

  var items = [];
  var err = $('err'), panel = $('panel'), list = $('fileList'), seq = 0;

  function fail(msg) { ZU.error(err, msg); }

  ZU.dropzone(input, function (files) {
    ZU.clearError(err);
    files.forEach(function (file) {
      if (!/pdf$/i.test(file.name) && file.type !== 'application/pdf') {
        return fail(ZU.t('invalid_pdf') + ' ' + file.name);
      }
      var item = { file: file, id: ++seq, pages: null };
      items.push(item);
      count(item);
    });
    render();
  });

  function count(item) {
    ZU.loadScript(ZU.vendor('pdf-lib.min.js')).then(function () {
      return item.file.arrayBuffer();
    }).then(function (buf) {
      return window.PDFLib.PDFDocument.load(buf, { ignoreEncryption: true, updateMetadata: false });
    }).then(function (doc) {
      item.pages = doc.getPageCount();
      render();
    }).catch(function () {
      item.pages = -1;
      render();
    });
  }

  function render() {
    panel.hidden = items.length === 0;
    var dz = $('dropzone');
    if (dz) dz.classList.toggle('dropzone-compact', items.length > 0);
    list.innerHTML = '';
    items.forEach(function (item, idx) {
      var li = document.createElement('li');
      li.className = 'file-item';

      var badge = document.createElement('span');
      badge.className = 'thumb';
      badge.style.display = 'flex';
      badge.style.alignItems = 'center';
      badge.style.justifyContent = 'center';
      badge.style.fontSize = '.7rem';
      badge.style.fontWeight = '800';
      badge.textContent = item.pages > 0 ? item.pages : 'PDF';

      var name = document.createElement('span');
      name.className = 'fi-name';
      name.textContent = item.file.name;

      var size = document.createElement('span');
      size.className = 'fi-size';
      size.textContent = ZU.fmtBytes(item.file.size);

      var acts = document.createElement('span');
      acts.className = 'fi-actions';
      acts.appendChild(btn('↑', 'up', function () { move(idx, -1); }, idx === 0));
      acts.appendChild(btn('↓', 'down', function () { move(idx, 1); }, idx === items.length - 1));
      acts.appendChild(btn('✕', 'remove', function () { items.splice(idx, 1); render(); }, false));

      li.appendChild(badge);
      li.appendChild(name);
      li.appendChild(size);
      li.appendChild(acts);
      list.appendChild(li);
    });
    var total = items.reduce(function (n, i) { return n + (i.pages > 0 ? i.pages : 0); }, 0);
    $('summary').textContent = items.length
      ? ZU.t('files_selected', { n: items.length }) + (total ? ' · ' + ZU.t('pages', { n: total }) : '')
      : '';
  }

  function btn(label, aria, fn, disabled) {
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
    var t = items[idx]; items[idx] = items[to]; items[to] = t;
    render();
  }

  $('mergeBtn').addEventListener('click', function () {
    if (items.length < 2) return fail(ZU.t('need_file'));
    var button = this;
    ZU.clearError(err);
    ZU.setBusy(button, true, ZU.t('merging'));
    ZU.loadScript(ZU.vendor('pdf-lib.min.js')).then(function () {
      return window.PDFLib.PDFDocument.create();
    }).then(function (out) {
      return items.reduce(function (chain, item) {
        return chain.then(function () {
          return item.file.arrayBuffer().then(function (buf) {
            return window.PDFLib.PDFDocument.load(buf, { ignoreEncryption: false });
          }).then(function (src) {
            return out.copyPages(src, src.getPageIndices()).then(function (pages) {
              pages.forEach(function (p) { out.addPage(p); });
            });
          });
        });
      }, Promise.resolve()).then(function () { return out.save(); });
    }).then(function (bytes) {
      ZU.download(new Blob([bytes], { type: 'application/pdf' }),
        ZU.baseName(items[0].file.name) + '-merged.pdf');
      $('summary').textContent = ZU.t('merged', { n: items.reduce(function (n, i) { return n + (i.pages > 0 ? i.pages : 0); }, 0) });
      ZU.setBusy(button, false);
    }).catch(function (e) {
      var msg = e && /encrypt/i.test(String(e.message)) ? ZU.t('invalid_pdf') : ZU.t('failed', { msg: (e && e.message) || 'merge' });
      fail(msg);
      ZU.setBusy(button, false);
    });
  });

  $('resetBtn').addEventListener('click', function () {
    items = [];
    render();
    ZU.clearError(err);
  });
})();
