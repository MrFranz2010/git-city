/*
 * Git City — disegno della città su canvas (skyline pixel art, cielo giorno/notte).
 * Usa lo stato condiviso window.GitCity creato da js/app.js.
 */
(function () {
  'use strict';

  var G = window.GitCity;
  if (!G) return;
  var Core = G.Core;
  var state = G.state;
  var els = G.els;
  var MARGIN = G.MARGIN;
  var GROUND_H = G.GROUND_H;
  var FRESH_MS = G.FRESH_MS;
  var MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
  var MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  var ctx = null;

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
    var a = SKY_KEYS[0];
    var b = SKY_KEYS[SKY_KEYS.length - 1];
    for (var i = 0; i < SKY_KEYS.length - 1; i++) {
      if (hour >= SKY_KEYS[i].h && hour <= SKY_KEYS[i + 1].h) { a = SKY_KEYS[i]; b = SKY_KEYS[i + 1]; break; }
    }
    var span = b.h - a.h || 1;
    var t = Math.min(1, Math.max(0, (hour - a.h) / span));
    function mix(k) {
      if (typeof a[k] === 'number') return a[k] + (b[k] - a[k]) * t;
      return [0, 1, 2].map(function (i) { return a[k][i] + (b[k][i] - a[k][i]) * t; });
    }
    return {
      top: mix('top'), bottom: mix('bottom'), far: mix('far'), far2: mix('far2'), ground: mix('ground'),
      road: mix('road'), lit: mix('lit'), stars: mix('stars'), cloud: mix('cloud'), cloudA: mix('cloudA')
    };
  }

  function rgb(c, a) {
    var r = Math.round(c[0]), g = Math.round(c[1]), b = Math.round(c[2]);
    return a === undefined ? 'rgb(' + r + ',' + g + ',' + b + ')' : 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  function hexToRgb(hex) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
  }

  function shade(c, f) {
    return [Math.min(255, Math.round(c[0] * f)), Math.min(255, Math.round(c[1] * f)), Math.min(255, Math.round(c[2] * f))];
  }

  /* ======================= Disegno ======================= */

  var STARS = [];
  (function () {
    for (var i = 0; i < 70; i++) {
      STARS.push({ fx: (i * 0.61803398875 + 0.13) % 1, fy: ((i * 0.38196601125 + 0.05) % 1) * 0.6, size: i % 5 === 0 ? 3 : 2, ph: (i * 1.7) % 6.28, sp: 0.6 + ((i * 7) % 10) / 5 });
    }
  })();

  var CLOUDS = [];
  (function () {
    for (var i = 0; i < 6; i++) {
      CLOUDS.push({ x0: i * 260 + 60, y: 34 + ((i * 53) % 88), s: 0.8 + ((i * 37) % 10) / 14, v: 5 + ((i * 29) % 9) });
    }
  })();

  function initView() {
    ctx = els.canvas.getContext('2d');
  }

  function resizeCanvas() {
    if (!els.viewport || !els.canvas) return;
    var cssW = Math.max(240, els.viewport.clientWidth || window.innerWidth);
    var cssH = window.innerWidth < 720 ? 380 : 470;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.viewW = cssW;
    state.viewH = cssH;
    state.dpr = dpr;
    els.canvas.style.width = cssW + 'px';
    els.canvas.style.height = cssH + 'px';
    els.canvas.width = Math.round(cssW * dpr);
    els.canvas.height = Math.round(cssH * dpr);
    state.groundY = cssH - GROUND_H;
    var total = state.layout ? state.layout.totalWidth + MARGIN * 2 : 0;
    state.worldW = Math.max(cssW, total);
    els.world.style.width = state.worldW + 'px';
    els.world.style.height = cssH + 'px';
    rebuildHits();
  }

  function rebuildHits() {
    state.hits = [];
    if (!state.layout) return;
    state.layout.blocks.forEach(function (block) {
      block.buildings.forEach(function (b) {
        state.hits.push({ x: MARGIN + b.x, y: state.groundY - b.height, w: b.width, h: b.height, day: block.day, repo: b.repo });
      });
    });
  }

  function hitAt(wx, wy) {
    for (var i = state.hits.length - 1; i >= 0; i--) {
      var h = state.hits[i];
      if (wx >= h.x - 2 && wx <= h.x + h.w + 2 && wy >= h.y - 22 && wy <= h.y + h.h + 2) return h;
    }
    return null;
  }

  function drawStars(c, now, sky, viewW, viewH) {
    for (var i = 0; i < STARS.length; i++) {
      var s = STARS[i];
      var tw = 0.55 + 0.45 * Math.abs(Math.sin(now / 1000 * s.sp + s.ph));
      c.fillStyle = 'rgba(255,255,255,' + (sky.stars * tw * 0.9).toFixed(3) + ')';
      c.fillRect(Math.round(s.fx * viewW), Math.round(s.fy * viewH), s.size, s.size);
    }
  }

  function drawSunMoon(c, hour, viewW, viewH) {
    var baseY = viewH * 0.68;

    // Sole: dalle 6 alle 18.6
    var sunP = (hour - 6) / 12.6;
    if (sunP >= 0 && sunP <= 1) {
      var sx = Math.round(viewW * (0.1 + 0.8 * sunP));
      var sy = Math.round(baseY - Math.sin(sunP * Math.PI) * viewH * 0.52);
      var low = 1 - Math.sin(sunP * Math.PI);
      var col = [255, Math.round(231 - low * 70), Math.round(163 - low * 80)];
      c.fillStyle = rgb(col, 0.22);
      c.beginPath(); c.arc(sx, sy, 26, 0, Math.PI * 2); c.fill();
      c.fillStyle = rgb(col, 0.35);
      c.beginPath(); c.arc(sx, sy, 17, 0, Math.PI * 2); c.fill();
      c.fillStyle = rgb(col);
      c.fillRect(sx - 7, sy - 9, 14, 18);
      c.fillRect(sx - 9, sy - 7, 18, 14);
      c.fillStyle = rgb(shade(col, 1.12));
      c.fillRect(sx - 5, sy - 7, 10, 4);
    }

    // Luna: dalle 18.6 alle 6
    var moonH = (hour + 24 - 18.6) % 24;
    var moonP = moonH / 11.4;
    if (moonP >= 0 && moonP <= 1) {
      var mx = Math.round(viewW * (0.1 + 0.8 * moonP));
      var my = Math.round(baseY - Math.sin(moonP * Math.PI) * viewH * 0.52);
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

  function drawClouds(c, now, sky, sl, viewW) {
    var span = state.worldW + 400;
    for (var i = 0; i < CLOUDS.length; i++) {
      var cl = CLOUDS[i];
      var wx = ((cl.x0 + now / 1000 * cl.v) % span) - 150;
      var sx = Math.round(wx - sl);
      if (sx < -120 || sx > viewW + 120) continue;
      var w = Math.round(46 * cl.s);
      var h = Math.round(10 * cl.s);
      c.fillStyle = rgb(sky.cloud, sky.cloudA);
      c.fillRect(sx, cl.y, w, h);
      c.fillRect(Math.round(sx + w * 0.22), cl.y - Math.round(7 * cl.s), Math.round(w * 0.5), Math.round(7 * cl.s));
      c.fillRect(Math.round(sx - w * 0.18), cl.y + Math.round(h * 0.25), Math.round(w * 0.36), Math.round(h * 0.75));
    }
  }

  function drawFar(c, sky, sl, viewW, gt) {
    var span1 = 58;
    var from = Math.floor((sl - 60) / span1);
    var to = Math.ceil((sl + viewW + 60) / span1);
    var i, h, w;
    for (i = Math.max(0, from); i <= to; i++) {
      h = 30 + Math.floor(Core.hash01('f1' + i) * 62);
      w = 44 - (i % 3) * 4;
      c.fillStyle = rgb(sky.far);
      c.fillRect(i * span1, gt - h, w, h);
      if (i % 4 === 0) c.fillRect(i * span1 + 10, gt - h - 6, 8, 6);
    }
    var span2 = 40;
    from = Math.floor((sl - 60) / span2);
    to = Math.ceil((sl + viewW + 60) / span2);
    for (i = Math.max(0, from); i <= to; i++) {
      h = 18 + Math.floor(Core.hash01('f2' + i) * 42);
      c.fillStyle = rgb(sky.far2);
      c.fillRect(i * span2 + 3, gt - h, 32, h);
      if (sky.stars > 0.25) {
        var dots = 2 + (i % 3);
        for (var k = 0; k < dots; k++) {
          if (Core.hash01('fw' + i + '_' + k) < sky.stars * 0.5) {
            c.fillStyle = 'rgba(255,224,150,' + (0.25 + sky.stars * 0.3).toFixed(2) + ')';
            c.fillRect(i * span2 + 8 + k * 8, gt - h + 8 + ((k * 7) % Math.max(8, h - 14)), 3, 3);
          }
        }
      }
    }
  }

  function drawBuilding(c, block, b, now, sky, gt) {
    var x = Math.round(MARGIN + b.x);
    var w = b.width;
    var top = gt - b.height;
    var col = state.colors[b.repo] || Core.colorFor(b.repo, state.sortedRepos);
    var base = hexToRgb(col);
    var side = shade(base, 0.68);
    var dark = shade(base, 0.46);
    var light = shade(base, 1.22);
    var edge = shade(base, 0.32);
    var faceW = w - 6;
    var sel = state.selected && state.selected.day === block.day && state.selected.repo === b.repo;
    var hov = state.hover && state.hover.day === block.day && state.hover.repo === b.repo;

    if (sel) {
      var pulse = 0.3 + 0.16 * Math.sin(now / 260);
      c.fillStyle = 'rgba(255,214,102,' + pulse.toFixed(3) + ')';
      c.fillRect(x - 5, top - 6, w + 10, b.height + 6);
    }

    // Corpo del palazzo: fronte, lato in ombra, bordo e luce sul tetto.
    c.fillStyle = rgb(side);
    c.fillRect(x, top, w, b.height);
    c.fillStyle = rgb(base);
    c.fillRect(x, top, faceW, b.height);
    c.fillStyle = rgb(edge);
    c.fillRect(x, top, 1, b.height);
    c.fillStyle = rgb(light);
    c.fillRect(x, top, faceW, 3);

    // Linee dei piani.
    for (var fl = 1; fl < b.level; fl++) {
      c.fillStyle = rgb(shade(base, 0.86));
      c.fillRect(x + 1, top + 3 + fl * Core.FLOOR_H - 3, faceW - 1, 1);
    }

    // Finestre: 3 colonne per piano. Di notte se ne accendono di più.
    for (var r = 0; r < b.level; r++) {
      for (var colIdx = 0; colIdx < 3; colIdx++) {
        var seed = b.repo + '|' + block.day + '|' + r + '|' + colIdx;
        var rand = Core.hash01(seed);
        var lit = rand < sky.lit;
        if (lit && Core.hash01(seed + 'k') < 0.14) lit = Math.floor(now / 1500 + rand * 20) % 3 !== 0;
        var wx = x + 4 + colIdx * 8;
        var wy = gt - 18 - r * Core.FLOOR_H;
        c.fillStyle = lit ? '#ffe08a' : rgb(shade(base, sky.lit > 0.3 ? 0.42 : 0.62));
        c.fillRect(wx, wy, 4, 6);
        if (lit) {
          c.fillStyle = 'rgba(255,255,255,0.35)';
          c.fillRect(wx, wy, 4, 1);
        }
      }
    }

    // Porta a pianterreno.
    c.fillStyle = rgb(dark);
    c.fillRect(x + 10, gt - 11, 6, 11);
    if (sky.lit > 0.3) {
      c.fillStyle = 'rgba(255,224,138,' + Math.min(0.85, sky.lit + 0.15).toFixed(2) + ')';
      c.fillRect(x + 11, gt - 9, 4, 5);
    }

    // Tetto: terrazza (3+), antenna (6+), serbatoio (9+).
    if (b.level >= 3) {
      c.fillStyle = rgb(side);
      c.fillRect(x + 7, top - 5, 14, 5);
      c.fillStyle = rgb(light);
      c.fillRect(x + 7, top - 5, 14, 2);
    }
    if (b.level >= 6) {
      c.fillStyle = rgb(dark);
      c.fillRect(x + 13, top - 18, 2, 14);
      var blink = Math.floor(now / 650 + b.x) % 2 === 0;
      c.fillStyle = blink ? '#ff6b6b' : rgb(shade(base, 0.4));
      c.fillRect(x + 12, top - 21, 4, 4);
    }
    if (b.level >= 9) {
      c.fillStyle = rgb(dark);
      c.fillRect(x + 3, top - 8, 2, 8);
      c.fillRect(x + 9, top - 8, 2, 8);
      c.fillStyle = rgb(side);
      c.fillRect(x + 2, top - 15, 10, 8);
      c.fillStyle = rgb(light);
      c.fillRect(x + 2, top - 15, 10, 2);
    }

    if (hov && !sel) {
      c.strokeStyle = 'rgba(255,255,255,0.75)';
      c.lineWidth = 1;
      c.strokeRect(x - 1.5, top - 1.5, w + 3, b.height + 3);
    }

    // Scintille per i palazzi cresciuti di recente.
    var fb = state.freshBuildings[block.day + '|' + b.repo];
    if (fb && now - fb.t < FRESH_MS) {
      var k = Math.max(0, (now - fb.t) / FRESH_MS);
      for (var s = 0; s < 7; s++) {
        var px = x + 4 + ((s * 13 + Math.floor(Core.hash01(b.repo + s) * 20)) % (w - 8));
        var py = top - 10 - k * (36 + (s % 3) * 10) - (s % 2) * 4;
        c.fillStyle = 'rgba(255,214,102,' + (1 - k).toFixed(3) + ')';
        c.fillRect(px, Math.round(py), 3, 3);
      }
      c.font = '700 11px ' + MONO;
      c.textAlign = 'center';
      c.textBaseline = 'alphabetic';
      var ty = top - 26 - k * 14;
      c.fillStyle = 'rgba(10,14,26,0.75)';
      c.fillText('+' + fb.n, x + w / 2 + 1, ty + 1);
      c.fillStyle = '#ffd166';
      c.fillText('+' + fb.n, x + w / 2, ty);
    }
  }

  function drawLabels(c, sl, viewW, gt) {
    var blocks = state.layout.blocks;
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      var bx = MARGIN + b.x;
      if (bx + b.width < sl - 30 || bx > sl + viewW + 30) continue;
      var cx = bx + b.width / 2;
      var parts = b.day.split('-');
      var prev = i > 0 ? blocks[i - 1].day : null;
      var newMonth = !prev || prev.slice(0, 7) !== b.day.slice(0, 7);

      c.fillStyle = 'rgba(223,232,251,0.85)';
      c.font = '600 11px ' + MONO;
      c.fillText(String(Number(parts[2])), cx, gt + 14);
      if (newMonth) {
        c.fillStyle = 'rgba(255,209,102,0.95)';
        c.font = '700 10px ' + MONO;
        c.fillText(MONTHS[Number(parts[1]) - 1] + ' ' + parts[0], cx, gt + 26);
      }

      if (b.gapDays >= Core.LONG_GAP_MIN) {
        var gapX = MARGIN + b.x - Core.GAP_LONG / 2;
        c.strokeStyle = 'rgba(223,232,251,0.22)';
        c.lineWidth = 1;
        c.setLineDash([3, 4]);
        c.beginPath();
        c.moveTo(Math.round(gapX) + 0.5, gt + 3);
        c.lineTo(Math.round(gapX) + 0.5, gt + 29);
        c.stroke();
        c.setLineDash([]);
        c.fillStyle = 'rgba(223,232,251,0.58)';
        c.font = '10px ' + MONO;
        c.fillText(b.gapDays + ' gg', gapX, gt + 20);
      }
    }
  }

  function draw(now) {
    if (!ctx) return;
    var sky = skyAt(state.hour);
    state.sky = sky;
    var viewW = state.viewW, viewH = state.viewH, gt = state.groundY;
    var sl = Math.max(0, Math.round(state.scrollLeft));
    var c = ctx;

    c.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    c.globalAlpha = 1;
    c.textBaseline = 'alphabetic';

    var g = c.createLinearGradient(0, 0, 0, viewH);
    g.addColorStop(0, rgb(sky.top));
    g.addColorStop(1, rgb(sky.bottom));
    c.fillStyle = g;
    c.fillRect(0, 0, viewW, viewH);

    if (sky.stars > 0.02) drawStars(c, now, sky, viewW, viewH);
    drawSunMoon(c, state.hour, viewW, viewH);
    drawClouds(c, now, sky, sl, viewW);

    c.save();
    c.translate(-sl, 0);
    drawFar(c, sky, sl, viewW, gt);

    // Terreno: piazza e strada.
    c.fillStyle = rgb(sky.ground);
    c.fillRect(sl, gt, viewW + 2, GROUND_H);
    c.fillStyle = rgb(shade(sky.ground, 1.25));
    c.fillRect(sl, gt, viewW + 2, 2);
    c.fillStyle = rgb(sky.road);
    c.fillRect(sl, gt + 30, viewW + 2, GROUND_H - 30);
    c.fillStyle = rgb(shade(sky.road, 1.5));
    c.fillRect(sl, gt + 30, viewW + 2, 1);

    if (state.layout) {
      var blocks = state.layout.blocks;
      for (var i = 0; i < blocks.length; i++) {
        var block = blocks[i];
        var bx = MARGIN + block.x;
        if (bx + block.width < sl - 40 || bx > sl + viewW + 40) continue;
        for (var j = 0; j < block.buildings.length; j++) {
          drawBuilding(c, block, block.buildings[j], now, sky, gt);
        }
      }
    }

    // Tratteggio della strada, allineato al mondo.
    c.fillStyle = rgb(shade(sky.road, 1.9), 0.55);
    var dashFrom = Math.floor(sl / 30) * 30;
    for (var dx = dashFrom; dx < sl + viewW + 30; dx += 30) c.fillRect(dx, gt + 46, 14, 3);

    if (state.layout) drawLabels(c, sl, viewW, gt);
    c.restore();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    var step = state.reducedMotion ? 900 : 33;
    if (now - state.lastFrame < step) return;
    state.lastFrame = now;
    draw(now);
  }

  function startDrawLoop() {
    requestAnimationFrame(frame);
  }

  function bindCanvas() {
    els.canvas.addEventListener('click', function (ev) {
      var rect = els.canvas.getBoundingClientRect();
      var wx = ev.clientX - rect.left + els.viewport.scrollLeft;
      var wy = ev.clientY - rect.top;
      var hit = hitAt(wx, wy);
      if (hit) G.selectBuilding(hit.day, hit.repo, false);
    });

    els.canvas.addEventListener('mousemove', function (ev) {
      var rect = els.canvas.getBoundingClientRect();
      var wx = ev.clientX - rect.left + els.viewport.scrollLeft;
      var wy = ev.clientY - rect.top;
      var hit = hitAt(wx, wy);
      state.hover = hit ? { day: hit.day, repo: hit.repo } : null;
      els.canvas.classList.toggle('pointer', Boolean(hit));
    });

    els.canvas.addEventListener('mouseleave', function () {
      state.hover = null;
      els.canvas.classList.remove('pointer');
    });
  }

  G.initView = initView;
  G.resizeCanvas = resizeCanvas;
  G.startDrawLoop = startDrawLoop;
  G.bindCanvas = bindCanvas;
})();
