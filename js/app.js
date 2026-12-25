/*
 * Git City — dati, pannelli e aggiornamento live.
 * Dati: data.json (rigenerato da GitHub Actions) + eventi pubblici GitHub (~ogni 70s).
 * Cache: localStorage. Disegno 3D in js/city-view.js, filtro repo in js/repo-filter.js.
 */
(function () {
  'use strict';

  var Core = window.GitCityCore;
  if (!Core) { console.error('Git City: city-core.js non caricato'); return; }

  var USER = 'MrFranz2010';
  var CACHE_BASE = 'gitcity:v1:base';
  var CACHE_LIVE = 'gitcity:v1:live';
  var CACHE_HIDDEN = 'gitcity:v1:hidden';
  var CACHE_SETTINGS = 'gitcity:v1:settings';
  var POLL_MS = 70 * 1000;
  var BASE_REFRESH_MS = 5 * 60 * 1000;
  var EVENTS_URL = 'https://api.github.com/users/' + USER + '/events/public?per_page=100';
  var MARGIN = 22;
  var GROUND_H = 64;
  var FRESH_MS = 2800;
  var RECENT_MS = 36 * 3600 * 1000;

  var $ = function (id) { return document.getElementById(id); };
  var els = {};
  var toastTimer = null;

  var fmtInt = new Intl.NumberFormat('it-IT');
  var timeFmt = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' });
  var dayMonthFmt = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' });
  var shortDateFmt = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
  var fullDateFmt = new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  var state = {
    base: null, baseAt: 0, baseFromCache: false, baseError: false,
    live: [], liveAt: 0, liveError: null, apiBlockedUntil: 0,
    commits: [], visibleCommits: [], agg: null, allCounts: {}, layout: null, hits: [], blocksByDay: {},
    colors: {}, sortedRepos: [], fresh: {}, freshBuildings: {}, prevShas: null,
    hiddenRepos: {}, settings: { growth: 1, size: 1, theme: 'auto', uiTheme: 'dark', density: 1, quality: 'medium' }, selected: null, hover: null,
    viewW: 0, viewH: 0, dpr: 1, groundY: 0, scrollLeft: 0,
    hour: 0, sky: null, attempted: false, built: false,
    nextLiveAt: 0, nextBaseAt: 0, lastFrame: 0, reducedMotion: false,
    dragging: false, autoRotate: false, followEnd: true
  };

  // Oggetto condiviso con js/city-view.js e js/repo-filter.js.
  var G = window.GitCity = {
    Core: Core,
    USER: USER,
    state: state,
    els: els,
    MARGIN: MARGIN,
    GROUND_H: GROUND_H,
    FRESH_MS: FRESH_MS,
    selectBuilding: selectBuilding,
    currentHour: currentHour,
    rebuild: rebuild,
    saveHidden: saveHidden,
    applySettings: applySettings,
    showToast: showToast
  };

  /* ======================= Cache locale ======================= */

  function readCache(key) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      return obj && typeof obj === 'object' ? obj : null;
    } catch (e) { return null; }
  }

  function writeCache(key, data) {
    try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), data: data })); } catch (e) { /* quota o modalità privata */ }
  }

  function isBase(d) {
    return d && typeof d === 'object' && Array.isArray(d.repos) && Array.isArray(d.commits);
  }

  function loadHidden() {
    try {
      var list = JSON.parse(localStorage.getItem(CACHE_HIDDEN) || '[]');
      var out = {};
      if (Array.isArray(list)) list.forEach(function (r) { if (typeof r === 'string') out[r] = true; });
      return out;
    } catch (e) { return {}; }
  }

  function saveHidden() {
    try { localStorage.setItem(CACHE_HIDDEN, JSON.stringify(Object.keys(state.hiddenRepos))); } catch (e) { /* ignora */ }
  }

  // Impostazioni: salvate in gitcity:v1:settings, sempre validate da Core.normalizeSettings.
  function loadSettings() {
    try { return Core.normalizeSettings(JSON.parse(localStorage.getItem(CACHE_SETTINGS) || '{}')); }
    catch (e) { return Core.normalizeSettings({}); }
  }

  function saveSettings() {
    try { localStorage.setItem(CACHE_SETTINGS, JSON.stringify(state.settings)); } catch (e) { /* ignora */ }
  }

  // patch = { growth, size, theme, uiTheme, density, quality }: valida, salva e ricostruisce la città.
  function applySettings(patch) {
    var next = {}, k;
    for (k in state.settings) next[k] = state.settings[k];
    for (k in (patch || {})) next[k] = patch[k];
    state.settings = Core.normalizeSettings(next);
    saveSettings();
    // Tema chiaro/scuro dell'interfaccia.
    if (document.body) document.body.classList.toggle('light', state.settings.uiTheme === 'light');
    rebuild({});
    if (G.resizeCanvas) G.resizeCanvas();
  }

  /* ======================= Stato e dati ======================= */

  function rebuild(opts) {
    opts = opts || {};

    var baseCommits = state.base ? state.base.commits : [];
    var commits = Core.mergeCommits(baseCommits, state.live);
    state.commits = commits;
    state.visibleCommits = commits.filter(function (c) { return !state.hiddenRepos[c.repo]; });
    state.agg = Core.aggregate(state.visibleCommits);
    state.layout = Core.computeLayout(state.agg, { growth: state.settings.growth, size: state.settings.size, density: state.settings.density });

    // Colori e conteggi di tutte le repo (anche quelle nascoste): restano stabili.
    var allAgg = Core.aggregate(commits);
    state.allCounts = allAgg.perRepo;
    var names = {};
    (state.base ? state.base.repos : []).forEach(function (r) {
      if (r && r.name && !Core.isExcludedRepo(r.name)) names[r.name] = true;
    });
    Object.keys(allAgg.perRepo).forEach(function (r) { names[r] = true; });
    state.sortedRepos = Object.keys(names).sort(function (a, b) { return a.localeCompare(b); });
    state.colors = {};
    state.sortedRepos.forEach(function (r, i) {
      state.colors[r] = Core.PALETTE[i % Core.PALETTE.length];
    });

    state.blocksByDay = {};
    state.layout.blocks.forEach(function (b) { state.blocksByDay[b.day] = b; });

    // Il palazzo selezionato non c'è più (repo nascosta o giorno filtrato).
    if (state.selected && (state.hiddenRepos[state.selected.repo] || !state.blocksByDay[state.selected.day])) {
      state.selected = null;
    }

    // Commit mai visti prima (per scintille e avviso "nuovo commit").
    var shas = Object.create(null);
    var bySha = Object.create(null);
    for (var i = 0; i < commits.length; i++) { shas[commits[i].sha] = true; bySha[commits[i].sha] = commits[i]; }
    var newOnes = [];
    if (state.prevShas) {
      for (var j = 0; j < commits.length; j++) {
        if (!state.prevShas[commits[j].sha]) newOnes.push(commits[j]);
      }
    }
    state.prevShas = shas;

    var perfNow = performance.now();
    var nowMs = Date.now();
    var recentNew = newOnes.filter(function (c) {
      var t = Date.parse(c.date);
      return nowMs - t < RECENT_MS && t <= nowMs + 60000;
    });
    recentNew.forEach(function (c) { state.fresh[c.sha] = perfNow; });

    Object.keys(state.fresh).forEach(function (sha) {
      if (perfNow - state.fresh[sha] > FRESH_MS) delete state.fresh[sha];
    });
    state.freshBuildings = {};
    Object.keys(state.fresh).forEach(function (sha) {
      var c = bySha[sha];
      if (!c) return;
      var k = Core.dayKey(c.date) + '|' + c.repo;
      if (!state.freshBuildings[k]) state.freshBuildings[k] = { t: 0, n: 0 };
      state.freshBuildings[k].n++;
      state.freshBuildings[k].t = Math.max(state.freshBuildings[k].t, state.fresh[sha]);
    });

    if (opts.announce && recentNew.length) {
      var repos = [];
      recentNew.forEach(function (c) { if (repos.indexOf(c.repo) === -1) repos.push(c.repo); });
      var label = recentNew.length === 1 ? '1 nuovo commit' : recentNew.length + ' nuovi commit';
      var where = repos.slice(0, 2).join(', ') + (repos.length > 2 ? ' e altre repo' : '');
      showToast(label + ' in ' + where + ' — la città è cresciuta!');
    }

    state.built = true;
    if (G.onLayout) G.onLayout();
    G.resizeCanvas();
    renderStats();
    if (G.renderRepoPicker) G.renderRepoPicker();
    if (G.renderSettings) G.renderSettings();
    renderLatest();
    renderDetails();
    updateCanvasLabel();
    updateEmpty();
  }

  /* ======================= Rete ======================= */

  function withTimeout(promise, ms) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error('timeout')); }, ms);
      promise.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
    });
  }

  function fetchBase() {
    state.nextBaseAt = Date.now() + BASE_REFRESH_MS;
    return withTimeout(fetch('data.json', { cache: 'no-store' }), 12000)
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!isBase(data)) throw new Error('formato non valido');
        state.base = data;
        state.baseAt = Date.now();
        state.baseFromCache = false;
        state.baseError = false;
        writeCache(CACHE_BASE, data);
        return true;
      })
      .catch(function () {
        state.baseError = true;
        if (state.base) state.baseFromCache = true;
        return false;
      });
  }

  function fetchLive(opts) {
    opts = opts || {};
    if (state.apiBlockedUntil && Date.now() < state.apiBlockedUntil) return Promise.resolve(false);
    state.nextLiveAt = Date.now() + POLL_MS;
    return withTimeout(fetch(EVENTS_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store'
    }), 12000)
      .then(function (res) {
        if (res.status === 403 || res.status === 429) {
          var reset = Number(res.headers.get('x-ratelimit-reset') || 0) * 1000;
          var until = reset > Date.now() ? reset : Date.now() + 5 * 60000;
          state.apiBlockedUntil = Math.min(until, Date.now() + 30 * 60000);
          state.liveError = 'limit';
          return false;
        }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json().then(function (events) {
          if (!Array.isArray(events)) throw new Error('risposta non valida');
          var fresh = Core.eventsToCommits(events, USER);
          state.live = Core.mergeCommits(state.live, fresh).slice(0, 600);
          state.liveAt = Date.now();
          state.liveError = null;
          state.apiBlockedUntil = 0;
          writeCache(CACHE_LIVE, state.live);
          if (state.base || state.live.length) rebuild({ announce: Boolean(opts.announce) });
          return true;
        });
      })
      .catch(function () {
        if (state.liveError !== 'limit') state.liveError = 'network';
        return false;
      });
  }

  function refreshAll(opts) {
    opts = opts || {};
    return Promise.all([
      fetchBase().then(function (ok) { if (ok) rebuild({}); return ok; }),
      fetchLive({ announce: Boolean(opts.announce) })
    ]).then(function () {
      state.attempted = true;
      updateStatus();
      updateEmpty();
    });
  }

  function retryAll() {
    state.attempted = false;
    state.apiBlockedUntil = 0;
    state.liveError = null;
    state.baseError = false;
    updateEmpty();
    updateStatus();
    refreshAll({});
  }

  /* ======================= Stato della connessione ======================= */

  function baseWhenLabel() {
    if (!state.base) return '';
    var t = state.baseAt || Date.parse(state.base.generated_at) || 0;
    return t ? shortDateFmt.format(new Date(t)) : '';
  }

  function updateStatus() {
    var cls = 'status';
    var text = '';
    var timeStr = state.liveAt ? timeFmt.format(new Date(state.liveAt)) : '';

    if (!state.attempted && !state.built) {
      text = 'Carico i dati…';
    } else if (state.liveError === 'limit' && state.apiBlockedUntil > Date.now()) {
      cls += ' warn';
      var mins = Math.max(1, Math.ceil((state.apiBlockedUntil - Date.now()) / 60000));
      text = 'Limite API GitHub · nuovo tentativo tra ' + mins + ' min';
    } else if (state.liveError === 'network') {
      cls += ' warn';
      if (state.base) {
        text = 'Live non disponibile · uso i dati salvati';
        if (state.baseFromCache) text += ' (' + baseWhenLabel() + ')';
      } else {
        text = 'Live non disponibile · riprovo tra poco';
        if (!state.live.length) { cls = 'status err'; text = 'Dati non disponibili'; }
      }
    } else if (state.liveAt) {
      cls += ' ok';
      text = 'Live · aggiornato alle ' + timeStr;
      if (state.baseFromCache) text += ' · base in cache';
      else if (!state.base) text += ' · solo eventi recenti';
    } else if (state.base) {
      cls += state.baseFromCache ? ' warn' : ' ok';
      text = state.baseFromCache ? ('Cache locale · dati del ' + baseWhenLabel()) : ('Dati caricati · ' + baseWhenLabel());
    } else {
      cls += ' err';
      text = 'Dati non disponibili';
    }

    els.status.className = cls;
    els.statusText.textContent = text;
  }

  /* ======================= Pannelli (DOM) ======================= */

  function renderStats() {
    var st = Core.stats(state.visibleCommits);
    els.statCommits.textContent = fmtInt.format(st.total);
    els.statRepos.textContent = fmtInt.format(st.activeRepos);
    els.statStreak.textContent = fmtInt.format(st.currentStreak);
    els.statStreakSub.textContent = 'record ' + fmtInt.format(st.longestStreak) + (st.longestStreak === 1 ? ' giorno' : ' giorni');
    els.statTop.textContent = st.topRepo || '—';
    els.statTop.title = st.topRepo || '';
    els.statTopSub.textContent = st.topRepo ? fmtInt.format(st.topRepoCount) + ' commit' : '';
    els.statStreak.title = 'Giorni consecutivi con almeno un commit pubblico (solo repo selezionate). Record: ' + st.longestStreak + '.';
    els.statTop.closest('.stat').title = st.topRepo || '';
  }

  function formatWhen(dateStr) {
    var d = new Date(dateStr);
    var now = new Date();
    var key = Core.dayKey(d);
    var today = Core.dayKey(now);
    var yesterday = Core.dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
    var time = timeFmt.format(d);
    if (key === today) return 'oggi ' + time;
    if (key === yesterday) return 'ieri ' + time;
    if (d.getFullYear() === now.getFullYear()) return dayMonthFmt.format(d) + ', ' + time;
    return shortDateFmt.format(d) + ', ' + time;
  }

  function renderLatest() {
    var box = els.latestList;
    box.textContent = '';
    var list = state.visibleCommits.slice(0, 30);
    list.forEach(function (c) {
      var li = document.createElement('li');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'commit-item';
      btn.title = 'Mostra il palazzo di ' + c.repo + ' (' + Core.dayKey(c.date) + ')';

      var dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = state.colors[c.repo] || '#888';
      var text = document.createElement('span');
      text.className = 'commit-text';
      var msg = document.createElement('span');
      msg.className = 'commit-msg';
      msg.textContent = c.message;
      var meta = document.createElement('span');
      meta.className = 'commit-meta';
      meta.textContent = c.repo + ' · ' + formatWhen(c.date);
      text.appendChild(msg);
      text.appendChild(meta);

      btn.appendChild(dot);
      btn.appendChild(text);
      btn.addEventListener('click', function () { selectBuilding(Core.dayKey(c.date), c.repo, true); });
      li.appendChild(btn);
      box.appendChild(li);
    });
  }

  function renderDetails() {
    var box = els.details;
    box.textContent = '';
    if (!state.selected) {
      var hint = document.createElement('p');
      hint.className = 'muted';
      hint.textContent = 'Tocca un palazzo nella città (o un commit qui sotto) per vedere i suoi commit.';
      box.appendChild(hint);
      return;
    }
    var day = state.selected.day;
    var repo = state.selected.repo;
    var list = state.visibleCommits.filter(function (c) { return c.repo === repo && Core.dayKey(c.date) === day; });
    if (!list.length) {
      var none = document.createElement('p');
      none.className = 'muted';
      none.textContent = 'Nessun commit trovato per questo palazzo.';
      box.appendChild(none);
      return;
    }
    var block = state.blocksByDay[day];
    var b = null;
    if (block) {
      for (var i = 0; i < block.buildings.length; i++) {
        if (block.buildings[i].repo === repo) { b = block.buildings[i]; break; }
      }
    }
    var level = b ? b.level : Core.levelFor(list.length, state.settings.growth);

    var head = document.createElement('div');
    head.className = 'detail-head';
    var chip = document.createElement('span');
    chip.className = 'legend-chip';
    chip.style.background = state.colors[repo] || '#888';
    var link = document.createElement('a');
    link.className = 'detail-repo';
    link.href = 'https://github.com/' + USER + '/' + repo;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = repo;
    head.appendChild(chip);
    head.appendChild(link);
    box.appendChild(head);

    var parts = day.split('-');
    var dateEl = document.createElement('p');
    dateEl.className = 'detail-date';
    dateEl.textContent = 'Data del palazzo: ' + fullDateFmt.format(new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
    box.appendChild(dateEl);

    var badges = document.createElement('div');
    badges.className = 'badges';
    var b1 = document.createElement('span');
    b1.className = 'badge';
    b1.textContent = list.length + ' commit';
    var b2 = document.createElement('span');
    b2.className = 'badge alt';
    b2.textContent = level + (level === 1 ? ' piano' : ' piani');
    badges.appendChild(b1);
    badges.appendChild(b2);
    box.appendChild(badges);

    var ul = document.createElement('ul');
    ul.className = 'detail-list';
    list.forEach(function (c) {
      var li = document.createElement('li');
      var a = document.createElement('a');
      a.href = c.url || ('https://github.com/' + USER + '/' + c.repo + '/commit/' + c.sha);
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = c.message;
      a.title = c.message;
      var t = document.createElement('span');
      t.className = 'time';
      t.textContent = timeFmt.format(new Date(c.date));
      li.appendChild(a);
      li.appendChild(t);
      ul.appendChild(li);
    });
    box.appendChild(ul);
  }

  function selectBuilding(day, repo, fromList) {
    state.selected = { day: day, repo: repo };
    renderDetails();
    if (G.focusOn) G.focusOn(day);
    if (fromList && els.detailsPanel.scrollIntoView) {
      try { els.detailsPanel.scrollIntoView({ behavior: state.reducedMotion ? 'auto' : 'smooth', block: 'nearest' }); } catch (e) { /* ignora */ }
    }
  }

  function setEmptyContent(title, sub, btnLabel) {
    els.empty.textContent = '';
    var h = document.createElement('p');
    h.className = 'empty-title';
    h.textContent = title;
    var p = document.createElement('p');
    p.className = 'empty-sub';
    p.textContent = sub;
    els.empty.appendChild(h);
    els.empty.appendChild(p);
    if (btnLabel) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'retry';
      b.textContent = btnLabel;
      b.addEventListener('click', retryAll);
      els.empty.appendChild(b);
    }
  }

  function updateEmpty() {
    if (state.built && state.visibleCommits.length > 0) { els.empty.hidden = true; return; }
    els.empty.hidden = false;
    if (!state.attempted && !state.built) {
      setEmptyContent('Carico la città…', 'Recupero i commit pubblici di ' + USER + '.', null);
      return;
    }
    if (state.built && state.commits.length > 0 && state.visibleCommits.length === 0) {
      setEmptyContent('Nessuna repo selezionata.', 'Riattiva almeno una repo nel pannello "Repo nella città" per vedere la città.', null);
      return;
    }
    var hasData = Boolean(state.base) || state.live.length > 0;
    if (!hasData && (state.baseError || state.liveError)) {
      setEmptyContent('Non riesco a caricare i dati della città.', 'Controlla la connessione: il sito riprova da solo. Puoi anche riprovare ora.', 'Riprova');
      return;
    }
    setEmptyContent('Nessun commit pubblico trovato per ora.', 'Quando arriva un nuovo commit pubblico, qui nascerà il primo palazzo.', null);
  }

  function showToast(msg) {
    var toast = els.toast || $('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.hidden = true; }, 4500);
  }

  function updateCanvasLabel() {
    var st = Core.stats(state.visibleCommits);
    els.canvas.setAttribute('aria-label',
      'Città 3D dei commit pubblici di ' + USER + ': ' + st.total + ' commit in ' + st.activeRepos +
      ' repo, ' + st.activeDays + ' giorni attivi. Ogni palazzo è un giorno e una repo; i commit recenti sono anche nell\'elenco "Ultimi commit".');
  }

  function currentHour() {
    var d = new Date();
    return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
  }

  /* ======================= Eventi e avvio ======================= */

  function cacheDom() {
    els.viewport = $('city-viewport');
    els.world = $('city-world');
    els.canvas = $('city');
    els.empty = $('city-empty');
    els.status = $('status');
    els.statusText = $('status-text');
    els.statCommits = $('stat-commits');
    els.statRepos = $('stat-repos');
    els.statStreak = $('stat-streak');
    els.statStreakSub = $('stat-streak-sub');
    els.statTop = $('stat-top');
    els.statTopSub = $('stat-top-sub');
    els.details = $('details');
    els.detailsPanel = $('details-panel');
    els.latestList = $('latest-list');
    els.toast = $('toast');
  }

  function bindEvents() {
    var resizeTimer = null;
    window.addEventListener('resize', function () {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () { G.resizeCanvas(); }, 120);
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        state.hour = currentHour();
        if (state.attempted && state.nextLiveAt && Date.now() >= state.nextLiveAt) fetchLive({ announce: true });
        updateStatus();
      }
    });

    try {
      var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      state.reducedMotion = mq.matches;
      if (mq.addEventListener) mq.addEventListener('change', function (e) { state.reducedMotion = e.matches; });
    } catch (e) { /* ignora */ }
  }

  function tick() {
    var now = Date.now();
    state.hour = currentHour();
    if (document.visibilityState !== 'visible') return;
    if (state.attempted) {
      if (now >= state.nextLiveAt) fetchLive({ announce: true });
      if (now >= state.nextBaseAt) {
        state.nextBaseAt = now + BASE_REFRESH_MS;
        fetchBase().then(function (ok) {
          if (ok) rebuild({});
          updateStatus();
          updateEmpty();
        });
      }
    }
    if (state.liveError === 'limit' || (state.liveError === 'network' && state.baseFromCache)) updateStatus();
  }

  function init() {
    cacheDom();
    state.hiddenRepos = loadHidden();
    state.settings = loadSettings();
    if (document.body) document.body.classList.toggle('light', state.settings.uiTheme === 'light');
    G.initView();
    state.hour = currentHour();
    bindEvents();
    G.bindCanvas();
    if (G.initRepoFilter) G.initRepoFilter();
    if (G.initSettings) G.initSettings();

    // 1) Mostra subito quello che c'è in cache (se c'è).
    var cachedBase = readCache(CACHE_BASE);
    var cachedLive = readCache(CACHE_LIVE);
    if (cachedBase && isBase(cachedBase.data)) {
      state.base = cachedBase.data;
      state.baseAt = cachedBase.at || 0;
      state.baseFromCache = true;
    }
    if (cachedLive && Array.isArray(cachedLive.data)) {
      state.live = Core.mergeCommits(cachedLive.data).slice(0, 600);
    }
    if (state.base || state.live.length) rebuild({ initial: true });
    else updateEmpty();
    updateStatus();

    G.startDrawLoop();
    setInterval(tick, 1000);

    // 2) Poi aggiorna da data.json e dagli eventi pubblici di GitHub.
    refreshAll({});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
