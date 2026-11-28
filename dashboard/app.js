// Token Launch Radar — the dashboard page. Reads window.RADAR (written beside dashboard/ by
// main.ts from the same board board.json carries) and renders three views: the ranked radar
// board with search, category filter and sortable columns; a detail view per protocol with the
// model's own factor breakdown and the protocol's farm plan; the already-trading set the model
// used as its pricing anchor; and a model page stating the multiples it derived. No network:
// every byte it shows is in data.js.
(function () {
  'use strict';
  var D = window.RADAR;
  if (!D) return;
  var view = document.getElementById('view');
  var state = { tab: 'board', q: '', cat: 'all', watch: false, early: false, sort: 'rank', dir: 1, slug: null };

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + n;
  }
  function fmtPct(n) {
    if (n === null || n === undefined) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtX(n) { return 'x' + Number(n).toFixed(3); }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  document.getElementById('meta').textContent =
    'Snapshot as of ' + D.as_of + ' · ' + D.source + ' · watchlist floor ' + fmtUsd(D.floor_usd) +
    ' · model ' + D.model_version + ' · ' + D.board_size + ' pre-token protocols ranked, ' + D.watchlist_size + ' of them on the watchlist';

  var catSel = document.getElementById('cat');
  var cats = [];
  D.rows.forEach(function (r) { if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category); });
  cats.sort();
  cats.forEach(function (c) {
    var o = document.createElement('option');
    o.value = c; o.textContent = c; catSel.appendChild(o);
  });

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return D.rows.filter(function (r) {
      if (state.cat !== 'all' && r.category !== state.cat) return false;
      if (state.watch && !r.on_watchlist) return false;
      if (state.early && r.on_watchlist) return false;
      if (!q) return true;
      return r.name.toLowerCase().indexOf(q) >= 0 || r.slug.indexOf(q) >= 0 ||
        r.chains.join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }

  function sorted(rows) {
    var k = state.sort, dir = state.dir;
    var val = function (r) {
      if (k === 'tvl') return r.tvl_usd;
      if (k === 'implied') return r.implied_value_usd;
      if (k === 'change') return r.change_7d === null ? -1e18 : r.change_7d;
      if (k === 'age') return r.age_days === null ? -1 : r.age_days;
      return r.rank;
    };
    return rows.slice().sort(function (a, b) {
      var d = (val(a) - val(b)) * dir;
      return d !== 0 ? d : a.rank - b.rank;
    });
  }

  function pills(r) {
    var out = '';
    if (r.on_watchlist) out += ' <span class="pill watch">watchlist</span>';
    else out += ' <span class="pill early">early</span>';
    if (r.model.structural) out += ' <span class="pill struct">wrapped/staked</span>';
    return out;
  }

  function renderBoard() {
    var rows = sorted(filtered());
    document.getElementById('count').textContent = rows.length + ' of ' + D.board_size + ' protocols';
    var h = '<table><thead><tr>' +
      '<th data-k="rank">Rank</th><th>Protocol</th><th class="hideS">Category</th>' +
      '<th data-k="tvl" class="num">TVL</th><th data-k="change" class="num">7d</th>' +
      '<th data-k="age" class="num hideS">Age, no token</th><th data-k="implied" class="num">Implied value</th>' +
      '</tr></thead><tbody>';
    rows.forEach(function (r) {
      h += '<tr data-slug="' + esc(r.slug) + '"><td class="num">' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' + pills(r) + '<br><span class="slug">' + esc(r.slug) + ' · ' + esc(r.chains.join(', ')) + '</span></td>' +
        '<td class="hideS">' + esc(r.category || '—') + '</td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg') + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num hideS">' + fmtAge(r.age_days) + '</td>' +
        '<td class="num"><strong>' + fmtUsd(r.implied_value_usd) + '</strong></td></tr>';
    });
    h += '</tbody></table>';
    view.innerHTML = h;
    view.querySelectorAll('th[data-k]').forEach(function (th) {
      th.addEventListener('click', function () {
        var k = th.getAttribute('data-k');
        if (state.sort === k) state.dir = -state.dir; else { state.sort = k; state.dir = k === 'rank' ? 1 : -1; }
        render();
      });
    });
    view.querySelectorAll('tr[data-slug]').forEach(function (tr) {
      tr.addEventListener('click', function () { state.slug = tr.getAttribute('data-slug'); state.tab = 'detail'; syncTabs(); render(); });
    });
  }

  function renderDetail() {
    var r = null;
    D.rows.forEach(function (x) { if (x.slug === state.slug) r = x; });
    if (!r) { state.tab = 'board'; render(); return; }
    var m = r.model;
    var f = function (k, v, note) {
      return '<div class="factor"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="slug">' + note + '</div></div>';
    };
    var h = '<div class="detail"><button class="back" id="back">← Back to the board</button>' +
      '<h2>' + esc(r.name) + pills(r) + '</h2>' +
      '<p class="sub">' + esc(r.slug) + ' · ' + esc(r.category || 'no category recorded') + ' · ' + esc(r.chains.join(', ') || 'no chain recorded') +
      ' · first tracked ' + (r.listed_at || 'unknown') + ' · records no token</p>' +
      '<div class="factors">' +
      f('Implied value', fmtUsd(r.implied_value_usd), 'rank #' + r.rank + ' of ' + D.board_size) +
      f('TVL', fmtUsd(r.tvl_usd), 'the base the multiple prices') +
      f('Category multiple', fmtX(m.multiple), 'median mcap/TVL of its kind') +
      f('Growth', fmtX(m.growth), r.change_7d === null ? '7d change unreported: neutral' : 'from ' + fmtPct(r.change_7d) + ' in 7d') +
      f('Maturity', fmtX(m.maturity), fmtAge(r.age_days) + ' with no token') +
      f('Breadth x structure', fmtX(m.breadth * m.structure), r.chains.length + ' chain(s)' + (m.structural ? ' · wrapped/staked product: 0.55' : '')) +
      '</div><h3>How to farm it</h3><ol class="steps">';
    r.farm_steps.forEach(function (s) { h += '<li>' + esc(s) + '</li>'; });
    h += '</ol></div>';
    view.innerHTML = h;
    document.getElementById('back').addEventListener('click', function () { state.tab = 'board'; syncTabs(); render(); });
  }

  function renderLive() {
    document.getElementById('count').textContent = D.live.length + ' already trading';
    var h = '<div class="modelbox"><h2>Already trading — the anchor set</h2>' +
      '<p>These protocols\' tokens already trade, so the board never ranks them: it shows the market\'s own market cap, and their mcap/TVL ratios are the multiples the model prices the pre-token board with.</p>' +
      '<table><thead><tr><th>Protocol</th><th class="hideS">Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">mcap / TVL</th><th class="num hideS">7d</th></tr></thead><tbody>';
    D.live.forEach(function (r) {
      h += '<tr><td><span class="name">' + esc(r.name) + '</span><br><span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td class="hideS">' + esc(r.category || '—') + '</td><td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num">' + fmtUsd(r.mcap_usd) + '</td><td class="num">' + (r.multiple === null ? 'n/a' : fmtX(r.multiple)) + '</td>' +
        '<td class="num hideS">' + fmtPct(r.change_7d) + '</td></tr>';
    });
    h += '</tbody></table></div>';
    view.innerHTML = h;
  }

  function renderModel() {
    document.getElementById('count').textContent = '';
    var h = '<div class="modelbox"><h2>The model (' + esc(D.model_version) + ')</h2>' +
      '<p><strong>Implied value</strong> = ' + esc(D.model_summary) + '.</p>' +
      '<p>Every multiple below was computed from this snapshot\'s own tokenised protocols at run time — change the snapshot and the board reprices itself. Small categories are shrunk toward the global median so three protocols cannot set a price, and every multiple is clamped to [x0.020, x3.000]. Growth saturates: a +150% week lifts value by about a third, not threefold. Wrapped, staked and bridged products of a token that already trades are discounted to 0.55 rather than dropped, and flagged on the board.</p>' +
      '<table><thead><tr><th>Category</th><th class="num">Comparables</th><th class="num">Median mcap/TVL</th><th class="num">Multiple used</th></tr></thead><tbody>';
    D.multiples.forEach(function (m) {
      h += '<tr><td>' + esc(m.category) + '</td><td class="num">' + m.comparables + '</td><td class="num">' + fmtX(m.median) + '</td><td class="num"><strong>' + fmtX(m.used) + '</strong></td></tr>';
    });
    h += '</tbody></table></div>';
    view.innerHTML = h;
  }

  function syncTabs() {
    document.querySelectorAll('#tabs button').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-tab') === state.tab || (state.tab === 'detail' && b.getAttribute('data-tab') === 'board'));
    });
    document.getElementById('controls').style.display = state.tab === 'board' || state.tab === 'detail' ? '' : 'none';
  }

  function render() {
    if (state.tab === 'live') renderLive();
    else if (state.tab === 'model') renderModel();
    else if (state.tab === 'detail') renderDetail();
    else renderBoard();
  }

  document.querySelectorAll('#tabs button').forEach(function (b) {
    b.addEventListener('click', function () { state.tab = b.getAttribute('data-tab'); syncTabs(); render(); });
  });
  document.getElementById('q').addEventListener('input', function (e) { state.q = e.target.value; if (state.tab !== 'board') { state.tab = 'board'; syncTabs(); } render(); });
  catSel.addEventListener('change', function (e) { state.cat = e.target.value; render(); });
  document.getElementById('watch').addEventListener('change', function (e) { state.watch = e.target.checked; render(); });
  document.getElementById('early').addEventListener('change', function (e) { state.early = e.target.checked; render(); });

  syncTabs();
  render();
})();
