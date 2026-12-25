/*
 * Git City — logica pura (nessun DOM).
 * Usata dal browser (window.GitCityCore) e dai controlli automatici (Node).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.GitCityCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // La repo del sito non è un progetto di Franz: non fa crescere la città.
  var EXCLUDED_REPOS = ['git-city'];

  // Colori dei quartieri (repo), assegnati in ordine alfabetico di nome repo.
  var PALETTE = [
    '#ff6b6b', '#ffd166', '#06d6a0', '#4dabf7', '#b197fc', '#f783ac',
    '#ffa94d', '#63e6be', '#74c0fc', '#e599f7', '#a9e34b', '#ff8787',
    '#66d9e8', '#f06595'
  ];

  // Geometria dei palazzi (in unità del mondo).
  var BUILDING_W = 32;
  var SLOT_W = 38;
  var LANE_W = 34; // distanza tra le corsie (z) delle repo nello stesso giorno
  var DEPTH = 30;  // profondità (z) di un palazzo
  var BLOCK_PAD = 8;
  var BASE_H = 22;
  var FLOOR_H = 15;
  var MAX_LEVELS = 12;
  // Impostazioni modificabili: fattore di crescita, dimensione palazzi, tema del cielo.
  var GROWTH_MIN = 0.25;
  var GROWTH_MAX = 5;
  var SIZE_MIN = 0.6;
  var SIZE_MAX = 1.5;
  var DENSITY_MIN = 0.5;
  var DENSITY_MAX = 2;
  var DEFAULT_SETTINGS = { growth: 1, size: 1, theme: 'auto', uiTheme: 'dark', density: 1, quality: 'medium' };
  // Spazi tra i giorni: piccolo, per giorno vuoto, per lungo vuoto (compressi).
  var GAP_SMALL = 12;
  var GAP_DAY = 24;
  var GAP_LONG = 78;
  var LONG_GAP_MIN = 3; // da 3 giorni vuoti in su si comprime

  var DAY_MS = 86400000;

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  // Chiave del giorno locale (YYYY-MM-DD) di una data ISO.
  function dayKey(value) {
    var d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function keyToUTC(key) { return Date.parse(key + 'T00:00:00Z'); }
  function keyFromUTC(ms) { return new Date(ms).toISOString().slice(0, 10); }

  function isExcludedRepo(repo) {
    return EXCLUDED_REPOS.indexOf(String(repo || '').toLowerCase()) !== -1;
  }

  function normalizeCommit(raw) {
    if (!raw || !raw.sha || !raw.repo || !raw.date) return null;
    if (isExcludedRepo(raw.repo)) return null;
    var d = new Date(raw.date);
    if (isNaN(d.getTime())) return null;
    var msg = String(raw.message || '').split('\n')[0].trim() || '(senza messaggio)';
    var repo = String(raw.repo);
    var sha = String(raw.sha);
    return {
      sha: sha,
      repo: repo,
      message: msg.slice(0, 160),
      date: d.toISOString(),
      url: raw.url || ('https://github.com/MrFranz2010/' + repo + '/commit/' + sha)
    };
  }

  // Unisce più elenchi di commit, toglie i doppioni (per sha) e ordina dal più recente.
  // In caso di doppione vince il primo elenco passato (i dati di data.json hanno la data dell'autore).
  function mergeCommits() {
    var seen = Object.create(null);
    var out = [];
    for (var i = 0; i < arguments.length; i++) {
      var list = arguments[i] || [];
      for (var j = 0; j < list.length; j++) {
        var c = normalizeCommit(list[j]);
        if (!c || seen[c.sha]) continue;
        seen[c.sha] = true;
        out.push(c);
      }
    }
    out.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return a.sha < b.sha ? -1 : a.sha > b.sha ? 1 : 0;
    });
    return out;
  }

  // Converte gli eventi pubblici di GitHub in commit (solo push nelle repo di Franz).
  function eventsToCommits(events, user) {
    var u = String(user || 'MrFranz2010').toLowerCase();
    var out = [];
    if (!Array.isArray(events)) return out;
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      if (!ev || ev.type !== 'PushEvent') continue;
      var name = ev.repo && ev.repo.name ? String(ev.repo.name) : '';
      var parts = name.split('/');
      if (parts.length !== 2) continue;
      if (parts[0].toLowerCase() !== u) continue;
      var repo = parts[1];
      if (isExcludedRepo(repo)) continue;
      var list = ev.payload && Array.isArray(ev.payload.commits) ? ev.payload.commits : [];
      for (var j = 0; j < list.length; j++) {
        var c = list[j];
        if (!c || !c.sha) continue;
        var norm = normalizeCommit({
          sha: c.sha,
          repo: repo,
          message: c.message || '',
          date: ev.created_at,
          url: 'https://github.com/' + name + '/commit/' + c.sha
        });
        if (norm) out.push(norm);
      }
    }
    return mergeCommits(out);
  }

  // Raggruppa i commit per giorno locale e per repo.
  // Risultato: { days: { "YYYY-MM-DD": { repo: numeroCommit } }, perRepo: { repo: totale }, total }
  function aggregate(commits) {
    var days = Object.create(null);
    var perRepo = Object.create(null);
    var total = 0;
    var list = Array.isArray(commits) ? commits : [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c || isExcludedRepo(c.repo)) continue;
      var key = dayKey(c.date);
      if (!key) continue;
      total++;
      if (!days[key]) days[key] = Object.create(null);
      days[key][c.repo] = (days[key][c.repo] || 0) + 1;
      perRepo[c.repo] = (perRepo[c.repo] || 0) + 1;
    }
    return { days: days, perRepo: perRepo, total: total };
  }

  // Più commit in un giorno = palazzo più alto.
  // Piani = (1 + ceil(log2(commit + 1))) * fattore di crescita, tra 1 e MAX_LEVELS * GROWTH_MAX.
  // Con il fattore normale (1): da 2 piani per 1 commit fino a 12 piani.
  function levelFor(count, growth) {
    var c = Math.max(0, Number(count) || 0);
    if (c <= 0) return 0;
    var g = Number(growth);
    if (!isFinite(g) || g <= 0) g = 1;
    g = Math.min(GROWTH_MAX, Math.max(GROWTH_MIN, g));
    var base = 1 + Math.ceil(Math.log2(c + 1));
    return Math.max(1, Math.min(MAX_LEVELS * GROWTH_MAX, Math.round(base * g)));
  }

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // Valida le impostazioni arrivate da localStorage o dall'interfaccia.
  // Valori mancanti o non validi tornano ai valori normali; quelli fuori scala vengono limitati.
  function normalizeSettings(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var g = raw.growth === undefined || raw.growth === null || raw.growth === '' ? NaN : Number(raw.growth);
    if (!isFinite(g)) g = DEFAULT_SETTINGS.growth;
    var s = raw.size === undefined || raw.size === null || raw.size === '' ? NaN : Number(raw.size);
    if (!isFinite(s)) s = DEFAULT_SETTINGS.size;
    var t = raw.theme === 'day' || raw.theme === 'night' ? raw.theme : 'auto';
    var ui = raw.uiTheme === 'light' ? 'light' : 'dark';
    var d = raw.density === undefined || raw.density === null || raw.density === '' ? NaN : Number(raw.density);
    if (!isFinite(d)) d = DEFAULT_SETTINGS.density;
    var q = (raw.quality === 'low' || raw.quality === 'medium' || raw.quality === 'high') ? raw.quality : DEFAULT_SETTINGS.quality;
    return {
      growth: Math.round(clamp(g, GROWTH_MIN, GROWTH_MAX) * 100) / 100,
      size: Math.round(clamp(s, SIZE_MIN, SIZE_MAX) * 100) / 100,
      theme: t,
      uiTheme: ui,
      density: Math.round(clamp(d, DENSITY_MIN, DENSITY_MAX) * 100) / 100,
      quality: q
    };
  }

  function heightForLevel(level) {
    return BASE_H + Math.max(0, level) * FLOOR_H;
  }

  // Dispone i palazzi in una linea del tempo: un blocco per ogni giorno con commit.
  // I giorni vuoti diventano piccoli spazi; i vuoti lunghi sono compressi.
  // opts: { growth, size }. Con i valori normali (1, 1) il layout è quello di sempre.
  function computeLayout(agg, opts) {
    opts = opts || {};
    var growth = opts.growth;
    var size = Number(opts.size);
    if (!isFinite(size) || size <= 0) size = 1;
    size = clamp(size, SIZE_MIN, SIZE_MAX);
    var density = Number(opts.density);
    if (!isFinite(density) || density <= 0) density = 1;
    density = clamp(density, DENSITY_MIN, DENSITY_MAX);
    var bw = Math.max(14, Math.round(BUILDING_W * size));      // 32 con size 1
    var slot = Math.max(bw + 2, bw + Math.round((SLOT_W - BUILDING_W) * size / density));  // 38 con size 1
    var pad = Math.max(4, Math.round(BLOCK_PAD * size));       // 8 con size 1
    var depth = Math.round(DEPTH * size * 10) / 10;            // 30 con size 1
    var lane = depth + 4;                                      // 34 con size 1
    var keys = agg && agg.days ? Object.keys(agg.days).sort() : [];
    var blocks = [];
    var x = 0;
    var prev = null;
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      var gapDays = 0;
      if (prev !== null) {
        gapDays = Math.max(0, Math.round((keyToUTC(key) - keyToUTC(prev)) / DAY_MS) - 1);
        if (gapDays <= 0) x += GAP_SMALL;
        else if (gapDays < LONG_GAP_MIN) x += GAP_DAY * gapDays;
        else x += GAP_LONG;
      }
      var repos = Object.keys(agg.days[key]).sort();
      var width = pad * 2 + repos.length * slot - (slot - bw);
      var buildings = [];
      for (var j = 0; j < repos.length; j++) {
        var repo = repos[j];
        var count = agg.days[key][repo];
        var level = levelFor(count, growth);
        buildings.push({
          repo: repo,
          count: count,
          level: level,
          height: heightForLevel(level),
          x: x + pad + j * slot,
          z: (j - (repos.length - 1) / 2) * lane,
          depth: depth,
          width: bw
        });
      }
      blocks.push({ day: key, x: x, width: width, gapDays: gapDays, buildings: buildings });
      x += width;
      prev = key;
    }
    return {
      blocks: blocks,
      totalWidth: x,
      firstDay: keys[0] || null,
      lastDay: keys[keys.length - 1] || null
    };
  }

  // Streak: giorni consecutivi con almeno un commit.
  // Se oggi non ha ancora commit, la streak continua da ieri.
  function streak(days, todayKey) {
    var keys = Object.keys(days || {}).sort();
    var set = Object.create(null);
    for (var i = 0; i < keys.length; i++) set[keys[i]] = true;

    var today = todayKey || dayKey(new Date());
    var current = 0;
    var d = keyToUTC(today);
    if (isNaN(d)) d = keyToUTC(dayKey(new Date()));
    if (!set[keyFromUTC(d)]) d -= DAY_MS;
    while (set[keyFromUTC(d)]) {
      current++;
      d -= DAY_MS;
    }

    var longest = 0;
    var run = 0;
    var prev = null;
    for (var k = 0; k < keys.length; k++) {
      var t = keyToUTC(keys[k]);
      if (prev !== null && t - prev === DAY_MS) run++;
      else run = 1;
      if (run > longest) longest = run;
      prev = t;
    }
    return { current: current, longest: longest };
  }

  function stats(commits, todayKey) {
    var agg = aggregate(commits);
    var st = streak(agg.days, todayKey);
    var topRepo = null;
    var topCount = 0;
    var repos = Object.keys(agg.perRepo);
    for (var i = 0; i < repos.length; i++) {
      var r = repos[i];
      var n = agg.perRepo[r];
      if (n > topCount || (n === topCount && topRepo !== null && r < topRepo)) {
        topRepo = r;
        topCount = n;
      }
    }
    var dayKeys = Object.keys(agg.days).sort();
    return {
      total: agg.total,
      activeRepos: repos.length,
      perRepo: agg.perRepo,
      currentStreak: st.current,
      longestStreak: st.longest,
      topRepo: topRepo,
      topRepoCount: topCount,
      activeDays: dayKeys.length,
      firstDay: dayKeys[0] || null,
      lastDay: dayKeys[dayKeys.length - 1] || null
    };
  }

  function hashInt(str) {
    var h = 2166136261;
    var s = String(str);
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function hash01(str) {
    return hashInt(str) / 4294967296;
  }

  function colorFor(repo, sortedRepoNames) {
    var idx = Array.isArray(sortedRepoNames) ? sortedRepoNames.indexOf(repo) : -1;
    if (idx < 0) idx = hashInt(String(repo));
    return PALETTE[((idx % PALETTE.length) + PALETTE.length) % PALETTE.length];
  }

  return {
    EXCLUDED_REPOS: EXCLUDED_REPOS,
    PALETTE: PALETTE,
    BUILDING_W: BUILDING_W,
    SLOT_W: SLOT_W,
    LANE_W: LANE_W,
    DEPTH: DEPTH,
    BLOCK_PAD: BLOCK_PAD,
    BASE_H: BASE_H,
    FLOOR_H: FLOOR_H,
    MAX_LEVELS: MAX_LEVELS,
    GROWTH_MIN: GROWTH_MIN,
    GROWTH_MAX: GROWTH_MAX,
    SIZE_MIN: SIZE_MIN,
    SIZE_MAX: SIZE_MAX,
    DENSITY_MIN: DENSITY_MIN,
    DENSITY_MAX: DENSITY_MAX,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    GAP_SMALL: GAP_SMALL,
    GAP_DAY: GAP_DAY,
    GAP_LONG: GAP_LONG,
    LONG_GAP_MIN: LONG_GAP_MIN,
    dayKey: dayKey,
    keyToUTC: keyToUTC,
    keyFromUTC: keyFromUTC,
    isExcludedRepo: isExcludedRepo,
    normalizeCommit: normalizeCommit,
    mergeCommits: mergeCommits,
    eventsToCommits: eventsToCommits,
    aggregate: aggregate,
    levelFor: levelFor,
    heightForLevel: heightForLevel,
    normalizeSettings: normalizeSettings,
    computeLayout: computeLayout,
    streak: streak,
    stats: stats,
    hashInt: hashInt,
    hash01: hash01,
    colorFor: colorFor
  };
});
