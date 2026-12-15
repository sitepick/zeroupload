/* Subtitle conversion SRT <-> VTT <-> TXT with a global time shift. Pure JS. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var input = $('fileInput');
  if (!input || !window.ZU) return;

  var err = $('err'), panel = $('panel');
  var srcName = 'subtitles';
  var lastOutput = { text: '', ext: 'srt' };

  ZU.dropzone(input, function (files) {
    var file = files[0];
    if (!file) return;
    srcName = ZU.baseName(file.name);
    var reader = new FileReader();
    reader.onload = function () {
      $('input').value = String(reader.result || '');
      panel.hidden = false;
      convert();
    };
    reader.onerror = function () { ZU.error(err, ZU.t('parse_fail')); };
    reader.readAsText(file, 'utf-8');
  });

  $('input').addEventListener('input', function () {
    if (!this.value.trim()) {
      $('output').value = '';
      $('downloadBtn').disabled = true;
    }
  });

  var STAMP = /(\d{1,3}):(\d{2})(?::(\d{2}))?[.,](\d{1,3})/;

  function parseStamp(s) {
    var m = String(s).match(STAMP);
    if (!m) return null;
    var a = parseInt(m[1], 10);
    var b = parseInt(m[2], 10);
    var c = m[3] != null ? parseInt(m[3], 10) : null;
    var frac = m[4];
    var ms = parseInt((frac + '00').slice(0, 3), 10);
    var h, mi, sec;
    if (c === null) { h = 0; mi = a; sec = b; } else { h = a; mi = b; sec = c; }
    return ((h * 60 + mi) * 60 + sec) * 1000 + ms;
  }

  function fmt(ms, sep) {
    if (ms < 0) ms = 0;
    ms = Math.round(ms);
    var h = Math.floor(ms / 3600000);
    var m = Math.floor(ms % 3600000 / 60000);
    var s = Math.floor(ms % 60000 / 1000);
    var r = ms % 1000;
    var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    var p3 = function (n) { return (n < 100 ? (n < 10 ? '00' : '0') : '') + n; };
    return p2(h) + ':' + p2(m) + ':' + p2(s) + sep + p3(r);
  }

  function parse(text) {
    var clean = String(text).replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
    var blocks = clean.split(/\n{2,}/);
    var cues = [];
    blocks.forEach(function (block) {
      var lines = block.split('\n').filter(function (l) { return l.trim() !== ''; });
      if (!lines.length) return;
      if (/^WEBVTT/i.test(lines[0])) {
        lines.shift();
        if (!lines.length) return;
      }
      if (/^(NOTE|STYLE|REGION)\b/i.test(lines[0])) return;
      var at = -1;
      for (var i = 0; i < lines.length; i++) {
        if (lines[i].indexOf('-->') !== -1) { at = i; break; }
      }
      if (at === -1) return;
      var parts = lines[at].split('-->');
      var start = parseStamp(parts[0]);
      var end = parseStamp(parts[1] || '');
      if (start === null || end === null) return;
      cues.push({ start: start, end: end, lines: lines.slice(at + 1) });
    });
    return cues;
  }

  function build(cues, target, shiftMs) {
    if (target === 'txt') {
      return cues.map(function (c) {
        return c.lines.join('\n').replace(/<[^>]+>/g, '');
      }).join('\n\n') + '\n';
    }
    var sep = target === 'vtt' ? '.' : ',';
    var head = target === 'vtt' ? 'WEBVTT\n\n' : '';
    var body = cues.map(function (c, i) {
      var start = fmt(c.start + shiftMs, sep);
      var end = fmt(Math.max(c.start + shiftMs, c.end + shiftMs), sep);
      var text = c.lines.join('\n');
      var prefix = target === 'srt' ? (i + 1) + '\n' : '';
      return prefix + start + ' --> ' + end + '\n' + text;
    }).join('\n\n');
    return head + body + '\n';
  }

  function convert() {
    var text = $('input').value;
    if (!text.trim()) {
      panel.hidden = true;
      return fail(ZU.t('empty'));
    }
    ZU.clearError(err);
    var cues = parse(text);
    if (!cues.length) {
      $('output').value = '';
      $('downloadBtn').disabled = true;
      return fail(ZU.t('parse_fail'));
    }
    var target = $('target').value;
    var shiftSec = parseFloat($('shift').value);
    if (isNaN(shiftSec)) shiftSec = 0;
    var shiftMs = Math.round(shiftSec * 1000);
    var out = build(cues, target, shiftMs);
    if (!out.trim()) return fail(ZU.t('parse_fail'));
    $('output').value = out;
    $('downloadBtn').disabled = false;
    lastOutput = { text: out, ext: target === 'vtt' ? 'vtt' : (target === 'txt' ? 'txt' : 'srt') };
    $('summary').textContent = cues.length + ' · ' + (shiftMs ? ZU.t('shift', { s: (shiftMs / 1000) }) : ZU.t('output_ready'));
  }

  function fail(msg) {
    ZU.error(err, msg);
    $('summary').textContent = '';
  }

  $('convertBtn').addEventListener('click', convert);
  $('target').addEventListener('change', function () { if ($('input').value.trim()) convert(); });
  $('shift').addEventListener('input', function () { if ($('input').value.trim()) convert(); });

  $('downloadBtn').addEventListener('click', function () {
    ZU.download(new Blob([lastOutput.text], { type: 'text/plain;charset=utf-8' }),
      srcName + '.' + lastOutput.ext);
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

  $('resetBtn').addEventListener('click', function () {
    $('input').value = '';
    $('output').value = '';
    $('shift').value = '0';
    $('downloadBtn').disabled = true;
    panel.hidden = true;
    $('summary').textContent = '';
    ZU.clearError(err);
  });
})();
