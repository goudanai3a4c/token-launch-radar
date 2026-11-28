// Token Launch Radar — the dashboard page. Reads window.RADAR (written beside dashboard/ by
// main.ts from the same board board.json carries) and renders three views: the ranked radar
// board with search, category filter and sortable columns; a detail view per protocol with the
// model's own factor breakdown, its multiplication chain and the protocol's farm plan; the
// already-trading set the model used as its pricing anchor; and a model page stating the
// multiples it derived and walking one row's price end to end. No network: every byte it
// shows is in data.js.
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
  function term(tv, tk, cls) {
    return '<div class="term' + (cls || '') + '"><div class="tv">' + tv + '</div><div class="tk">' + tk + '</div></div>';
  }
  function bar(pct) {
    var p = Math.max(0, Math.min(100, Math.round(pct * 100)));
    return '<div class="fbar"><i style="width:' + p + '%"></i></div>';
  }

  document.getElementById('modeltag').textContent = 'MODEL ' + String(D.model_version).toUpperCase();
  document.getElementById('meta').textContent =
    'Snapshot as of ' + D.as_of + ' · ' + D.source + ' · watchlist floor ' + fmtUsd(D.floor_usd) +
    ' · ' + D.board_size + ' pre-token protocols ranked, ' + D.watchlist_size + ' of them on the watchlist';

  var totalImplied = 0, comparables = 0, usedList = [];
  D.rows.forEach(function (r) { totalImplied += r.implied_value_usd; });
  D.multiples.forEach(function (m) { comparables += m.comparables; usedList.push(m.used); });
  usedList.sort(function (a, b) { return a - b; });
  var medianUsed = usedList.length ? usedList[Math.floor(usedList.length / 2)] : 0;
  function stat(k, v, s) {
    return '<div class="stat"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + s + '</div></div>';
  }
  document.getElementById('stats').innerHTML =
    stat('Protocols ranked', D.board_size, D.watchlist_size + ' on the watchlist') +
    stat('Early finds', D.early_size, 'below the ' + fmtUsd(D.floor_usd) + ' floor') +
    stat('Combined implied value', fmtUsd(totalImplied), 'across the whole board') +
    stat('Categories priced', D.multiples.length, 'median multiple ' + fmtX(medianUsed)) +
    stat('Comparables', comparables, 'tokenised, anchor the model');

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

  var maxImplied = D.rows.length ? D.rows[0].implied_value_usd : 1;

  function renderBoard() {
    var rows = sorted(filtered());
    document.getElementById('count').textContent = rows.length + ' of ' + D.board_size + ' protocols';
    function th(k, label, cls) {
      var arr = state.sort === k ? ' <span class="arr">' + (state.dir === 1 ? '▲' : '▼') + '</span>' : '';
      return '<th data-k="' + k + '"' + (cls ? ' class="' + cls + '"' : '') + '>' + label + arr + '</th>';
    }
    var h = '<table><thead><tr>' + th('rank', 'Rank') + '<th>Protocol</th><th class="hideS">Category</th>' +
      th('tvl', 'TVL', 'num') + th('change', '7d', 'num') + th('age', 'Age, no token', 'num hideS') + th('implied', 'Implied value', 'num') +
      '</tr></thead><tbody>';
    rows.forEach(function (r) {
      var w = Math.max(2, Math.round(r.implied_value_usd / maxImplied * 100));
      h += '<tr data-slug="' + esc(r.slug) + '"' + (r.rank <= 3 ? ' class="rk' + r.rank + '"' : '') + '>' +
        '<td class="num"><span class="rank">' + r.rank + '</span></td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' + pills(r) + '<br><span class="slug">' + esc(r.slug) + ' · ' + esc(r.chains.join(', ')) + '</span></td>' +
        '<td class="hideS">' + esc(r.category || '—') + '</td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg') + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num hideS">' + fmtAge(r.age_days) + '</td>' +
        '<td class="num"><span class="valwrap"><strong>' + fmtUsd(r.implied_value_usd) + '</strong><span class="valtrack"><span class="valbar" style="width:' + w + '%"></span></span></span></td></tr>';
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

  function parseStep(s) {
    var ci = s.indexOf(' Cost: ');
    if (ci < 0) return { a: s, c: null, t: null };
    var rest = s.slice(ci + 7);
    var ti = rest.indexOf('. Time: ');
    if (ti < 0) return { a: s, c: null, t: null };
    var a = s.slice(0, ci);
    if (a.charAt(a.length - 1) !== '.') a += '.';
    return { a: a, c: rest.slice(0, ti), t: rest.slice(ti + 8).replace(/\.$/, '') };
  }
  function stepHtml(s) {
    var p = parseStep(s);
    var h = '<li><p class="act">' + esc(p.a) + '</p>';
    if (p.c !== null) h += '<div class="chips"><span class="chip">Cost <b>' + esc(p.c) + '</b></span><span class="chip time">Time <b>' + esc(p.t) + '</b></span></div>';
    return h + '</li>';
  }

  function renderDetail() {
    var r = null;
    D.rows.forEach(function (x) { if (x.slug === state.slug) r = x; });
    if (!r) { state.tab = 'board'; render(); return; }
    var m = r.model;
    var comp = null;
    D.multiples.forEach(function (x) { if (x.category === r.category) comp = x; });
    var multNote = comp ? 'median of ' + comp.comparables + ' tokenised peers' : 'global median — no category peers';
    var eqn = '<div class="eqn">' +
      term(fmtUsd(r.tvl_usd), 'TVL') + '<span class="op">×</span>' +
      term(fmtX(m.multiple), 'multiple') + '<span class="op">×</span>' +
      term(fmtX(m.growth), 'growth') + '<span class="op">×</span>' +
      term(fmtX(m.maturity), 'maturity') + '<span class="op">×</span>' +
      term(fmtX(m.breadth), 'breadth') + '<span class="op">×</span>' +
      term(fmtX(m.structure), 'structure') + '<span class="op">=</span>' +
      term(fmtUsd(r.implied_value_usd), 'implied value', ' res') + '</div>';
    function f(k, v, note, pct) {
      return '<div class="factor"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="note">' + note + '</div>' + (pct === null ? '' : bar(pct)) + '</div>';
    }
    var h = '<div class="detail"><button class="back" id="back">← Back to the board</button>' +
      '<h2>' + esc(r.name) + pills(r) + '</h2>' +
      '<p class="sub">' + esc(r.slug) + ' · ' + esc(r.category || 'no category recorded') + ' · ' + esc(r.chains.join(', ') || 'no chain recorded') +
      ' · first tracked ' + (r.listed_at || 'unknown') + ' · records no token</p>' +
      eqn +
      '<div class="factors">' +
      f('Implied value', fmtUsd(r.implied_value_usd), 'rank #' + r.rank + ' of ' + D.board_size, null) +
      f('TVL', fmtUsd(r.tvl_usd), 'the base the multiple prices', null) +
      f('Category multiple', fmtX(m.multiple), multNote, (m.multiple - 0.02) / 2.98) +
      f('Growth', fmtX(m.growth), r.change_7d === null ? '7d change unreported: neutral' : 'from ' + fmtPct(r.change_7d) + ' in 7d', (m.growth - 0.55) / 0.9) +
      f('Maturity', fmtX(m.maturity), fmtAge(r.age_days) + ' with no token', (m.maturity - 0.75) / 0.35) +
      f('Breadth', fmtX(m.breadth), r.chains.length + ' chain(s)', (m.breadth - 1) / 0.2) +
      f('Structure', fmtX(m.structure), m.structural ? 'wrapped/staked product: discounted' : 'no structural discount', (m.structure - 0.5) / 0.5) +
      '</div><h3>How to farm it</h3><ol class="steps">';
    r.farm_steps.forEach(function (s) { h += stepHtml(s); });
    h += '</ol></div>';
    view.innerHTML = h;
    document.getElementById('back').addEventListener('click', function () { state.tab = 'board'; syncTabs(); render(); });
  }

  function renderLive() {
    document.getElementById('count').textContent = D.live.length + ' already trading';
    var maxMult = 0;
    D.live.forEach(function (r) { if (r.multiple !== null && r.multiple > maxMult) maxMult = r.multiple; });
    var h = '<div class="modelbox"><h2>Already trading — the anchor set</h2>' +
      '<p>These protocols\' tokens already trade, so the board never ranks them: it shows the market\'s own market cap, and their mcap/TVL ratios are the multiples the model prices the pre-token board with.</p>' +
      '<table><thead><tr><th>Protocol</th><th class="hideS">Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">mcap / TVL</th><th class="num hideS">7d</th></tr></thead><tbody>';
    D.live.forEach(function (r) {
      var cell = r.multiple === null ? 'n/a' :
        '<span class="mbar" style="width:' + Math.max(3, Math.round(r.multiple / maxMult * 72)) + 'px"></span>' + fmtX(r.multiple);
      h += '<tr><td><span class="name">' + esc(r.name) + '</span><br><span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td class="hideS">' + esc(r.category || '—') + '</td><td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num">' + fmtUsd(r.mcap_usd) + '</td><td class="num">' + cell + '</td>' +
        '<td class="num hideS">' + fmtPct(r.change_7d) + '</td></tr>';
    });
    h += '</tbody></table></div>';
    view.innerHTML = h;
  }

  function renderModel() {
    document.getElementById('count').textContent = '';
    var top = D.rows[0];
    var comp = null;
    D.multiples.forEach(function (x) { if (x.category === top.category) comp = x; });
    var tm = top.model;
    var prod = Math.round(top.tvl_usd * tm.multiple * tm.growth * tm.maturity * tm.breadth * tm.structure);
    var meds = D.multiples.map(function (x) { return x.median; });
    var minMed = Math.min.apply(null, meds), maxMed = Math.max.apply(null, meds);
    var maxUsed = Math.max.apply(null, D.multiples.map(function (x) { return x.used; }));
    var eqnTop = '<div class="eqn">' +
      term(fmtUsd(top.tvl_usd), 'TVL') + '<span class="op">×</span>' +
      term(fmtX(tm.multiple), 'multiple') + '<span class="op">×</span>' +
      term(fmtX(tm.growth), 'growth') + '<span class="op">×</span>' +
      term(fmtX(tm.maturity), 'maturity') + '<span class="op">×</span>' +
      term(fmtX(tm.breadth), 'breadth') + '<span class="op">×</span>' +
      term(fmtX(tm.structure), 'structure') + '<span class="op">=</span>' +
      term(fmtUsd(top.implied_value_usd), 'implied value', ' res') + '</div>';
    var h = '<div class="modelbox"><h2>The model (' + esc(D.model_version) + ')</h2>' +
      '<p><strong>Implied value</strong> = ' + esc(D.model_summary) + '.</p>' +
      '<div class="eqn">' +
      term('TVL', 'the base') + '<span class="op">×</span>' +
      term('multiple', 'the anchor') + '<span class="op">×</span>' +
      term('growth', '7d, saturating') + '<span class="op">×</span>' +
      term('maturity', 'no-token age') + '<span class="op">×</span>' +
      term('breadth', 'chains') + '<span class="op">×</span>' +
      term('structure', '0.55 or 1') + '<span class="op">=</span>' +
      term('implied value', 'the ranked price', ' res') + '</div>' +
      '<h3>How a price is made</h3><ol class="how">' +
      '<li><strong>Anchor.</strong> For each category, take every protocol in this snapshot whose token already trades and compute its market cap ÷ TVL. The category\'s median ratio is the multiple — the market\'s own price for that kind of protocol, not a constant anyone picked.</li>' +
      '<li><strong>Shrink.</strong> A category with few comparables is pulled toward the global median in proportion to its sample size, and every multiple is clamped to [x0.020, x3.000] — so three protocols cannot set a price, and one freak ratio cannot wreck a row.</li>' +
      '<li><strong>Adjust.</strong> Growth saturates: a +150% week lifts value by about a third, not threefold, and a falling week costs at most 45%. Time running with no token adds a modest premium that caps at four years. Each extra chain adds a little breadth, capped at x1.200.</li>' +
      '<li><strong>Discount, don\'t delete.</strong> Wrapped, staked and bridged products of a token that already trades are priced at 0.55 and flagged on the board: they rarely launch a second token of their own, but dropping them would blind the radar.</li></ol>' +
      '<h3>Worked example — ' + esc(top.name) + ', rank #1</h3>' + eqnTop +
      '<p>Multiply it out with the factors as shown: ' + fmtUsd(top.tvl_usd) + ' × ' + fmtX(tm.multiple) + ' × ' + fmtX(tm.growth) + ' × ' + fmtX(tm.maturity) + ' × ' + fmtX(tm.breadth) + ' × ' + fmtX(tm.structure) + ' = ' + fmtUsd(prod) + ' — the board\'s ' + fmtUsd(top.implied_value_usd) + ', computed at full precision (factors here are rounded to three decimals). The multiple is the median of ' + (comp ? comp.comparables : '—') + ' tokenised ' + esc(top.category || '') + ' protocols in this snapshot.</p>' +
      '<h3>Why not one flat multiple?</h3>' +
      '<p>Because the market does not use one. Across this snapshot\'s categories, the median mcap/TVL runs from ' + fmtX(minMed) + ' to ' + fmtX(maxMed) + ' — a single flat multiple would misprice most rows by an order of magnitude. Category medians, shrunk toward the global figure by sample size, track how each kind of protocol is actually priced.</p>' +
      '<h3>The multiples this run derived</h3>' +
      '<table><thead><tr><th>Category</th><th class="num">Comparables</th><th class="num">Median mcap/TVL</th><th class="num">Multiple used</th></tr></thead><tbody>';
    D.multiples.forEach(function (m) {
      h += '<tr><td>' + esc(m.category) + '</td><td class="num">' + m.comparables + '</td><td class="num">' + fmtX(m.median) + '</td>' +
        '<td class="num"><span class="mbar" style="width:' + Math.max(3, Math.round(m.used / maxUsed * 84)) + 'px"></span><strong>' + fmtX(m.used) + '</strong></td></tr>';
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
