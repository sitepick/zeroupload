/* JSON <-> CSV conversion with validation. Pure JS, RFC 4180 quoting. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var input = $('fileInput');
  if (!input || !window.ZU) return;

  var err = $('err'), panel = $('panel');
  var srcName = 'data';
  var last = { text: '', ext: 'csv' };

  ZU.dropzone(input, function (files) {
    var file = files[0];
    if (!file) return;
    srcName = ZU.baseName(file.name);
    var r = new FileReader();
    r.onload = function () {
      $('input').value = String(r.result || '');
      panel.hidden = false;
      if (/\.csv$/i.test(file.name)) $('target').value = 'json';
      if (/\.json$/i.test(file.name)) $('target').value = 'csv';
      convert();
    };
    r.readAsText(file, 'utf-8');
  });

  $('input').addEventListener('input', function () {
    if (!this.value.trim()) {
      $('output').value = '';
      $('downloadBtn').disabled = true;
    }
  });

  function delim() {
    var v = $('delimiter').value;
    return v === 'tab' ? '\t' : v;
  }

  function detect(text) {
    var s = text.replace(/^\uFEFF/, '').trim();
    if (!s) return 'empty';
    if (s[0] === '[' || s[0] === '{') return 'json';
    return 'csv';
  }

  function parseCsv(text, d) {
    var rows = [];
    var row = [];
    var field = '';
    var inQ = false;
    var i = 0;
    var s = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    for (; i < s.length; i++) {
      var ch = s[i];
      if (inQ) {
        if (ch === '"') {
          if (s[i + 1] === '"') { field += '"'; i++; } else { inQ = false; }
        } else field += ch;
      } else if (ch === '"') {
        inQ = true;
      } else if (ch === d) {
        row.push(field); field = '';
      } else if (ch === '\n') {
        row.push(field); field = '';
        rows.push(row); row = [];
      } else field += ch;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    // drop trailing empty rows
    while (rows.length && rows[rows.length - 1].every(function (c) { return c === ''; })) rows.pop();
    if (!rows.length) throw new Error(ZU.t('empty'));
    return rows;
  }

  function csvEscape(v, d) {
    var s = v == null ? '' : String(v);
    if (s.indexOf(d) !== -1 || /["\n\r]/.test(s) || /^\s|\s$/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function toCsv(rows, d) {
    return rows.map(function (r) {
      return r.map(function (c) { return csvEscape(c, d); }).join(d);
    }).join('\n') + '\n';
  }

  function flatten(obj, prefix, out) {
    Object.keys(obj).forEach(function (k) {
      var key = prefix ? prefix + '.' + k : k;
      var v = obj[k];
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        flatten(v, key, out);
      } else if (Array.isArray(v)) {
        out[key] = v.map(function (x) {
          return (x && typeof x === 'object') ? JSON.stringify(x) : String(x);
        }).join(', ');
      } else {
        out[key] = v == null ? '' : v;
      }
    });
    return out;
  }

  function jsonToRows(value) {
    var arr;
    if (Array.isArray(value)) arr = value;
    else if (value && typeof value === 'object') {
      // {data:[...]} or a single object
      var keys = Object.keys(value);
      if (keys.length === 1 && Array.isArray(value[keys[0]])) arr = value[keys[0]];
      else arr = [value];
    } else {
      throw new Error(ZU.t('empty'));
    }
    if (!arr.length) throw new Error(ZU.t('empty'));
    if (Array.isArray(arr[0])) return arr;              // array of arrays
    var cols = [];
    var seen = {};
    var flatRows = arr.map(function (item) {
      var flat = (item && typeof item === 'object') ? flatten(item, '', {}) : { value: item };
      Object.keys(flat).forEach(function (k) {
        if (!seen[k]) { seen[k] = 1; cols.push(k); }
      });
      return flat;
    });
    var out = [cols];
    flatRows.forEach(function (flat) {
      out.push(cols.map(function (c) { return flat[c] == null ? '' : flat[c]; }));
    });
    return out;
  }

  function coerce(v) {
    if (v === '') return '';
    if (/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(v)) return Number(v);
    if (/^(true|false)$/i.test(v)) return /^true$/i.test(v);
    if (/^(null)$/i.test(v)) return null;
    return v;
  }

  function rowsToJson(rows, pretty) {
    var head = rows[0];
    var body = rows.slice(1);
    var out = body.map(function (r) {
      var o = {};
      head.forEach(function (k, i) { o[k] = coerce(r[i] == null ? '' : r[i]); });
      return o;
    });
    return JSON.stringify(out, null, pretty ? 2 : 0);
  }

  function convert() {
    var text = $('input').value;
    if (!text.trim()) { panel.hidden = true; return fail(ZU.t('empty')); }
    ZU.clearError(err);
    var kind = detect(text);
    var target = $('target').value;
    var d = delim();
    var pretty = parseInt($('pretty').value, 10) > 0;
    try {
      var out;
      if (kind === 'json') {
        var value;
        try {
          value = JSON.parse(text.replace(/^\uFEFF/, ''));
        } catch (e) {
          throw new Error(ZU.t('json_error', { msg: e.message }));
        }
        if (target === 'json') {
          out = JSON.stringify(value, null, pretty ? 2 : 0);
          last = { text: out, ext: 'json' };
        } else {
          var rows = jsonToRows(value);
          out = toCsv(rows, d);
          last = { text: out, ext: 'csv' };
        }
        $('summary').textContent = (target === 'csv' ? ZU.t('rows', { n: Math.max(0, (out.match(/\n/g) || []).length - 1) }) : 'JSON');
      } else {
        var crows = parseCsv(text, d);
        if (target === 'json') {
          out = rowsToJson(crows, pretty);
          last = { text: out, ext: 'json' };
          $('summary').textContent = ZU.t('rows', { n: crows.length - 1 });
        } else {
          out = toCsv(crows, d);
          last = { text: out, ext: 'csv' };
          $('summary').textContent = ZU.t('rows', { n: crows.length });
        }
      }
      $('output').value = out;
      $('downloadBtn').disabled = false;
      panel.hidden = false;
    } catch (e) {
      fail(e.message || ZU.t('csv_error', { msg: '' }));
      $('downloadBtn').disabled = true;
    }
  }

  function fail(msg) { ZU.error(err, msg); }

  $('convertBtn').addEventListener('click', convert);

  $('formatBtn').addEventListener('click', function () {
    var text = $('input').value;
    if (!text.trim()) return fail(ZU.t('empty'));
    ZU.clearError(err);
    var kind = detect(text);
    try {
      if (kind === 'json') {
        var v = JSON.parse(text.replace(/^\uFEFF/, ''));
        $('output').value = JSON.stringify(v, null, parseInt($('pretty').value, 10) > 0 ? 2 : 0);
        last = { text: $('output').value, ext: 'json' };
        $('summary').textContent = 'JSON';
      } else {
        var rows = parseCsv(text, delim());
        $('output').value = toCsv(rows, delim());
        last = { text: $('output').value, ext: 'csv' };
        $('summary').textContent = ZU.t('rows', { n: rows.length });
      }
      $('downloadBtn').disabled = false;
      panel.hidden = false;
    } catch (e) {
      fail(e.message || ZU.t('csv_error', { msg: '' }));
      $('downloadBtn').disabled = true;
    }
  });

  $('downloadBtn').addEventListener('click', function () {
    var mime = last.ext === 'json' ? 'application/json' : 'text/csv';
    ZU.download(new Blob([last.text], { type: mime + ';charset=utf-8' }), srcName + '.' + last.ext);
  });

  $('copyBtn').addEventListener('click', function () {
    var text = $('output').value;
    if (!text) return;
    var done = function () { $('summary').textContent = ZU.t('copied'); };
    var nope = function () { fail(ZU.t('copy_fail')); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(nope);
    } else {
      $('output').select();
      try { document.execCommand('copy'); done(); } catch (e) { nope(); }
    }
  });

  $('delimiter').addEventListener('change', function () { if ($('input').value.trim()) convert(); });
  $('pretty').addEventListener('change', function () { if ($('input').value.trim()) convert(); });
  $('target').addEventListener('change', function () { if ($('input').value.trim()) convert(); });

  $('resetBtn').addEventListener('click', function () {
    $('input').value = '';
    $('output').value = '';
    $('downloadBtn').disabled = true;
    panel.hidden = true;
    $('summary').textContent = '';
    ZU.clearError(err);
  });
})();
