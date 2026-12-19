# Git City

**Ogni commit pubblico di [MrFranz2010](https://github.com/MrFranz2010) fa crescere una città pixel art in 3D.**

Git City è un sito statico (solo HTML, CSS e JavaScript, senza build e senza librerie esterne) pronto per GitHub Pages.
Trasforma l'attività GitHub di Franz in una città che cresce nel tempo: ogni giorno con almeno un commit aggiunge un palazzo, e più commit in quel giorno = palazzo più alto.

![Git City](favicon.svg)

## Cosa c'è nel sito

- **Città 3D pixel art** disegnata su `<canvas>` con i dati veri di GitHub: un blocco per ogni giorno con commit, un palazzo per ogni repo attiva in quel giorno, colori diversi per repo (i quartieri). Prospettiva, facce, finestre e skyline lontano sono calcolati a mano (nessuna libreria 3D), con ordinamento per profondità.
- **Camera orbitale**: trascina (o usa un dito) per ruotare, rotellina o pizzico per lo zoom. Pulsanti per tornare all'ultimo palazzo, resettare la vista e attivare la rotazione automatica. Un cursore dei giorni (`‹ ›`, slider, data) porta la camera su un giorno preciso; in basso ci sono le etichette dei mesi.
- **Scelta delle repo**: il pannello **Repo nella città** elenca tutte le repo con il loro colore e il numero di commit; toccandole si mostrano o si nascondono dalla città. Pulsanti **Tutte** / **Nessuna**. La scelta è salvata in `localStorage` (`gitcity:v1:hidden`) e resta su questo dispositivo; statistiche, dettagli e ultimi commit si ricalcolano solo sulle repo visibili.
- **Cielo giorno/notte** in base all'ora locale del visitatore (alba, giorno, tramonto, notte), con sole, luna, stelle, nuvole e finestre che si accendono. Animazione leggera e rispetto per `prefers-reduced-motion`.
- **Pannello dettagli**: toccando (o cliccando) un palazzo si vedono repo, data, numero di commit, piani e l'elenco dei commit con link a GitHub; la camera si sposta sul palazzo e lo evidenzia in oro.
- **Ultimi commit**: elenco dei commit più recenti (messaggio, repo, data). Cliccando una voce si apre il palazzo corrispondente.
- **Statistiche**: commit totali, repo attive, streak attuale (giorni consecutivi con almeno un commit, con record) e repo più attiva.
- **Responsive**: una colonna su cellulare, due colonne su desktop.
- **Aggiornamento automatico** senza pubblicare a mano il sito (vedi sotto).

## Come funziona

### Regole della città

1. Ogni giorno con almeno un commit aggiunge un palazzo (o più palazzi, uno per repo attiva quel giorno).
2. I commit della repo in quel giorno decidono l'altezza: `piani = 1 + ceil(log2(commit + 1))`, da 2 piani per 1 commit fino a un massimo di 12 piani. Più commit = più alto. In 3D i palazzi si estendono in profondità (corsie da 34 unità) e ricevono extra sul tetto in base ai piani (terrazza da 3 piani, antenna da 6, serbatoio da 9).
3. Le repo sono i quartieri: ogni repo ha un colore fisso, assegnato in ordine alfabetico di nome. Nascondendo una repo, i suoi palazzi spariscono e la città si ricompatta.
4. La repo del sito (`git-city`) è esclusa: i commit del sito non fanno crescere la città.
5. Il giorno è quello locale del browser del visitatore.
6. Contano tutti i commit pubblici sul branch predefinito delle repo pubbliche di Franz, anche quelli scritti insieme a un assistente (es. Codebuff) o da un collaboratore: la regola di Franz è "ogni commit a una mia repo".

### Dati veri dall'API pubblica di GitHub

Ci sono due sorgenti, entrambe pubbliche e senza chiavi:

- **`data.json`** — generato da `scripts/build-data.mjs` con l'API REST pubblica (`/users/MrFranz2010/repos` e `/repos/MrFranz2010/{repo}/commits`). Contiene repo pubbliche e commit pubblici sul branch predefinito.
- **Eventi pubblici** — la pagina interroga `https://api.github.com/users/MrFranz2010/events/public` **ogni minuto circa** (70 secondi) e unisce i nuovi commit `PushEvent` alle repo di Franz, togliendo i doppioni per `sha`.

Aggiornamento automatico:

1. Il workflow **`.github/workflows/update-data.yml`** gira **ogni ora** (cron `17 * * * *`), rigenera `data.json`, esegue i controlli e fa commit di `data.json` se ci sono novità.
2. La pagina legge `data.json` a ogni apertura (e lo rilegge ogni 5 minuti) e in più ascolta gli eventi pubblici ogni ~70 secondi: un commit nuovo compare poco dopo, senza pubblicare il sito a mano.
3. Quando arriva un commit nuovo, il palazzo "scintilla" con un `+N`, appare un avviso e la camera segue l'ultimo palazzo se stavi guardando i più recenti.

### Cache e fallback

- I dati di `data.json` e gli eventi sono salvati in `localStorage` (`gitcity:v1:base`, `gitcity:v1:live`), così la città si vede subito e anche senza rete.
- La scelta delle repo è salvata in `localStorage` (`gitcity:v1:hidden`): un elenco di nomi di repo nascoste.
- Se `data.json` non risponde, la pagina usa la cache locale (lo indica il badge di stato).
- Se gli eventi pubblici non rispondono o il limite API è raggiunto (60 richieste/ora per IP non autenticato), la pagina continua con i dati salvati e riprova da sola; il badge mostra lo stato.
- Se non c'è proprio nessun dato, compare un messaggio con il pulsante **Riprova**. Non ci sono dati finti.

### Commit privati

L'API pubblica di GitHub **non mostra i commit delle repo private** (e nemmeno i commit privati di repo pubbliche o quelli fuori dal branch predefinito). Git City quindi mostra solo i commit pubblici.
In futuro si può aggiungere un token GitHub (per esempio tramite i Secret di GitHub Actions) per usare endpoint autenticati o la ricerca dei commit e includere anche l'attività privata di Franz, senza mai esporre il token nel browser.

## Struttura dei file

```
index.html                  pagina (struttura, pannelli, testi)
css/style.css               stile e layout responsive
js/city-core.js             logica pura condivisa: regole, altezze, layout (con corsie z), streak, colori
js/app.js                   caricamento dati, polling eventi, cache, pannelli, filtro repo (stato)
js/city-view.js             disegno 3D: camera, proiezione, palazzi estrusi, finestre, cielo giorno/notte
js/city-controls.js         controlli: trascina/ruota, zoom, clic sui palazzi, timeline dei giorni
js/repo-filter.js           pannello "Repo nella città" e salvataggio della scelta in localStorage
data.json                   dati generati: repo e commit pubblici
favicon.svg                 icona
scripts/build-data.mjs      rigenera data.json dall'API pubblica di GitHub
scripts/check.mjs           controllo automatico (dati, logica, pagina, workflow)
.github/workflows/update-data.yml   aggiorna data.json ogni ora
```

## Avvio in locale

Serve solo Node 18 o più recente (per lo script dei dati e i controlli) e un server statico qualsiasi.

```bash
# 1. (facoltativo) rigenera data.json con i dati più recenti
node scripts/build-data.mjs

# 2. avvia un server statico nella cartella del progetto
python3 -m http.server 8080
# oppure: npx serve .

# 3. apri il browser
# http://localhost:8080
```

Nota: aprire `index.html` con doppio clic (`file://`) non funziona bene, perché il browser blocca `fetch('data.json')`. Usa un server locale.
Nella cartella c'è già un `data.json` aggiornato, quindi il sito parte subito.

Variabili opzionali per `scripts/build-data.mjs`:

- `GITHUB_TOKEN` — alza il limite dell'API (in Actions è `secrets.GITHUB_TOKEN`).
- `GIT_CITY_USER` — per usare un altro utente (default `MrFranz2010`).

## Pubblicazione su GitHub Pages

1. La repo pubblica è `MrFranz2010/git-city`, branch `main`, con il sito nella cartella root (nessuna build).
2. GitHub Pages è attivo con **Settings → Pages → Source: Deploy from a branch → `main` / `/ (root)`**. Così ogni push su `main` fa ripartire la pubblicazione del sito.
3. L'indirizzo pubblico è `https://mrfranz2010.github.io/git-city/`.
4. Per i nuovi commit non serve pubblicare a mano: la pagina legge `data.json` a ogni apertura (e lo rilegge ogni 5 minuti) e ascolta gli eventi pubblici ogni ~70 secondi. Gli aggiornamenti orari di `data.json` fatti dal bot non richiedono una nuova pubblicazione, perché la pagina legge il file aggiornato.
5. Se in futuro si vuole pubblicare con GitHub Actions invece che dal branch, si può aggiungere un workflow con `actions/configure-pages` + `actions/upload-pages-artifact` + `actions/deploy-pages` e impostare Source = GitHub Actions.

## Controllo automatico

```bash
node scripts/check.mjs
```

Verifica, senza dipendenze esterne:

- **Dati** (`data.json`): utente, repo e commit presenti; ogni commit ha sha, repo nota, messaggio e data validi; nessun doppione; repo del sito esclusa; url coerenti.
- **Logica** (`js/city-core.js`): più commit = palazzo più alto; unione e doppioni; eventi pubblici → commit; raggruppamento per giorno e repo; layout dei palazzi (con posizione z sulle corsie); streak (anche con oggi senza commit, buchi e record); statistiche sui dati veri; colori stabili per repo.
- **Città 3D e filtro repo**: corsie in profondità (z), file 3D presente con camera e proiezione, controlli puntatore/zoom, pannello repo con salvataggio `gitcity:v1:hidden`.
- **Pagina**: file presenti, riferimenti CSS/JS, nessuna libreria esterna, lettura di `data.json`, polling degli eventi, cache `localStorage`, statistiche e pannelli, sintassi JavaScript valida.
- **Workflow**: cron ogni ora, rigenerazione di `data.json` con token, commit e push dei dati.
- **HTTP**: avvia un piccolo server locale e controlla che `/`, CSS, JS, `data.json` e favicon rispondano 200 con il contenuto giusto (e 404 per pagine inesistenti).

Lo stesso controllo gira in GitHub Actions prima di ogni aggiornamento orario di `data.json`.

## Limiti noti

- Solo commit pubblici (vedi sopra).
- Il cron di GitHub Actions può partire con qualche minuto di ritardo; gli eventi pubblici coprono solo gli ultimi 90 giorni circa e al massimo 300 eventi, ma `data.json` contiene lo storico completo sul branch predefinito.
- Il limite dell'API pubblica non autenticata è 60 richieste/ora per IP: con un polling ogni ~70 secondi si resta sotto; in caso di limite la pagina aspetta e riprova.
- L'elenco commit per repo arriva al massimo a 1000 commit per repo (10 pagine da 100).
