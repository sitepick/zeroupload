/* ZeroUpload — shared UI. No frameworks, no build step. */
(function () {
  'use strict';

  var body = document.body;
  var assets = (body && body.dataset.assets) || '';
  var lang = (body && body.dataset.lang) || 'en';

  // ---- runtime strings (rendered by build.py into #zu-i18n) -----------------
  var dict = {};
  try {
    var node = document.getElementById('zu-i18n');
    if (node) dict = JSON.parse(node.textContent);
  } catch (e) { dict = {}; }

  function t(key, vars) {
    var s = dict[key] != null ? dict[key] : key;
    if (vars) {
      Object.keys(vars).forEach(function (k) {
        s = s.replace('{' + k + '}', vars[k]);
      });
    }
    return s;
  }

  var ZU = window.ZU = {
    lang: lang,
    assets: assets,
    t: t,
    vendor: function (name) { return assets + 'vendor/' + name; },
    // Escape text going into innerHTML.
    esc: function (s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    },
    fmtBytes: function (n) {
      if (n == null) return '';
      if (n < 1024) return n + ' B';
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
      return (n / 1024 / 1024).toFixed(1) + ' MB';
    },
    download: function (blobOrUrl, filename) {
      var url = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (typeof blobOrUrl !== 'string') {
        setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
      }
    },
    zip: function (entries) {
      // entries: [{name, blob}] -> resolves with a Blob; JSZip is loaded on demand
      return (window.JSZip ? Promise.resolve() : ZU.loadScript(ZU.vendor('jszip.min.js'))).then(function () {
        var zip = new window.JSZip();
        entries.forEach(function (it) { zip.file(it.name, it.blob); });
        return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
      });
    },
    baseName: function (name) {
      return String(name).replace(/\.[^./\\]+$/, '');
    },
    extFor: function (mime) {
      return ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
        'image/avif': 'avif', 'image/svg+xml': 'svg' })[mime] || 'img';
    },
    // Load a script once and resolve when ready.
    loadScript: function (src) {
      return new Promise(function (resolve, reject) {
        if (document.querySelector('script[data-src="' + src + '"]')) return resolve();
        var s = document.createElement('script');
        s.src = src;
        s.async = false;
        s.dataset.src = src;
        s.onload = function () { resolve(); };
        s.onerror = function () { reject(new Error('Failed to load ' + src)); };
        document.head.appendChild(s);
      });
    },
    error: function (el, msg) {
      if (!el) return;
      el.textContent = msg;
      el.hidden = false;
    },
    clearError: function (el) {
      if (!el) return;
      el.hidden = true;
      el.textContent = '';
    },
    setBusy: function (btn, busy, label) {
      if (!btn) return;
      if (busy) {
        if (!btn.dataset.label) btn.dataset.label = btn.textContent;
        btn.disabled = true;
        if (label) btn.textContent = label;
      } else {
        btn.disabled = false;
        if (btn.dataset.label) {
          btn.textContent = btn.dataset.label;
          delete btn.dataset.label;
        }
      }
    },
    // Parse "1-3, 5" into a zero-based index list, clamped to [1, total].
    parseRange: function (text, total) {
      var out = [];
      var seen = {};
      String(text || '').split(',').forEach(function (chunk) {
        var part = chunk.trim();
        if (!part) return;
        var m = part.match(/^(\d+)\s*(-|–|to)?\s*(\d+)?$/i);
        if (!m) throw new Error('bad range: ' + part);
        var a = parseInt(m[1], 10);
        var b = m[3] ? parseInt(m[3], 10) : a;
        if (!m[2]) b = a;
        if (a > b) { var tmp = a; a = b; b = tmp; }
        if (a < 1 || b > total) throw new Error('out of range: ' + part);
        for (var i = a; i <= b; i++) {
          if (!seen[i]) { seen[i] = 1; out.push(i - 1); }
        }
      });
      if (!out.length) throw new Error('empty range');
      return out;
    },
    pagesFromRanges: function (text, total) {
      // Like parseRange but keeps each comma group separate: [[0,1,2],[4]]
      var groups = [];
      String(text || '').split(',').forEach(function (chunk) {
        var part = chunk.trim();
        if (!part) return;
        groups.push(ZU.parseRange(part, total));
      });
      if (!groups.length) throw new Error('empty range');
      return groups;
    },
    guessMime: function (file) {
      if (file.type) return file.type;
      var n = (file.name || '').toLowerCase();
      if (/\.pdf$/.test(n)) return 'application/pdf';
      if (/\.(jpe?g)$/.test(n)) return 'image/jpeg';
      if (/\.png$/.test(n)) return 'image/png';
      if (/\.webp$/.test(n)) return 'image/webp';
      if (/\.avif$/.test(n)) return 'image/avif';
      if (/\.svg$/.test(n)) return 'image/svg+xml';
      if (/\.hei[cf]$/.test(n)) return 'image/heic';
      if (/\.gif$/.test(n)) return 'image/gif';
      return '';
    },
    // Read an image File/Blob into an HTMLImageElement (handles HEIC + SVG).
    loadImage: function (file) {
      var mime = ZU.guessMime(file);
      return ZU.toDrawable(file, mime).then(function (bmp) { return bmp; });
    },
    toDrawable: function (file, mime) {
      var isHeic = /hei[cf]/i.test(mime) || /\.hei[cf]$/i.test(file.name || '');
      var prep = Promise.resolve(file);
      if (isHeic) {
        prep = ZU.loadScript(ZU.vendor('heic2any.min.js')).then(function () {
          return window.heic2any({ blob: file, toType: 'image/png', quality: 1 });
        }).then(function (out) {
          return Array.isArray(out) ? out[0] : out;
        });
      }
      return prep.then(function (blob) {
        return ZU.decode(blob, mime);
      });
    },
    decode: function (blob, mime) {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(blob);
        var img = new Image();
        img.onload = function () {
          // For SVG without intrinsic size, fall back to a sensible box.
          if (!img.naturalWidth || !img.naturalHeight) {
            resolve({ image: img, width: 512, height: 512, url: url, mime: mime });
            return;
          }
          resolve({ image: img, width: img.naturalWidth, height: img.naturalHeight, url: url, mime: mime });
        };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode failed')); };
        img.src = url;
      });
    },
    canvasEncode: function (canvas, mime, quality) {
      return new Promise(function (resolve, reject) {
        canvas.toBlob(function (blob) {
          if (!blob) return reject(new Error('encode failed'));
          if (mime !== 'image/png' && blob.type && blob.type !== mime) {
            return reject(new Error('unsupported: ' + mime));
          }
          resolve(blob);
        }, mime, quality);
      });
    },
    supportsType: function (mime) {
      try {
        var c = document.createElement('canvas');
        c.width = c.height = 2;
        return c.toDataURL(mime).indexOf('data:' + mime) === 0;
      } catch (e) { return false; }
    }
  };

  // ---- language switcher: close on outside click / Escape -------------------
  document.addEventListener('click', function (e) {
    document.querySelectorAll('details.lang-switch[open]').forEach(function (d) {
      if (!d.contains(e.target)) d.open = false;
    });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      document.querySelectorAll('details.lang-switch[open]').forEach(function (d) { d.open = false; });
    }
  });

  // ---- generic dropzone wiring ---------------------------------------------
  // Tools call ZU.dropzone(input, onFiles). Handles click, keyboard, drag&drop.
  ZU.dropzone = function (input, onFiles) {
    var zone = input.closest('.dropzone') || document.getElementById('dropzone');
    if (!zone) return;
    var pick = function () { input.click(); };
    zone.addEventListener('click', pick);
    zone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); }
    });
    ['dragenter', 'dragover'].forEach(function (ev) {
      zone.addEventListener(ev, function (e) {
        e.preventDefault();
        e.stopPropagation();
        zone.classList.add('is-over');
      });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      zone.addEventListener(ev, function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (ev === 'dragleave' && zone.contains(e.relatedTarget)) return;
        zone.classList.remove('is-over');
      });
    });
    zone.addEventListener('drop', function (e) {
      var files = e.dataTransfer && e.dataTransfer.files;
      if (files && files.length) onFiles(Array.prototype.slice.call(files));
    });
    input.addEventListener('change', function () {
      if (input.files && input.files.length) {
        onFiles(Array.prototype.slice.call(input.files));
        input.value = '';
      }
    });
  };

  // ---- step numbers already static; mark JS-capable pages ------------------
  document.documentElement.classList.add('js');
})();
