#!/usr/bin/env node
// Rigenera data.json con i repo pubblici e i commit pubblici di MrFranz2010.
// Uso: node scripts/build-data.mjs
// Variabili opzionali: GITHUB_TOKEN (per il limite API), GIT_CITY_USER (utente).
// Nessuna dipendenza esterna: usa fetch di Node 18+.

import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const USER = process.env.GIT_CITY_USER || 'MrFranz2010';
// La repo del sito stesso non e' un progetto di Franz: non deve far crescere la citta'.
const EXCLUDED = new Set(['git-city']);
const TOKEN = process.env.GITHUB_TOKEN || '';
const API = 'https://api.github.com';
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data.json');
const MAX_PAGES = 10; // al massimo 1000 commit per repo
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'git-city-data-builder',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;

    let res;
    try {
      res = await fetch(url, { headers });
    } catch (err) {
      if (attempt < 2) { await sleep(1500 * (attempt + 1)); continue; }
      throw new Error(`Errore di rete su ${url}: ${err.message}`);
    }

    if (res.ok) return await res.json();
    if (res.status === 404 || res.status === 409) return null; // repo vuoto o non accessibile

    if ((res.status === 403 || res.status === 429) && attempt < 2) {
      const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
      const wait = reset > Date.now() ? reset - Date.now() + 1000 : 10000;
      console.error(`Limite API raggiunto (${res.status}), attendo ${Math.round(wait / 1000)}s...`);
      await sleep(Math.min(wait, 65000));
      continue;
    }
    throw new Error(`GitHub API ${res.status} su ${url}`);
  }
  return null;
}

async function listRepos() {
  const all = [];
  for (let page = 1; page <= 5; page++) {
    const batch = await api(`${API}/users/${USER}/repos?type=owner&per_page=100&page=${page}`);
    if (!Array.isArray(batch) || batch.length === 0) break;
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all.filter(
    (r) => r.owner && r.owner.login.toLowerCase() === USER.toLowerCase() && !EXCLUDED.has(r.name.toLowerCase())
  );
}

// Regola di Franz: "ogni commit a una mia repo fa crescere la citta".
// Quindi contano tutti i commit pubblici sul branch predefinito delle repo di Franz,
// anche quelli scritti con un assistente (es. Codebuff) o da un collaboratore.
// Il filtro author= dell'API viene evitato: perde alcuni commit di Franz.
async function listCommits(repo) {
  const commits = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `${API}/repos/${USER}/${repo}/commits?per_page=100&page=${page}`;
    const batch = await api(url);
    if (!Array.isArray(batch) || batch.length === 0) break;
    for (const c of batch) {
      const raw = c.commit || {};
      const date = raw.author?.date || raw.committer?.date;
      if (!c.sha || !date) continue;
      const message = String(raw.message || '').split('\n')[0].trim() || '(senza messaggio)';
      // L'url del commit viene ricostruito dal sito: qui teniamo il file piccolo.
      commits.push({
        sha: c.sha,
        repo,
        message: message.slice(0, 160),
        date: new Date(date).toISOString().replace(/\.\d{3}Z$/, 'Z'),
      });
    }
    if (batch.length < 100) break;
  }
  return commits;
}

async function main() {
  console.error(`Lettura repo pubbliche di ${USER}...`);
  const rawRepos = await listRepos();
  const repos = [];
  const commits = [];
  const seen = new Set();

  for (const r of rawRepos.sort((a, b) => a.name.localeCompare(b.name))) {
    const list = await listCommits(r.name);
    if (list.length === 0) continue; // repo vuota (nessun commit sul branch predefinito)
    for (const c of list) {
      if (seen.has(c.sha)) continue;
      seen.add(c.sha);
      commits.push(c);
    }
    repos.push({
      name: r.name,
      url: r.html_url || `https://github.com/${USER}/${r.name}`,
      description: r.description || '',
      language: r.language || '',
      fork: Boolean(r.fork),
      archived: Boolean(r.archived),
      pushed_at: r.pushed_at || null,
    });
    console.error(`  ${r.name}: ${list.length} commit`);
  }

  commits.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const data = {
    generated_at: new Date().toISOString(),
    user: USER,
    source: 'GitHub REST API pubblica',
    note: 'Solo repo pubbliche e commit pubblici sul branch predefinito. I commit privati non compaiono.',
    repos,
    commits,
  };
  await writeFile(OUT, JSON.stringify(data) + '\n', 'utf8');
  console.error(`Scritto ${path.relative(process.cwd(), OUT)}: ${repos.length} repo, ${commits.length} commit.`);
}

main().catch((err) => {
  console.error('Errore:', err.message);
  process.exit(1);
});
