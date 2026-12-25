#!/usr/bin/env node
// Controllo automatico di Git City: dati, logica, pagina statica e workflow.
// Uso: node scripts/check.mjs   (nessuna dipendenza esterna)

import { readFile, access, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USER = 'MrFranz2010';
const require = createRequire(import.meta.url);
const Core = require(path.join(ROOT, 'js', 'city-core.js'));

let passed = 0;
let failed = 0;

function ok(cond, msg) {
  if (cond) { passed++; console.log('  ok  ' + msg); }
  else { failed++; console.error('  FAIL ' + msg); }
}
function section(name) { console.log('\n== ' + name); }
function assertThrows(fn, msg) { let threw = false; try { fn(); } catch { threw = true; } ok(threw, msg); }
async function exists(rel) { try { await access(path.join(ROOT, rel)); return true; } catch { return false; } }

/* ---------------- 1. Dati ---------------- */
section('Dati (data.json)');
const data = JSON.parse(await readFile(path.join(ROOT, 'data.json'), 'utf8'));
ok(data.user === USER, 'utente = ' + USER);
ok(typeof data.generated_at === 'string' && !isNaN(Date.parse(data.generated_at)), 'generated_at valido');
ok(Array.isArray(data.repos) && data.repos.length > 0, 'lista repo presente (' + data.repos.length + ')');
ok(Array.isArray(data.commits) && data.commits.length > 0, 'lista commit presente (' + data.commits.length + ')');
ok(data.commits.length >= data.repos.length, 'almeno un commit per repo');

const repoNames = new Set(data.repos.map((r) => r.name));
ok(repoNames.size === data.repos.length, 'nessuna repo duplicata');
let badCommit = 0;
let excluded = 0;
let badUrl = 0;
const shas = new Set();
let duplicates = 0;
for (const c of data.commits) {
  if (!c || !/^[0-9a-f]{7,40}$/.test(String(c.sha))) badCommit++;
  else if (shas.has(c.sha)) duplicates++;
  else shas.add(c.sha);
  if (!c || !repoNames.has(c.repo)) badCommit++;
  if (!c || typeof c.message !== 'string' || c.message.trim() === '') badCommit++;
  if (!c || isNaN(Date.parse(c.date))) badCommit++;
  if (c && Core.isExcludedRepo(c.repo)) excluded++;
  if (c && c.url && !String(c.url).startsWith('https://github.com/' + USER + '/')) badUrl++;
}
ok(badCommit === 0, 'ogni commit ha sha, repo nota, messaggio e data validi');
ok(duplicates === 0, 'nessuno sha duplicato');
ok(excluded === 0, 'la repo del sito (git-city) non è conteggiata');
ok(badUrl === 0, 'gli url dei commit puntano a github.com/' + USER);
ok(data.repos.every((r) => typeof r.name === 'string' && r.name.length > 0 && !Core.isExcludedRepo(r.name)), 'nomi repo validi');
ok(data.commits.every((c) => typeof c.date === 'string' && !isNaN(Date.parse(c.date))), 'tutte le date sono ISO valide');

/* ---------------- 2. Logica della città ---------------- */
section('Regole della città (js/city-core.js)');

// Più commit = palazzo più alto.
ok(Core.levelFor(1) >= 2, '1 commit = almeno 2 piani');
ok(Core.levelFor(2) > Core.levelFor(1), '2 commit > 1 commit');
ok(Core.levelFor(5) > Core.levelFor(2), '5 commit > 2 commit');
ok(Core.levelFor(20) > Core.levelFor(5), '20 commit > 5 commit');
ok(Core.levelFor(500) <= Core.MAX_LEVELS, 'altezza massima rispettata');
ok(Core.levelFor(0) === 0, '0 commit = nessun palazzo');
let monotone = true;
for (let n = 1; n < 400; n++) if (Core.levelFor(n + 1) < Core.levelFor(n)) monotone = false;
ok(monotone, 'altezza mai decrescente al crescere dei commit');
ok(Core.heightForLevel(Core.levelFor(4)) > Core.heightForLevel(Core.levelFor(1)), 'palazzo con più commit è più alto in pixel');

// Unione, doppioni, esclusione di git-city.
// Impostazioni: fattore di crescita, dimensione palazzi, validazione.
ok(Core.levelFor(4, 1) === Core.levelFor(4), 'fattore 1 = valori normali');
ok(Core.GROWTH_MIN === 0.25 && Core.GROWTH_MAX === 5 && Core.SIZE_MIN === 0.6 && Core.SIZE_MAX === 1.5, 'intervalli delle impostazioni (0.25–5 e 0.6–1.5)');
ok(Core.DEFAULT_SETTINGS.growth === 1 && Core.DEFAULT_SETTINGS.size === 1 && Core.DEFAULT_SETTINGS.theme === 'auto' && Core.DEFAULT_SETTINGS.uiTheme === 'dark' && Core.DEFAULT_SETTINGS.density === 1 && Core.DEFAULT_SETTINGS.quality === 'medium', 'valori normali: fattore 1, dimensione 1, densità 1, tema automatico/scuro, qualità media');
ok(Core.DENSITY_MIN === 0.5 && Core.DENSITY_MAX === 2, 'intervallo densità 0.5–2');
ok(Core.levelFor(10, 0.25) < Core.levelFor(10, 1) && Core.levelFor(10, 5) > Core.levelFor(10, 1), 'il fattore di crescita cambia i piani');
ok(Core.heightForLevel(Core.levelFor(10, 5)) > Core.heightForLevel(Core.levelFor(10, 1)) * 2, 'fattore 5 = palazzi molto più alti (3D e numeri)');
ok(Core.levelFor(10, 0.25) >= 1 && Core.levelFor(100000, 5) <= Core.MAX_LEVELS * Core.GROWTH_MAX, 'piani sempre tra 1 e il massimo (60)');
ok(Core.levelFor(1, 0.25) === 1 && Core.levelFor(1, 5) === 10, 'esempi: 1 commit = 1 piano a 0.25, 10 piani a 5');
const nsDefault = Core.normalizeSettings({});
ok(nsDefault.growth === 1 && nsDefault.size === 1 && nsDefault.theme === 'auto', 'impostazioni mancanti o vuote = valori normali');
ok(Core.normalizeSettings(null).growth === 1, 'impostazioni nulle = valori normali');
ok(Core.normalizeSettings({ growth: 99, size: 99, theme: 'xyz' }).growth === 5 && Core.normalizeSettings({ size: 99 }).size === 1.5 && Core.normalizeSettings({ theme: 'xyz' }).theme === 'auto', 'valori fuori scala limitati al massimo');
ok(Core.normalizeSettings({ uiTheme: 'light', density: 99, quality: 'high' }).uiTheme === 'light' && Core.normalizeSettings({ density: 99 }).density === 2 && Core.normalizeSettings({ quality: 'high' }).quality === 'high', 'nuove impostazioni valide accettate');
ok(Core.normalizeSettings({ uiTheme: 'foo', density: 0.01, quality: 'foo' }).uiTheme === 'dark' && Core.normalizeSettings({ density: 0.01 }).density === 0.5 && Core.normalizeSettings({ quality: 'foo' }).quality === 'medium', 'nuove impostazioni non valide tornano ai valori normali');
ok(Core.normalizeSettings({ growth: 0.01, size: 0.01 }).growth === 0.25 && Core.normalizeSettings({ size: 0.01 }).size === 0.6, 'valori fuori scala limitati al minimo');
const ns = Core.normalizeSettings({ growth: '2.5', size: 1.25, theme: 'night' });
ok(ns.growth === 2.5 && ns.size === 1.25 && ns.theme === 'night', 'impostazioni valide accettate (anche da testo)');
ok(Core.normalizeSettings({ growth: 'abc', size: null }).growth === 1 && Core.normalizeSettings({ size: null }).size === 1, 'impostazioni non numeriche = valori normali');

const merged = Core.mergeCommits(
  [{ sha: 'aaa1111', repo: 'ai', message: 'uno', date: '2026-12-01T10:00:00Z' }],
  [
    { sha: 'aaa1111', repo: 'ai', message: 'duplicato', date: '2026-12-02T10:00:00Z' },
    { sha: 'bbb2222', repo: 'git-city', message: 'sito', date: '2026-12-02T10:00:00Z' },
    { sha: 'ccc3333', repo: 'palle', message: 'tre', date: '2026-12-03T10:00:00Z' },
  ]
);
ok(merged.length === 2, 'doppioni uniti e repo git-city esclusa');
ok(merged[0].sha === 'ccc3333', 'commit ordinati dal più recente');
ok(merged[1].message === 'uno', 'in caso di doppione vince il dato di data.json');

// Eventi pubblici -> commit.
const events = [
  { type: 'PushEvent', repo: { name: 'MrFranz2010/nokk-dock' }, created_at: '2026-12-19T10:00:00Z', payload: { commits: [{ sha: 'eee4444', message: 'dock: fix\n\ncorpo' }] } },
  { type: 'PushEvent', repo: { name: 'MrFranz2010/git-city' }, created_at: '2026-12-19T10:00:00Z', payload: { commits: [{ sha: 'fff5555', message: 'sito' }] } },
  { type: 'PushEvent', repo: { name: 'altroUtente/repo' }, created_at: '2026-12-19T10:00:00Z', payload: { commits: [{ sha: 'ggg6666', message: 'altro' }] } },
  { type: 'WatchEvent', repo: { name: 'MrFranz2010/ai' }, created_at: '2026-12-19T10:00:00Z', payload: {} },
];
const fromEvents = Core.eventsToCommits(events, USER);
ok(fromEvents.length === 1, 'dagli eventi pubblici conta solo il push nelle repo di Franz');
ok(fromEvents[0].repo === 'nokk-dock' && fromEvents[0].message === 'dock: fix', 'messaggio sulla prima riga e repo corretto');
ok(fromEvents[0].url === 'https://github.com/MrFranz2010/nokk-dock/commit/eee4444', 'url del commit costruito bene');

// Aggregazione per giorno e repo.
const sample = [
  { sha: '1', repo: 'ai', message: 'a', date: new Date(2026, 11, 18, 10, 0).toISOString() },
  { sha: '2', repo: 'ai', message: 'b', date: new Date(2026, 11, 18, 12, 0).toISOString() },
  { sha: '3', repo: 'palle', message: 'c', date: new Date(2026, 11, 18, 13, 0).toISOString() },
  { sha: '4', repo: 'palle', message: 'd', date: new Date(2026, 11, 19, 9, 0).toISOString() },
];
const agg = Core.aggregate(sample);
ok(agg.days['2026-12-18'].ai === 2 && agg.days['2026-12-18'].palle === 1, 'commit raggruppati per giorno e repo');
ok(agg.days['2026-12-19'].palle === 1 && agg.perRepo.palle === 2, 'totali per repo corretti');
ok(agg.total === 4, 'totale commit corretto');

// Layout: un blocco per giorno, un palazzo per repo attiva in quel giorno.
const layout = Core.computeLayout(agg);
ok(layout.blocks.length === 2, 'un blocco per ogni giorno con commit');
ok(layout.blocks[0].buildings.length === 2, 'un palazzo per ogni repo attiva nel giorno');
ok(layout.blocks[0].buildings.find((b) => b.repo === 'ai').height > layout.blocks[0].buildings.find((b) => b.repo === 'palle').height, 'nel giorno, chi ha più commit ha il palazzo più alto');
let inside = true;
for (const b of layout.blocks) for (const bd of b.buildings) if (bd.x < b.x || bd.x + bd.width > b.x + b.width) inside = false;
ok(inside, 'tutti i palazzi stanno dentro il loro blocco');
ok(layout.blocks[1].x > layout.blocks[0].x + layout.blocks[0].width, 'blocchi in ordine di tempo senza sovrapposizioni');
ok(layout.totalWidth > 0, 'larghezza totale della città positiva');
ok(Core.DEPTH === 30 && Core.LANE_W === 34, 'corsie e profondità 3D definite');
const laneZ = layout.blocks[0].buildings.map((b) => b.z).sort((a, b) => a - b);
ok(laneZ.length === 2 && Math.abs(laneZ[0] + 17) < 1e-9 && Math.abs(laneZ[1] - 17) < 1e-9, 'palazzi su corsie diverse in profondità (z = -17, +17)');
ok(layout.blocks.every((b) => b.buildings.every((bd) => typeof bd.z === 'number')), 'ogni palazzo ha una posizione z');
const tallLayout = Core.computeLayout(agg, { growth: 5, size: 1 });
ok(tallLayout.blocks[0].buildings[0].height > layout.blocks[0].buildings[0].height * 2, 'layout con fattore 5: palazzi molto più alti');
ok(tallLayout.blocks[0].buildings[0].level > layout.blocks[0].buildings[0].level, 'layout con fattore 5: più piani mostrati');
const bigLayout = Core.computeLayout(agg, { growth: 1, size: 1.4 });
ok(bigLayout.blocks[0].buildings[0].width > layout.blocks[0].buildings[0].width && bigLayout.blocks[0].buildings[0].depth > layout.blocks[0].buildings[0].depth, 'dimensione palazzi: palazzi più larghi e profondi');
ok(bigLayout.totalWidth > layout.totalWidth, 'dimensione palazzi: città più distesa');
const denseLayout = Core.computeLayout(agg, { growth: 1, size: 1, density: 2 });
ok(denseLayout.totalWidth < layout.totalWidth, 'densità alta: città più compatta');
ok(bigLayout.blocks[0].buildings[0].height === layout.blocks[0].buildings[0].height, 'dimensione palazzi non cambia l\'altezza');

// Streak.
ok(Core.streak({}, '2026-12-19').current === 0, 'nessun giorno = streak 0');
ok(Core.streak({ '2026-12-17': {}, '2026-12-18': {}, '2026-12-19': {} }, '2026-12-19').current === 3, 'streak di 3 giorni fino a oggi');
ok(Core.streak({ '2026-12-17': {}, '2026-12-18': {} }, '2026-12-19').current === 2, 'se oggi non c\'è ancora un commit la streak continua da ieri');
ok(Core.streak({ '2026-12-16': {}, '2026-12-18': {} }, '2026-12-19').current === 1, 'con un buco ma un commit ieri la streak riparte da 1');
ok(Core.streak({ '2026-12-15': {}, '2026-12-16': {} }, '2026-12-19').current === 0, 'se mancano oggi e ieri la streak attuale è 0');
ok(Core.streak({ '2026-12-10': {}, '2026-12-11': {}, '2026-12-12': {}, '2026-12-15': {} }, '2026-12-19').longest === 3, 'record della streak calcolato bene');

// Statistiche sui dati veri.
const st = Core.stats(data.commits, '2026-12-19');
ok(st.total === data.commits.length, 'commit totali = commit in data.json (' + st.total + ')');
ok(st.activeRepos === data.repos.length, 'repo attive = repo con commit (' + st.activeRepos + ')');
ok(st.topRepo && st.topRepoCount > 0 && st.perRepo[st.topRepo] === st.topRepoCount, 'repo più attiva: ' + st.topRepo + ' (' + st.topRepoCount + ')');
ok(st.currentStreak >= 0 && st.longestStreak >= st.currentStreak, 'streak coerente (attuale ' + st.currentStreak + ', record ' + st.longestStreak + ')');
ok(st.activeDays > 0 && st.firstDay <= st.lastDay, 'giorni attivi: ' + st.activeDays + ' dal ' + st.firstDay + ' al ' + st.lastDay);
const realLayout = Core.computeLayout(Core.aggregate(data.commits));
ok(realLayout.blocks.length === st.activeDays, 'palazzi/giorni nella città = giorni attivi');

// Colori stabili e distinti per le repo.
const repoList = [...new Set(data.commits.map((c) => c.repo))].sort();
const colorSet = new Set(repoList.map((r) => Core.colorFor(r, repoList)));
ok(colorSet.size === Math.min(repoList.length, Core.PALETTE.length), 'ogni repo ha un colore distinto');
ok(Core.colorFor('ai', repoList) === Core.colorFor('ai', repoList), 'il colore di una repo non cambia');

/* ---------------- 3. File della pagina ---------------- */
section('File statici e riferimenti');
const html = await readFile(path.join(ROOT, 'index.html'), 'utf8');
const appJs = await readFile(path.join(ROOT, 'js', 'app.js'), 'utf8');
const viewJs = await readFile(path.join(ROOT, 'js', 'city-view.js'), 'utf8');
const controlsJs = await readFile(path.join(ROOT, 'js', 'city-controls.js'), 'utf8');
const filterJs = await readFile(path.join(ROOT, 'js', 'repo-filter.js'), 'utf8');
const settingsJs = await readFile(path.join(ROOT, 'js', 'settings.js'), 'utf8');
const coreJs = await readFile(path.join(ROOT, 'js', 'city-core.js'), 'utf8');
const buildJs = await readFile(path.join(ROOT, 'scripts', 'build-data.mjs'), 'utf8');
const css = await readFile(path.join(ROOT, 'css', 'style.css'), 'utf8');
for (const f of ['index.html', 'css/style.css', 'js/city-core.js', 'js/app.js', 'js/city-view.js', 'js/city-controls.js', 'js/repo-filter.js', 'js/settings.js', 'data.json', 'favicon.svg', 'README.md']) {
  ok(await exists(f), 'file presente: ' + f);
}
ok(/<html lang="it">/.test(html), 'pagina in italiano');
ok(/<meta name="viewport"/.test(html), 'meta viewport per cellulare');
ok(html.includes('href="css/style.css"'), 'index.html carica css/style.css');
ok(html.includes('src="js/city-core.js"') && html.includes('src="js/app.js"') && html.includes('src="js/city-view.js"') && html.includes('src="js/city-controls.js"') && html.includes('src="js/repo-filter.js"') && html.includes('src="js/settings.js"'), 'index.html carica i sei script');
ok(html.includes('id="btn-settings"') && html.includes('id="settings-panel"') && html.includes('role="dialog"'), 'pulsante in alto e pannello Impostazioni presenti');
ok(html.includes('id="set-growth"') && html.includes('id="set-growth-num"') && html.includes('min="0.25"') && html.includes('max="5"'), 'controlli del fattore di crescita (0.25–5) presenti');
ok(html.includes('id="set-size"') && html.includes('id="set-size-num"') && html.includes('id="set-size" min="0.6" max="1.5"'), 'controllo della dimensione dei palazzi presente');
ok(html.includes('id="theme-auto"') && html.includes('id="theme-day"') && html.includes('id="theme-night"'), 'scelta del tema automatico/giorno/notte presente');
ok(html.includes('id="set-density"') && html.includes('id="set-density-num"') && html.includes('id="set-density" min="0.5" max="2"'), 'controllo della densità dei palazzi presente');
ok(html.includes('id="ui-dark"') && html.includes('id="ui-light"'), 'scelta del tema chiaro/scuro dell\'interfaccia presente');
ok(html.includes('id="q-low"') && html.includes('id="q-medium"') && html.includes('id="q-high"'), 'scelta della qualità del 3D presente');
ok(html.includes('id="settings-reset"') && /id="settings-reset"[^>]*>Valori normali</.test(html), 'pulsante Valori normali presente');
ok(appJs.includes("'gitcity:v1:settings'") && appJs.includes('applySettings') && appJs.includes('normalizeSettings'), 'app.js salva e valida le impostazioni in localStorage');
ok(settingsJs.includes('set-growth') && settingsJs.includes('set-size') && settingsJs.includes('set-density') && settingsJs.includes('applySettings') && settingsJs.includes("'night'") && settingsJs.includes("'light'") && settingsJs.includes("'high'"), 'settings.js collega i controlli alle impostazioni (crescita, dimensione, densità, tema, qualità)');
ok(viewJs.includes("'day'") && viewJs.includes("'night'") && viewJs.includes('settings.theme'), 'city-view.js applica il tema giorno/notte fisso');
ok(css.includes('.settings-backdrop') && css.includes('.settings-panel') && css.includes('.setting-row'), 'stili del pannello Impostazioni presenti');
ok(html.includes('id="city-range"') && html.includes('id="btn-rotate"') && !html.includes('id="legend"'), 'controlli 3D presenti e vecchia legenda rimossa');
ok(html.includes('id="repo-picker"') && html.includes('id="repos-all"') && html.includes('id="repos-none"'), 'pannello scelta repo presente');
ok(!/https?:\/\/(cdn|unpkg|cdnjs|fonts\.googleapis)/i.test(html + css + appJs), 'nessuna libreria o font esterno pesante');
ok(appJs.includes("fetch('data.json'"), 'app.js legge data.json');
ok(appJs.includes('events/public'), 'app.js interroga gli eventi pubblici di GitHub');
ok(appJs.includes('localStorage'), 'app.js usa localStorage come cache');
ok(appJs.includes("'gitcity:v1:base'") && appJs.includes("'gitcity:v1:live'"), 'chiavi cache presenti');
ok(css.includes('@media (max-width: 980px)') && css.includes('@media (max-width: 480px)'), 'stili responsive per cellulare');
ok(html.includes('id="stat-commits"') && html.includes('id="stat-repos"') && html.includes('id="stat-streak"') && html.includes('id="stat-top"'), 'statistiche richieste presenti');
ok(html.includes('id="details"') && html.includes('id="latest-list"'), 'pannello dettagli e ultimi commit presenti');
ok(viewJs.includes('skyAt') && viewJs.includes('SKY_KEYS') && viewJs.includes('localStorage') === false, 'city-view.js disegna il cielo giorno/notte');
ok(viewJs.includes('makeCamera') && viewJs.includes('toCam') && viewJs.includes('drawBox') && viewJs.includes('getContext'), 'city-view.js disegna la città in 3D (camera, proiezione, palazzi estrusi)');
ok(controlsJs.includes('pointerdown') && controlsJs.includes('wheel') && controlsJs.includes('pointerup') && controlsJs.includes('localStorage') === false, 'city-controls.js: trascina, zoom e clic senza librerie');
ok(filterJs.includes('hiddenRepos') && filterJs.includes('saveHidden') && filterJs.includes('repo-picker'), 'repo-filter.js gestisce la scelta delle repo');
ok(!/\bdata:\s*\[\s*\{[^\]]*"sha"/.test(appJs), 'nessun dato finto incorporato in app.js');
// Tutti gli autori contano: nessun filtro per autore nei dati e nella logica.
const buildCode = buildJs.replace(/^\s*\/\/.*$/gm, '');
ok(!/author\s*[=:]/.test(buildCode) && buildJs.includes('/commits?per_page=100'), 'build-data.mjs non filtra per autore (conta anche agenti e collaboratori)');
ok(buildJs.includes('ogni commit a una mia repo'), 'build-data.mjs dichiara la regola: ogni commit a una mia repo');
ok(!/\bauthor\b\s*[!=]==?/.test(appJs + coreJs), 'app.js e city-core.js non filtrano i commit per autore');

// Sintassi JavaScript.
for (const f of ['js/city-core.js', 'js/app.js', 'js/city-view.js', 'js/city-controls.js', 'js/repo-filter.js', 'js/settings.js', 'scripts/build-data.mjs', 'scripts/check.mjs']) {
  let syntaxOk = true;
  try { execFileSync(process.execPath, ['--check', path.join(ROOT, f)], { stdio: 'pipe' }); } catch { syntaxOk = false; }
  ok(syntaxOk, 'sintassi JS valida: ' + f);
}

/* ---------------- 4. Workflow GitHub ---------------- */
section('Workflow GitHub (.github/workflows)');
const updateYml = await readFile(path.join(ROOT, '.github/workflows/update-data.yml'), 'utf8');
const readme = await readFile(path.join(ROOT, 'README.md'), 'utf8');
ok(/schedule:/.test(updateYml) && /cron:\s*['"]\d+ \* \* \* \*['"]/.test(updateYml), 'update-data.yml gira ogni ora (cron)');
ok(updateYml.includes('scripts/build-data.mjs') && updateYml.includes('GITHUB_TOKEN'), 'update-data.yml rigenera data.json con token');
ok(/contents:\s*write/.test(updateYml), 'update-data.yml può fare commit di data.json');
ok(updateYml.includes('git add -A -- data.json') && updateYml.includes('git push'), 'update-data.yml salva e pubblica data.json anche se non tracciato');
ok(/workflow_dispatch:/.test(updateYml), 'update-data.yml si può lanciare a mano');
ok(readme.includes('main') && readme.includes('/ (root)') && readme.includes('mrfranz2010.github.io/git-city/'), 'README spiega Pages su main/root e il link pubblico');
ok(readme.includes('commit privati') || readme.includes('Commit privati'), 'README parla dei commit privati e del token futuro');
ok(readme.includes('3D') && readme.includes('gitcity:v1:hidden'), 'README spiega la vista 3D e la scelta delle repo');
ok(readme.includes('Impostazioni') && readme.includes('Fattore di crescita') && readme.includes('gitcity:v1:settings') && readme.includes('Valori normali'), 'README spiega il pannello Impostazioni e il salvataggio');
ok(/tutti gli autori/i.test(readme), 'README conferma che contano i commit di tutti gli autori (agenti compresi)');

/* ---------------- 5. Pagina servita via HTTP ---------------- */
section('Pagina servita in locale (HTTP)');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.md': 'text/markdown; charset=utf-8' };
const server = http.createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
    const file = path.resolve(ROOT, rel);
    if (!file.startsWith(ROOT + path.sep) && file !== ROOT) { res.writeHead(403); res.end('no'); return; }
    const info = await stat(file).catch(() => null);
    if (!info || !info.isFile()) { res.writeHead(404); res.end('not found'); return; }
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(500); res.end('error');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const baseUrl = 'http://127.0.0.1:' + port;
try {
  const checks = [
    ['/', 'text/html', '<canvas id="city"'],
    ['/css/style.css', 'text/css', '.city-viewport'],
    ['/js/city-core.js', 'text/javascript', 'GitCityCore'],
    ['/js/app.js', 'text/javascript', "events/public"],
    ['/js/city-view.js', 'text/javascript', 'drawBox'],
    ['/js/city-controls.js', 'text/javascript', 'pointerdown'],
    ['/js/repo-filter.js', 'text/javascript', 'hiddenRepos'],
    ['/js/settings.js', 'text/javascript', 'set-growth'],
    ['/data.json', 'application/json', '"commits"'],
    ['/favicon.svg', 'image/svg', '<svg'],
  ];
  for (const [p, mime, marker] of checks) {
    const res = await fetch(baseUrl + p);
    const text = await res.text();
    ok(res.status === 200, 'GET ' + p + ' risponde 200');
    ok((res.headers.get('content-type') || '').includes(mime), 'GET ' + p + ' ha tipo ' + mime);
    ok(text.includes(marker), 'GET ' + p + ' contiene ' + JSON.stringify(marker));
  }
  const missing = await fetch(baseUrl + '/non-esiste.html');
  ok(missing.status === 404, 'una pagina inesistente risponde 404');
} finally {
  server.close();
}

/* ---------------- Risultato ---------------- */
console.log('\n' + passed + ' controlli superati, ' + failed + ' falliti.');
if (failed > 0) { console.error('CONTROLLO FALLITO'); process.exit(1); }
console.log('Tutti i controlli superati.');
