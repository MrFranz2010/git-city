/*
 * Git City — controlli della città 3D: rotazione, zoom, clic sui palazzi, timeline.
 * Usa camera e helper condivisi da js/city-view.js (window.GitCity).
 */
(function () {
  'use strict';

  var G = window.GitCity;
  if (!G) return;
  var state = G.state;
  var els = G.els;
  var MARGIN = G.MARGIN;
  var cam = G.viewCam;
  var inPoly = G.inPoly;
  var DEFAULTS = { yaw: -0.5, pitch: 0.4, dist: 560 };
  var dateFmt = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
  var firstLayout = true;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function byId(id) { return document.getElementById(id); }
  function blocks() { return state.layout ? state.layout.blocks : []; }
  function blockCenter(b) { return MARGIN + b.x + b.width / 2; }

  /* ---------- Timeline (slider dei giorni) ---------- */

  function syncDate() {
    var el = byId('range-date');
    if (!el) return;
    var bl = blocks(), range = byId('city-range');
    var i = range ? Number(range.value) : 0;
    if (!bl.length || !bl[i]) { el.textContent = '–'; return; }
    var p = bl[i].day.split('-');
    el.textContent = dateFmt.format(new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])));
  }

  function focusIndex(i, follow) {
    var bl = blocks(), range = byId('city-range');
    if (!bl.length) {
      if (range) { range.min = 0; range.max = 0; range.value = 0; }
      syncDate();
      return;
    }
    i = clamp(Math.round(i), 0, bl.length - 1);
    cam.txTarget = blockCenter(bl[i]);
    state.followEnd = Boolean(follow) && i === bl.length - 1;
    if (range) { range.min = 0; range.max = bl.length - 1; range.value = String(i); }
    syncDate();
  }

  function syncRange() {
    var bl = blocks(), range = byId('city-range');
    if (!range || !bl.length) { syncDate(); return; }
    var best = 0, bestD = Infinity;
    for (var i = 0; i < bl.length; i++) {
      var d = Math.abs(blockCenter(bl[i]) - cam.txTarget);
      if (d < bestD) { bestD = d; best = i; }
    }
    range.min = 0;
    range.max = bl.length - 1;
    range.value = String(best);
    syncDate();
  }

  // Chiamata da app.js dopo ogni rebuild (dati nuovi o filtro repo cambiato).
  function onLayout() {
    var bl = blocks();
    if (!bl.length) { syncRange(); return; }
    if (state.followEnd || firstLayout) {
      focusIndex(bl.length - 1, true);
      if (firstLayout) cam.tx = cam.txTarget;
      firstLayout = false;
    } else {
      syncRange();
    }
  }

  function focusOn(day) {
    var bl = blocks();
    for (var i = 0; i < bl.length; i++) {
      if (bl[i].day === day) { focusIndex(i, i === bl.length - 1); break; }
    }
  }

  function bindControls() {
    var range = byId('city-range'), prev = byId('btn-prev'), next = byId('btn-next');
    var latest = byId('btn-latest'), reset = byId('btn-reset'), rot = byId('btn-rotate');

    if (range) range.addEventListener('input', function () {
      var max = Number(range.max);
      focusIndex(Number(range.value), Number(range.value) >= max);
    });
    if (prev) prev.addEventListener('click', function () {
      var i = Number(range.value) - 1;
      focusIndex(i, i >= blocks().length - 1);
    });
    if (next) next.addEventListener('click', function () {
      var i = Number(range.value) + 1;
      focusIndex(i, i >= blocks().length - 1);
    });
    if (latest) latest.addEventListener('click', function () { focusIndex(blocks().length - 1, true); });
    if (reset) reset.addEventListener('click', function () {
      cam.yaw = DEFAULTS.yaw;
      cam.pitch = DEFAULTS.pitch;
      cam.dist = DEFAULTS.dist;
    });
    if (rot) rot.addEventListener('click', function () {
      state.autoRotate = !state.autoRotate;
      rot.setAttribute('aria-pressed', state.autoRotate ? 'true' : 'false');
      rot.classList.toggle('on', state.autoRotate);
    });
  }

  /* ---------- Puntatore: ruota, zoom, tocco ---------- */

  function pointerDist(pts) {
    var it = pts.values();
    var a = it.next().value, b = it.next().value;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function pick(x, y) {
    var hits = state.hits3d || [];
    for (var i = hits.length - 1; i >= 0; i--) {
      if (inPoly(x, y, hits[i].poly)) return hits[i];
    }
    return null;
  }

  function bindCanvas() {
    var cv = els.canvas;
    var pts = new Map();
    var drag = null, pinch = 0, startDist = 0;

    function hover(e) {
      var r = cv.getBoundingClientRect();
      cv.classList.toggle('pointer', Boolean(pick(e.clientX - r.left, e.clientY - r.top)));
    }

    cv.addEventListener('pointerdown', function (e) {
      try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignora */ }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      state.dragging = true;
      if (pts.size === 1) drag = { x: e.clientX, y: e.clientY, yaw: cam.yaw, pitch: cam.pitch, moved: false };
      else { drag = null; pinch = pointerDist(pts); startDist = cam.dist; }
    });

    cv.addEventListener('pointermove', function (e) {
      if (!pts.has(e.pointerId)) { hover(e); return; }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size >= 2) {
        var d = pointerDist(pts);
        if (pinch > 0 && d > 0) cam.dist = clamp(startDist * pinch / d, 140, 2200);
      } else if (drag) {
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true;
        if (drag.moved) {
          cam.yaw = drag.yaw - dx * 0.006;
          cam.pitch = clamp(drag.pitch + dy * 0.005, 0.1, 1.25);
        }
      }
    });

    function end(e) {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = 0;
      if (pts.size === 0) {
        state.dragging = false;
        if (drag && !drag.moved) {
          var r = cv.getBoundingClientRect();
          var hit = pick(e.clientX - r.left, e.clientY - r.top);
          if (hit) G.selectBuilding(hit.day, hit.repo, false);
        }
        drag = null;
      } else if (pts.size === 1) {
        var p = pts.values().next().value;
        drag = { x: p.x, y: p.y, yaw: cam.yaw, pitch: cam.pitch, moved: true };
      }
    }
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);

    cv.addEventListener('wheel', function (e) {
      e.preventDefault();
      cam.dist = clamp(cam.dist * Math.exp(e.deltaY * 0.0012), 140, 2200);
    }, { passive: false });
  }

  G.bindControls = bindControls;
  G.bindCanvas = bindCanvas;
  G.onLayout = onLayout;
  G.focusOn = focusOn;
  G.cityDebug = { cam: cam, pick: pick }; // utile per i controlli manuali
})();
