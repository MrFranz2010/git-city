/*
 * Git City — scelta delle repo da mostrare in città.
 * Le repo nascoste sono salvate in localStorage (gitcity:v1:hidden).
 */
(function () {
  'use strict';

  var G = window.GitCity;
  if (!G) return;
  var state = G.state;
  var fmt = new Intl.NumberFormat('it-IT');

  function repoDescription(repo) {
    if (!state.base || !Array.isArray(state.base.repos)) return '';
    for (var i = 0; i < state.base.repos.length; i++) {
      if (state.base.repos[i] && state.base.repos[i].name === repo) return state.base.repos[i].description || '';
    }
    return '';
  }

  function render() {
    var box = document.getElementById('repo-picker');
    if (!box) return;
    box.textContent = '';
    var counts = state.allCounts || {};
    var repos = Object.keys(counts).sort(function (a, b) {
      var d = counts[b] - counts[a];
      return d !== 0 ? d : a.localeCompare(b);
    });
    repos.forEach(function (repo) {
      var on = !state.hiddenRepos[repo];
      var li = document.createElement('li');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'repo-toggle' + (on ? ' on' : '');
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.title = (on ? 'Nascondi ' : 'Mostra ') + repo + (repoDescription(repo) ? ' — ' + repoDescription(repo) : '');

      var check = document.createElement('span');
      check.className = 'repo-check';
      check.setAttribute('aria-hidden', 'true');
      check.textContent = on ? '✓' : '';
      var chip = document.createElement('span');
      chip.className = 'chip';
      chip.style.background = state.colors[repo] || '#888';
      var name = document.createElement('span');
      name.className = 'repo-name';
      name.textContent = repo;
      var count = document.createElement('span');
      count.className = 'count';
      count.textContent = fmt.format(counts[repo]);

      btn.appendChild(check);
      btn.appendChild(chip);
      btn.appendChild(name);
      btn.appendChild(count);
      btn.addEventListener('click', function () { setRepo(repo, !on); });
      li.appendChild(btn);
      box.appendChild(li);
    });
  }

  function setRepo(repo, on) {
    if (on) delete state.hiddenRepos[repo];
    else state.hiddenRepos[repo] = true;
    G.saveHidden();
    G.rebuild({});
    if (on) G.showToast('Repo ' + repo + ' di nuovo nella città.');
  }

  function bind() {
    var all = document.getElementById('repos-all');
    var none = document.getElementById('repos-none');
    if (all) {
      all.addEventListener('click', function () {
        state.hiddenRepos = {};
        G.saveHidden();
        G.rebuild({});
        G.showToast('Tutte le repo sono nella città.');
      });
    }
    if (none) {
      none.addEventListener('click', function () {
        Object.keys(state.allCounts || {}).forEach(function (r) { state.hiddenRepos[r] = true; });
        G.saveHidden();
        G.rebuild({});
        G.showToast('Nessuna repo selezionata: scegline almeno una.');
      });
    }
  }

  G.renderRepoPicker = render;
  G.initRepoFilter = bind;
})();
