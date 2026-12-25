/*
 * Git City — pannello "Impostazioni": fattore di crescita, dimensione palazzi, tema del cielo.
 * I valori sono validati e salvati da app.js in localStorage (gitcity:v1:settings).
 */
(function () {
  'use strict';

  var G = window.GitCity;
  if (!G) return;
  var Core = G.Core;
  var state = G.state;
  var fmt2 = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var lastFocus = null;

  function $(id) { return document.getElementById(id); }

  // Aggiorna controlli, numeri e pulsanti del tema in base a state.settings.
  function sync() {
    var s = state.settings;
    setControl('set-growth', 'set-growth-num', 'set-growth-val', s.growth);
    setControl('set-size', 'set-size-num', 'set-size-val', s.size);
    setControl('set-density', 'set-density-num', 'set-density-val', s.density);
    ['auto', 'day', 'night'].forEach(function (t) {
      var b = $('theme-' + t);
      if (!b) return;
      var on = s.theme === t;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    ['dark', 'light'].forEach(function (t) {
      var b = $('ui-' + t);
      if (!b) return;
      var on = s.uiTheme === t;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    ['low', 'medium', 'high'].forEach(function (q) {
      var b = $('q-' + q);
      if (!b) return;
      var on = s.quality === q;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    // Esempi di altezza con il fattore attuale (numeri mostrati).
    [1, 10, 100].forEach(function (n) {
      var el = $('set-ex-' + n);
      if (!el) return;
      var lv = Core.levelFor(n, s.growth);
      el.textContent = lv + (lv === 1 ? ' piano' : ' piani');
    });
  }

  function setControl(rangeId, numId, valId, v) {
    var r = $(rangeId), n = $(numId), l = $(valId);
    if (r && Number(r.value) !== v) r.value = String(v);
    if (n && document.activeElement !== n && Number(n.value) !== v) n.value = String(v);
    if (l) l.textContent = fmt2.format(v) + '×';
  }

  function apply(patch) {
    G.applySettings(patch);
    sync();
  }

  // Slider: applica subito. Campo numerico: applica alla conferma (blur o Invio).
  function bindRange(rangeId, numId, key) {
    var r = $(rangeId), n = $(numId);
    if (r) r.addEventListener('input', function () {
      var p = {}; p[key] = Number(r.value); apply(p);
    });
    if (n) n.addEventListener('change', function () {
      var v = parseFloat(n.value);
      if (!isFinite(v)) v = state.settings[key];
      var p = {}; p[key] = v; apply(p);
      n.value = String(state.settings[key]);
    });
  }

  function open() {
    var bd = $('settings-backdrop');
    if (!bd) return;
    lastFocus = document.activeElement;
    bd.hidden = false;
    var openBtn = $('btn-settings');
    if (openBtn) openBtn.setAttribute('aria-expanded', 'true');
    sync();
    var closeBtn = $('settings-close');
    if (closeBtn) closeBtn.focus();
  }

  function close() {
    var bd = $('settings-backdrop');
    if (!bd || bd.hidden) return;
    bd.hidden = true;
    var openBtn = $('btn-settings');
    if (openBtn) openBtn.setAttribute('aria-expanded', 'false');
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) { /* ignora */ } }
  }

  function bind() {
    var btn = $('btn-settings');
    if (btn) btn.addEventListener('click', open);
    var closeBtn = $('settings-close');
    if (closeBtn) closeBtn.addEventListener('click', close);
    var bd = $('settings-backdrop');
    if (bd) bd.addEventListener('click', function (e) { if (e.target === bd) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });

    bindRange('set-growth', 'set-growth-num', 'growth');
    bindRange('set-size', 'set-size-num', 'size');
    bindRange('set-density', 'set-density-num', 'density');

    ['auto', 'day', 'night'].forEach(function (t) {
      var b = $('theme-' + t);
      if (b) b.addEventListener('click', function () {
        apply({ theme: t });
        G.showToast(t === 'auto' ? 'Tema del cielo: automatico.' : t === 'day' ? 'Tema del cielo: giorno.' : 'Tema del cielo: notte.');
      });
    });

    ['dark', 'light'].forEach(function (t) {
      var b = $('ui-' + t);
      if (b) b.addEventListener('click', function () {
        apply({ uiTheme: t });
        G.showToast(t === 'dark' ? 'Interfaccia scura.' : 'Interfaccia chiara.');
      });
    });

    ['low', 'medium', 'high'].forEach(function (q) {
      var b = $('q-' + q);
      if (b) b.addEventListener('click', function () {
        apply({ quality: q });
        G.showToast('Qualità 3D: ' + q + '.');
      });
    });

    var reset = $('settings-reset');
    if (reset) reset.addEventListener('click', function () {
      apply(Core.DEFAULT_SETTINGS);
      var n1 = $('set-growth-num'), n2 = $('set-size-num'), n3 = $('set-density-num');
      if (n1) n1.value = String(state.settings.growth);
      if (n2) n2.value = String(state.settings.size);
      if (n3) n3.value = String(state.settings.density);
      G.showToast('Valori normali ripristinati.');
    });

    sync();
  }

  G.initSettings = bind;
  G.renderSettings = sync;
})();
