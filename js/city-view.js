/*
 * Git City — disegno 3D della città su canvas (prospettiva, camera orbitale).
 * Nessuna libreria: proiezione, ordinamento per profondità e facce calcolati qui.
 * I controlli (ruota, zoom, clic, timeline) sono in js/city-controls.js.
 */
(function () {
  'use strict';

  var G = window.GitCity;
  if (!G) return;
  var Core = G.Core;
  var state = G.state;
  var els = G.els;
  var MARGIN = G.MARGIN;
  var FRESH_MS = G.FRESH_MS;
  var MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  var MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
  var FOV = 50 * Math.PI / 180;
  var NEAR = 6;
  var DEPTH = Core.DEPTH || 30;
  var LIT = [255, 224, 138];
  var ctx = null;
  // Camera condivisa con js/city-controls.js (stesso oggetto, modificato dai controlli).
  var cam = { yaw: -0.5, pitch: 0.4, dist: 560, tx: 0, txTarget: 0 };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* ======================= Colori e poligoni ======================= */

  function rgb(c, a) {
    var r = Math.round(c[0]), g = Math.round(c[1]), b = Math.round(c[2]);
    return a === undefined ? 'rgb(' + r + ',' + g + ',' + b + ')' : 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }
  function hexToRgb(hex) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
  }
  function shade(c, f) { return [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)]; }
  function mixCol(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

  function fillPoly(c, flat, style) {
    if (!flat || flat.length < 6) return;
    c.beginPath();
    c.moveTo(flat[0], flat[1]);
    for (var i = 2; i < flat.length; i += 2) c.lineTo(flat[i], flat[i + 1]);
    c.closePath();
    c.fillStyle = style;
    c.fill();
  }
  function strokePoly(c, flat) {
    if (!flat || flat.length < 6) return;
    c.beginPath();
    c.moveTo(flat[0], flat[1]);
    for (var i = 2; i < flat.length; i += 2) c.lineTo(flat[i], flat[i + 1]);
    c.closePath();
    c.stroke();
  }
  function inPoly(x, y, flat) {
    var inside = false;
    for (var i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) {
      var xi = flat[i], yi = flat[i + 1], xj = flat[j], yj = flat[j + 1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  /* ======================= Cielo (giorno/notte) ======================= */

  var SKY_KEYS = [
    { h: 0, top: [8, 13, 38], bottom: [26, 40, 92], far: [30, 48, 98], far2: [23, 37, 80], ground: [16, 22, 40], road: [10, 14, 26], lit: 0.72, stars: 1, cloud: [96, 116, 168], cloudA: 0.32 },
    { h: 5, top: [8, 13, 38], bottom: [26, 40, 92], far: [30, 48, 98], far2: [23, 37, 80], ground: [16, 22, 40], road: [10, 14, 26], lit: 0.72, stars: 1, cloud: [96, 116, 168], cloudA: 0.32 },
    { h: 6.5, top: [42, 60, 124], bottom: [255, 152, 112], far: [120, 112, 152], far2: [96, 90, 134], ground: [42, 44, 70], road: [26, 28, 48], lit: 0.38, stars: 0.22, cloud: [255, 190, 170], cloudA: 0.7 },
    { h: 8.5, top: [64, 148, 240], bottom: [190, 230, 255], far: [112, 162, 218], far2: [138, 190, 236], ground: [52, 60, 84], road: [34, 40, 56], lit: 0.06, stars: 0, cloud: [255, 255, 255], cloudA: 0.9 },
    { h: 16.5, top: [64, 148, 240], bottom: [190, 230, 255], far: [112, 162, 218], far2: [138, 190, 236], ground: [52, 60, 84], road: [34, 40, 56], lit: 0.06, stars: 0, cloud: [255, 255, 255], cloudA: 0.9 },
    { h: 18.5, top: [58, 44, 112], bottom: [255, 140, 96], far: [102, 88, 144], far2: [82, 72, 122], ground: [40, 40, 66], road: [26, 26, 46], lit: 0.55, stars: 0.18, cloud: [255, 180, 150], cloudA: 0.75 },
    { h: 20.5, top: [8, 13, 38], bottom: [26, 40, 92], far: [30, 48, 98], far2: [23, 37, 80], ground: [16, 22, 40], road: [10, 14, 26], lit: 0.72, stars: 1, cloud: [96, 116, 168], cloudA: 0.32 },
    { h: 24, top: [8, 13, 38], bottom: [26, 40, 92], far: [30, 48, 98], far2: [23, 37, 80], ground: [16, 22, 40], road: [10, 14, 26], lit: 0.72, stars: 1, cloud: [96, 116, 168], cloudA: 0.32 }
  ];

  function skyAt(hour) {
    var a = SKY_KEYS[0], b = SKY_KEYS[SKY_KEYS.length - 1];
    for (var i = 0; i < SKY_KEYS.length - 1; i++) {
      if (hour >= SKY_KEYS[i].h && hour <= SKY_KEYS[i + 1].h) { a = SKY_KEYS[i]; b = SKY_KEYS[i + 1]; break; }
    }
    var span = b.h - a.h || 1;
    var t = clamp((hour - a.h) / span, 0, 1);
    function mix(k) {
      if (typeof a[k] === 'number') return a[k] + (b[k] - a[k]) * t;
      return [0, 1, 2].map(function (i) { return a[k][i] + (b[k][i] - a[k][i]) * t; });
    }
    return {
      top: mix('top'), bottom: mix('bottom'), far: mix('far'), far2: mix('far2'), ground: mix('ground'),
      road: mix('road'), lit: mix('lit'), stars: mix('stars'), cloud: mix('cloud'), cloudA: mix('cloudA')
    };
  }

  var STARS = [];
  (function () {
    for (var i = 0; i < 70; i++) {
      STARS.push({ fx: (i * 0.61803398875 + 0.13) % 1, fy: ((i * 0.38196601125 + 0.05) % 1) * 0.6, size: i % 5 === 0 ? 3 : 2, ph: (i * 1.7) % 6.28, sp: 0.6 + ((i * 7) % 10) / 5 });
    }
  })();
  var CLOUDS = [];
  (function () {
    for (var i = 0; i < 6; i++) {
      CLOUDS.push({ x0: i * 190 + 40, y: 26 + ((i * 53) % 80), s: 0.8 + ((i * 37) % 10) / 14, v: 5 + ((i * 29) % 9) });
    }
  })();

  function drawStars(c, now, sky, W, H) {
    for (var i = 0; i < STARS.length; i++) {
      var s = STARS[i];
      var tw = 0.55 + 0.45 * Math.abs(Math.sin(now / 1000 * s.sp + s.ph));
      c.fillStyle = 'rgba(255,255,255,' + (sky.stars * tw * 0.9).toFixed(3) + ')';
      c.fillRect(Math.round(s.fx * W), Math.round(s.fy * H), s.size, s.size);
    }
  }

  function drawSunMoon(c, hour, W, H) {
    var baseY = H * 0.62;
    var sunP = (hour - 6) / 12.6;
    if (sunP >= 0 && sunP <= 1) {
      var sx = Math.round(W * (0.1 + 0.8 * sunP));
      var sy = Math.round(baseY - Math.sin(sunP * Math.PI) * H * 0.5);
      var low = 1 - Math.sin(sunP * Math.PI);
      var col = [255, Math.round(231 - low * 70), Math.round(163 - low * 80)];
      c.fillStyle = rgb(col, 0.2);
      c.beginPath(); c.arc(sx, sy, 26, 0, Math.PI * 2); c.fill();
      c.fillStyle = rgb(col, 0.34);
      c.beginPath(); c.arc(sx, sy, 17, 0, Math.PI * 2); c.fill();
      c.fillStyle = rgb(col);
      c.fillRect(sx - 7, sy - 9, 14, 18);
      c.fillRect(sx - 9, sy - 7, 18, 14);
      c.fillStyle = rgb(shade(col, 1.12));
      c.fillRect(sx - 5, sy - 7, 10, 4);
    }
    var moonH = (hour + 24 - 18.6) % 24;
    var moonP = moonH / 11.4;
    if (moonP >= 0 && moonP <= 1) {
      var mx = Math.round(W * (0.1 + 0.8 * moonP));
      var my = Math.round(baseY - Math.sin(moonP * Math.PI) * H * 0.5);
      c.fillStyle = 'rgba(210,224,255,0.16)';
      c.beginPath(); c.arc(mx, my, 24, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#e9eeff';
      c.fillRect(mx - 6, my - 8, 12, 16);
      c.fillRect(mx - 8, my - 6, 16, 12);
      c.fillStyle = 'rgba(150,168,214,0.8)';
      c.fillRect(mx - 2, my - 3, 3, 3);
      c.fillRect(mx + 2, my + 2, 2, 2);
      c.fillRect(mx - 4, my + 3, 2, 2);
    }
  }

  function drawClouds(c, now, sky, W) {
    var span = W + 300;
    for (var i = 0; i < CLOUDS.length; i++) {
      var cl = CLOUDS[i];
      var sx = Math.round(((cl.x0 + now / 1000 * cl.v) % span) - 120);
      var w = Math.round(46 * cl.s), h = Math.round(10 * cl.s);
      c.fillStyle = rgb(sky.cloud, sky.cloudA);
      c.fillRect(sx, cl.y, w, h);
      c.fillRect(Math.round(sx + w * 0.22), cl.y - Math.round(7 * cl.s), Math.round(w * 0.5), Math.round(7 * cl.s));
      c.fillRect(Math.round(sx - w * 0.18), cl.y + Math.round(h * 0.25), Math.round(w * 0.36), Math.round(h * 0.75));
    }
  }

  /* ======================= Camera e proiezione 3D ======================= */

  // Punto di mira: più in alto se la città è molto alta (fattore di crescita alto),
  // così i grattacieli restano in gran parte visibili con la vista normale.
  function targetY() {
    if (!state.layout) return 30;
    var maxH = 0, bl = state.layout.blocks;
    for (var i = 0; i < bl.length; i++) {
      for (var j = 0; j < bl[i].buildings.length; j++) {
        if (bl[i].buildings[j].height > maxH) maxH = bl[i].buildings[j].height;
      }
    }
    return 30 + Math.min(150, Math.max(0, maxH - 210) * 0.4);
  }

  function makeCamera(W, H) {
    var T = [cam.tx, targetY(), 0];
    var cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    var C = [T[0] + cam.dist * Math.sin(cam.yaw) * cp, T[1] + cam.dist * sp, T[2] + cam.dist * Math.cos(cam.yaw) * cp];
    var fx = T[0] - C[0], fy = T[1] - C[1], fz = T[2] - C[2];
    var fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
    var rx = -fz, rz = fx;
    var rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
    var ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;
    return {
      C: C, r: [rx, 0, rz], u: [ux, uy, uz], f: [fx, fy, fz],
      focal: (H / 2) / Math.tan(FOV / 2), cx: W / 2, cy: H / 2, W: W, H: H
    };
  }
  function toCam(K, x, y, z) {
    var dx = x - K.C[0], dy = y - K.C[1], dz = z - K.C[2];
    return [dx * K.r[0] + dz * K.r[2], dx * K.u[0] + dy * K.u[1] + dz * K.u[2], dx * K.f[0] + dy * K.f[1] + dz * K.f[2]];
  }
  function projectCam(K, v) { return [K.cx + K.focal * v[0] / v[2], K.cy - K.focal * v[1] / v[2]]; }
  function projectPoint(K, x, y, z) {
    var v = toCam(K, x, y, z);
    if (v[2] < NEAR) return null;
    var p = projectCam(K, v);
    p.push(v[2]);
    return p;
  }
  function clipNear(pts) {
    var out = [], n = pts.length;
    for (var i = 0; i < n; i++) {
      var a = pts[i], b = pts[(i + 1) % n];
      var ina = a[2] >= NEAR, inb = b[2] >= NEAR;
      if (ina) out.push(a);
      if (ina !== inb) {
        var t = (NEAR - a[2]) / (b[2] - a[2]);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR]);
      }
    }
    return out;
  }
  function polyScreen(K, ptsCam) {
    var cl = clipNear(ptsCam);
    if (cl.length < 3) return null;
    var f = [];
    for (var i = 0; i < cl.length; i++) { var p = projectCam(K, cl[i]); f.push(p[0], p[1]); }
    return f;
  }
  function polyWorld(K, pts) {
    var cp = [];
    for (var i = 0; i < pts.length; i++) cp.push(toCam(K, pts[i][0], pts[i][1], pts[i][2]));
    return polyScreen(K, cp);
  }

  /* ======================= Scena ======================= */

  function drawGround(c, K, sky) {
    var tx = cam.tx, span = cam.dist * 2.2 + 420;
    var x0 = -500, x1 = tx + span;
    fillPoly(c, polyWorld(K, [[x0, 0, -360], [x1, 0, -360], [x1, 0, 360], [x0, 0, 360]]), rgb(sky.ground));
    fillPoly(c, polyWorld(K, [[x0, 0, -86], [x1, 0, -86], [x1, 0, 92], [x0, 0, 92]]), rgb(shade(sky.ground, 1.13)));
    fillPoly(c, polyWorld(K, [[x0, 0, 100], [x1, 0, 100], [x1, 0, 128], [x0, 0, 128]]), rgb(shade(sky.ground, 1.3)));
    fillPoly(c, polyWorld(K, [[x0, 0, 128], [x1, 0, 128], [x1, 0, 188], [x0, 0, 188]]), rgb(sky.road));
    var step = 46, from = Math.floor((tx - span) / step) * step;
    var dash = rgb(shade(sky.road, 1.9), 0.6);
    for (var x = from; x < x1; x += step) {
      fillPoly(c, polyWorld(K, [[x, 0.1, 155], [x + 20, 0.1, 155], [x + 20, 0.1, 161], [x, 0.1, 161]]), dash);
    }
  }

  // Disegna un parallelepipedo (solo facce visibili) e restituisce i poligoni a schermo.
  function drawBox(c, K, x0, x1, z0, z1, y0, y1, base, fog, fogAmt) {
    var C = K.C, out = [];
    var faces = [
      [C[1] > y1, 1.24, [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]]],
      [C[2] > z1, 1.0, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]],
      [C[2] < z0, 0.62, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]],
      [C[0] > x1, 0.84, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]],
      [C[0] < x0, 0.7, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]]
    ];
    for (var i = 0; i < faces.length; i++) {
      var f = faces[i];
      if (!f[0]) continue;
      var p = polyWorld(K, f[2]);
      if (!p) continue;
      fillPoly(c, p, rgb(mixCol(shade(base, f[1]), fog, fogAmt)));
      out.push(p);
    }
    return out;
  }

  function drawWindows(c, K, block, b, x0, x1, z0, z1, base, sky, now, fog, fogAmt) {
    var C = K.C, bw = x1 - x0, dep = z1 - z0;
    var darkCol = rgb(mixCol(shade(base, sky.lit > 0.3 ? 0.4 : 0.62), fog, fogAmt));
    var litCol = rgb(mixCol(LIT, fog, fogAmt * 0.55));
    // File di finestre in base alla qualità 3D scelta.
    var qRows = (state.settings && state.settings.quality) === 'low' ? 8 : (state.settings && state.settings.quality) === 'high' ? 16 : 12;
    var rows = Math.min(b.level, qRows);
    var stepY = (b.height - 14) / rows;
    var wh = Math.min(6, stepY * 0.45);
    for (var face = 0; face < 4; face++) {
      var vis = face === 0 ? C[2] > z1 : face === 1 ? C[2] < z0 : face === 2 ? C[0] > x1 : C[0] < x0;
      if (!vis) continue;
      var horiz = face < 2, len = horiz ? bw : dep;
      for (var r = 0; r < rows; r++) {
        var y0 = 12 + r * stepY, y1 = y0 + wh;
        for (var q = 0; q < 3; q++) {
          var seed = b.repo + '|' + block.day + '|' + r + '|' + face + '|' + q;
          var rand = Core.hash01(seed);
          var lit = rand < sky.lit;
          if (lit && Core.hash01(seed + 'k') < 0.14) lit = Math.floor(now / 1500 + rand * 20) % 3 !== 0;
          var a, bq, p;
          if (horiz) {
            a = x0 + len * (0.13 + q * 0.26); bq = a + len * 0.16;
            p = face === 0 ? z1 + 0.6 : z0 - 0.6;
            fillPoly(c, polyWorld(K, [[a, y0, p], [bq, y0, p], [bq, y1, p], [a, y1, p]]), lit ? litCol : darkCol);
          } else {
            a = z0 + len * (0.13 + q * 0.26); bq = a + len * 0.16;
            p = face === 2 ? x1 + 0.6 : x0 - 0.6;
            fillPoly(c, polyWorld(K, [[p, y0, a], [p, y0, bq], [p, y1, bq], [p, y1, a]]), lit ? litCol : darkCol);
          }
        }
      }
    }
  }

  function drawBuilding3D(c, K, block, b, now, sky) {
    var x0 = MARGIN + b.x, x1 = x0 + b.width, zc = b.z || 0;
    var dep = b.depth || DEPTH;
    var z0 = zc - dep / 2, z1 = zc + dep / 2, h = b.height;
    var cxw = (x0 + x1) / 2;
    var cc0 = toCam(K, cxw, h / 2, zc);
    if (cc0[2] < NEAR) return;
    var fogAmt = clamp((cc0[2] - cam.dist * 1.25) / (cam.dist * 2.3), 0, 0.55);
    var fog = sky.bottom;
    var base = hexToRgb(state.colors[b.repo] || Core.colorFor(b.repo, state.sortedRepos));
    var sel = state.selected && state.selected.day === block.day && state.selected.repo === b.repo;

    var body = drawBox(c, K, x0, x1, z0, z1, 0, h, base, fog, fogAmt);

    if (K.focal * h / cc0[2] > 24) drawWindows(c, K, block, b, x0, x1, z0, z1, base, sky, now, fog, fogAmt);

    if (b.level >= 3) drawBox(c, K, x0 + 9, x1 - 9, zc - 7, zc + 7, h, h + 6, shade(base, 0.92), fog, fogAmt);
    if (b.level >= 9) drawBox(c, K, x0 + 2, x0 + 12, zc - 5, zc + 5, h, h + 13, shade(base, 0.8), fog, fogAmt);
    if (b.level >= 6) {
      drawBox(c, K, cxw - 1.2, cxw + 1.2, zc - 1.2, zc + 1.2, h, h + 32, shade(base, 0.55), fog, fogAmt);
      var blink = Math.floor(now / 650 + b.x) % 2 === 0;
      fillPoly(c, polyWorld(K, [[cxw - 2.4, h + 32, zc], [cxw + 2.4, h + 32, zc], [cxw + 2.4, h + 36, zc], [cxw - 2.4, h + 36, zc]]), blink ? '#ff6b6b' : rgb(shade(base, 0.4)));
    }

    if (sel) {
      c.strokeStyle = 'rgba(255,214,102,' + (0.55 + 0.35 * Math.sin(now / 260)).toFixed(3) + ')';
      c.lineWidth = 2;
      for (var i = 0; i < body.length; i++) strokePoly(c, body[i]);
    }

    for (var j = 0; j < body.length; j++) {
      state.hits3d.push({ poly: body[j], depth: cc0[2], day: block.day, repo: b.repo });
    }

    var fb = state.freshBuildings[block.day + '|' + b.repo];
    if (fb && now - fb.t < FRESH_MS) {
      var k = clamp((now - fb.t) / FRESH_MS, 0, 1);
      var p = projectPoint(K, cxw, h + 28 - k * 16, zc);
      if (p) {
        var sc = K.focal / p[2];
        for (var s = 0; s < 7; s++) {
          var hx = Core.hash01(b.repo + s + block.day);
          c.fillStyle = 'rgba(255,214,102,' + (1 - k).toFixed(3) + ')';
          c.fillRect(Math.round(p[0] + (hx - 0.5) * 60 * sc - k * 12 * sc), Math.round(p[1] - k * 34 * sc - hx * 24 * sc), Math.max(2, Math.round(4 * sc)), Math.max(2, Math.round(4 * sc)));
        }
        c.font = '700 ' + Math.max(10, Math.round(14 * sc)) + 'px ' + MONO;
        c.textAlign = 'center';
        c.fillStyle = 'rgba(10,14,26,0.75)'; c.fillText('+' + fb.n, p[0] + 1, p[1] + 1);
        c.fillStyle = '#ffd166'; c.fillText('+' + fb.n, p[0], p[1]);
      }
    }
  }

  function drawFarBox(c, K, it, sky) {
    var base = mixCol(sky.far, sky.far2, Core.hash01('fc' + it.i));
    drawBox(c, K, it.x, it.x + 46, -292, -240, 0, it.h, base, sky.bottom, 0.28);
    if (Core.hash01('ft' + it.i) < 0.4) drawBox(c, K, it.x + 12, it.x + 24, -274, -258, it.h, it.h + 8, base, sky.bottom, 0.28);
  }

  function drawCity(c, K, sky, now) {
    var list = [];
    var span = cam.dist * 2.2 + 240, tx = cam.tx;
    var seg = 58, i0 = Math.max(0, Math.floor((tx - span) / seg)), i1 = Math.ceil((tx + span) / seg);
    var drawFar = !state.settings || state.settings.quality !== 'low';
    if (drawFar) for (var i = i0; i <= i1; i++) {
      var fh = 26 + Math.floor(Core.hash01('f1' + i) * 64);
      var fc = toCam(K, i * seg + 23, fh / 2, -290);
      if (fc[2] < NEAR) continue;
      list.push({ far: true, i: i, h: fh, x: i * seg, depth: fc[2] + 1 });
    }
    if (state.layout) {
      var blocks = state.layout.blocks;
      for (var bi = 0; bi < blocks.length; bi++) {
        var block = blocks[bi];
        if (MARGIN + block.x + block.width < tx - span || MARGIN + block.x > tx + span) continue;
        for (var bj = 0; bj < block.buildings.length; bj++) {
          var b = block.buildings[bj];
          var cw = toCam(K, MARGIN + b.x + b.width / 2, b.height / 2, b.z || 0);
          if (cw[2] < NEAR) continue;
          list.push({ block: block, b: b, depth: cw[2] + 0.01 });
        }
      }
    }
    list.sort(function (a, b) { return b.depth - a.depth; });
    state.hits3d = [];
    var maxD = cam.dist * 3.8 + 500;
    for (var n = 0; n < list.length; n++) {
      var it = list[n];
      if (it.depth > maxD) continue;
      if (it.far) drawFarBox(c, K, it, sky);
      else drawBuilding3D(c, K, it.block, it.b, now, sky);
    }
  }

  function drawMonthLabels(c, K) {
    if (!state.layout) return;
    var blocks = state.layout.blocks, W = state.viewW;
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    c.font = '700 11px ' + MONO;
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      var prev = i > 0 ? blocks[i - 1].day : null;
      if (prev && prev.slice(0, 7) === b.day.slice(0, 7)) continue;
      var x = MARGIN + b.x + b.width / 2;
      if (x < cam.tx - cam.dist * 2 || x > cam.tx + cam.dist * 2) continue;
      var p = projectPoint(K, x, 2, 102);
      if (!p || p[2] > cam.dist * 2.3 || p[0] < -60 || p[0] > W + 60) continue;
      var parts = b.day.split('-');
      var txt = MONTHS[Number(parts[1]) - 1] + ' ' + parts[0];
      var tw = c.measureText(txt).width;
      var g0 = projectPoint(K, x, 0, 102);
      if (g0) { c.fillStyle = 'rgba(255,209,102,0.8)'; c.fillRect(Math.round(g0[0]) - 1, Math.round(g0[1]) - 12, 2, 12); }
      c.fillStyle = 'rgba(10,14,26,0.62)';
      c.fillRect(Math.round(p[0] - tw / 2 - 6), Math.round(p[1] - 15), Math.round(tw + 12), 19);
      c.fillStyle = '#ffd166';
      c.fillText(txt, p[0], p[1] - 1);
    }
  }

  function draw(now) {
    if (!ctx) return;
    if (cam.tx !== cam.txTarget) {
      cam.tx += (cam.txTarget - cam.tx) * 0.14;
      if (Math.abs(cam.txTarget - cam.tx) < 0.5) cam.tx = cam.txTarget;
    }
    if (state.autoRotate && !state.dragging) cam.yaw += 0.0035;

    // Tema del cielo: automatico (ora locale), giorno fisso o notte fissa.
    var mode = state.settings && state.settings.theme;
    var hour = mode === 'day' ? 12 : mode === 'night' ? 0 : state.hour;
    var sky = skyAt(hour);
    state.sky = sky;
    var W = state.viewW, H = state.viewH, c = ctx;
    c.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    c.globalAlpha = 1;
    c.textBaseline = 'alphabetic';

    var g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, rgb(sky.top));
    g.addColorStop(1, rgb(sky.bottom));
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);

    if (sky.stars > 0.02) drawStars(c, now, sky, W, H);
    drawSunMoon(c, hour, W, H);
    drawClouds(c, now, sky, W);

    var K = makeCamera(W, H);
    drawGround(c, K, sky);
    drawCity(c, K, sky, now);
    drawMonthLabels(c, K);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    var qStep = (state.settings && state.settings.quality) === 'low' ? 60 : (state.settings && state.settings.quality) === 'high' ? 16 : 33;
    var step = state.reducedMotion ? 900 : qStep;
    if (now - state.lastFrame < step) return;
    state.lastFrame = now;
    draw(now);
  }

  function initView() {
    ctx = els.canvas.getContext('2d');
    if (G.bindControls) G.bindControls();
  }

  function resizeCanvas() {
    if (!els.viewport || !els.canvas) return;
    var cssW = Math.max(240, els.viewport.clientWidth || window.innerWidth);
    var cssH = window.innerWidth < 720 ? 420 : 560;
    var qCap = (state.settings && state.settings.quality) === 'low' ? 1 : (state.settings && state.settings.quality) === 'high' ? 2 : 1.5;
    var dpr = Math.min(window.devicePixelRatio || 1, qCap);
    state.viewW = cssW;
    state.viewH = cssH;
    state.dpr = dpr;
    els.canvas.style.width = cssW + 'px';
    els.canvas.style.height = cssH + 'px';
    els.canvas.width = Math.round(cssW * dpr);
    els.canvas.height = Math.round(cssH * dpr);
    if (els.world) { els.world.style.width = cssW + 'px'; els.world.style.height = cssH + 'px'; }
  }

  function startDrawLoop() { requestAnimationFrame(frame); }

  // Condivisi con js/city-controls.js.
  G.viewCam = cam;
  G.inPoly = inPoly;
  G.initView = initView;
  G.resizeCanvas = resizeCanvas;
  G.startDrawLoop = startDrawLoop;
})();
