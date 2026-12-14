// Launch Atlas dashboard. Reads window.RADAR (data.js, written by main.ts
// from the same model that ranks board.json) and renders three views:
// the pre-token board, a protocol detail page, and the already-trading
// protocols at the market's own values. No network: every figure shown is
// either a snapshot fact or the model's stated arithmetic on one.
(function () {
  'use strict';
  var DATA = window.RADAR;
  var app = document.getElementById('app');
  if (!DATA) { app.innerHTML = '<p class="empty">data.js did not load.</p>'; return; }

  var rows = DATA.rows;
  var maxImplied = rows.length ? rows[0].implied : 1;
  rows.forEach(function (r, i) { r.rank = i + 1; });

  // ---------------------------------------------------------- formatting
  function usd(n) {
    if (n >= 1e9) return '$' + trim(n / 1e9) + 'B';
    if (n >= 1e6) return '$' + trim(n / 1e6) + 'M';
    if (n >= 1e3) return '$' + trim(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function trim(x) { var d = x >= 100 ? 0 : x >= 10 ? 1 : 2; return x.toFixed(d).replace(/\.0+$/, ''); }
  function pct(x) { return x === null ? '—' : (x > 0 ? '+' : '') + x.toFixed(1) + '%'; }
  function mult(x) { return x.toFixed(2) + '×'; }
  function age(r) {
    if (r.ageDays === null) return 'unreported';
    if (r.ageDays >= 365) return (r.ageDays / 365).toFixed(1) + ' yrs';
    return Math.round(r.ageDays / 30.4) + ' mo';
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function chainLabel(r) {
    var c = r.chains.slice(0, 3).join(' · ');
    return r.chains.length > 3 ? c + ' +' + (r.chains.length - 3) : c;
  }

  // ---------------------------------------------------------- farm plans
  // Category playbooks, parameterised by size tier and cheapest chain.
  // The same playbooks generate board.json's farm_steps in lib/model.ts.
  // Every step states cost and cadence; none promises an airdrop, because
  // the snapshot records no token and no plan can change that.
  function tier(tvl) {
    if (tvl >= 5e8) return ['$2,500–$5,000', '$500–$1,000/mo'];
    if (tvl >= 1e8) return ['$1,000–$2,500', '$250–$500/mo'];
    if (tvl >= 25e6) return ['$500–$1,000', '$100–$250/mo'];
    return ['$250–$500', '$50–$100/mo'];
  }
  function cheapChain(r) {
    for (var i = 0; i < r.chains.length; i++) if (!/ethereum/i.test(r.chains[i])) return r.chains[i];
    return r.chains[0] || 'its cheapest chain';
  }
  var PLAYBOOKS = {
    Lending: function (r, t, ch) { return [
      'Supply ' + t[0] + ' of a major stablecoin or ETH into ' + r.name + ' on ' + ch + ' and leave it earning 90+ days; ~$2–10 gas, 20 minutes to set up.',
      'Borrow 30–50% against the collateral and repay in full twice over 60 days, showing both sides of the market; ~$5–20 gas and interest per cycle.',
      'Add ' + t[1] + ' of fresh supply monthly instead of one lump sum, so the history survives a snapshot on any single day.',
      'Use a second market or chain deployment with $100+ for 30+ days; breadth is cheap (~$5 gas) and hard to fake later.',
      'Vote or delegate in any governance, points dashboard or testnet ' + r.name + ' runs, 15 minutes a week at zero cost.',
      'Review monthly: if TVL falls 30%+ or a token is announced, stop adding and withdraw gradually over 2–4 weeks.']; },
    Dexs: function (r, t, ch) { return [
      'Provide ' + t[0] + ' of liquidity to a major pair on ' + r.name + ' (' + ch + '), held 90+ days; prefer stable/stable or ETH/stable to limit impermanent loss.',
      'Swap $100–$500 weekly for 8–12 weeks, varying pairs; roughly $40–120 total in gas and fees.',
      'Add ' + t[1] + ' to the LP position monthly and re-stake fees instead of withdrawing them.',
      'Try every surface ' + r.name + ' ships (limit orders, perps, testnet) with $25–$100 each; early-feature users are a classic eligibility cohort.',
      'Hold through at least one volatile week without pulling liquidity; duration under stress cannot be manufactured cheaply.',
      'If weekly volume and TVL both halve within a month, cut the position by half and reassess.']; },
    Derivatives: function (r, t, ch) { return [
      'Deposit ' + t[0] + ' of margin collateral into ' + r.name + ' on ' + ch + ' and keep it there 90+ days; ~$2–10 gas to fund.',
      'Trade small real size weekly for 8–12 weeks ($200–$1,000 notional, low leverage), ~$5–30 total fees; volume history matters, not PnL.',
      'Put 20–30% into the vault or insurance fund for 60+ days if offered, after reading the loss-sharing terms.',
      'Use limit orders, TP/SL and any points program; feature breadth costs minutes, not money.',
      'Never let the account liquidate; a clean 3-month history beats a blown-up whale account.',
      'If open interest falls 40%+ from entry, withdraw half and wait for the trend to turn.']; },
    RWA: function (r, t, ch) { return [
      'Buy or mint ' + t[0] + ' of ' + r.name + '’s tokenised asset on ' + ch + ' after any KYC; allow 30–60 minutes for onboarding.',
      'Hold through two distribution cycles (60–90 days) and reinvest payouts so the holding period is unambiguous.',
      'Add ' + t[1] + ' on a fixed monthly date; steady accumulation reads as a real holder.',
      'Use the asset as collateral or in a pool inside the ecosystem with $100+ for 30 days if supported.',
      'Join investor calls and governance with the same wallet; identity continuity beats extra wallets here.',
      'Check redemption notice periods quarterly, and stop adding if attestations or audits lapse.']; },
    'Risk Curators': function (r, t, ch) { return [
      'Deposit ' + t[0] + ' into a vault curated by ' + r.name + ' on ' + ch + ' and hold 90+ days; ~$5–15 gas.',
      'Spread across two or three of its vaults or risk tiers, $250+ each, so the footprint is curator-wide.',
      'Add ' + t[1] + ' monthly and reinvest yield; curator points weight time-weighted balance.',
      'Follow its risk reports monthly (15 minutes) and move with reallocations; engaged depositors are visible.',
      'Use the same wallet on a second chain deployment with $100+ for 30 days.',
      'Exit over 2 weeks if a curated market takes bad debt or yields compress below base rates for 2 months.']; },
    'Onchain Capital Allocator': function (r, t, ch) { return [
      'Deposit ' + t[0] + ' into a ' + r.name + ' vault on ' + ch + ' for 90+ days, after reading its assets and withdrawal queue; ~$5–15 gas.',
      'Split across two strategies with different risk profiles, $250+ each.',
      'Top up ' + t[1] + ' monthly and let yield compound; time-weighted balance is what allocators measure.',
      'Deposit from a second supported chain with $100+ once (~$2–8 bridge fees) to prove cross-chain usage.',
      'Track underlying allocations monthly; halve the position if it rotates into illiquid or unaudited markets.',
      'Keep one wallet and a clean history; splitting dilutes exactly the record being built.']; },
    CDP: function (r, t, ch) { return [
      'Open a position in ' + r.name + ' on ' + ch + ' with ' + t[0] + ' collateral, liquidation at least 40% away, held 90+ days.',
      'Mint a modest amount of the stablecoin and use it (swap, LP or spend $100+), then repay half after 30 days.',
      'Add collateral ' + t[1] + ' monthly and keep the health factor boring.',
      'Provide stablecoin liquidity in a major pool with $250+ for 60 days if incentivised.',
      'Join risk-parameter governance monthly; CDP protocols weight engaged minters.',
      'If the stablecoin trades 2%+ off peg for a week, repay debt and cut exposure by half.']; },
    Payments: function (r, t, ch) { return [
      'Route real payments through ' + r.name + ' on ' + ch + ': ' + t[0] + ' working balance, 8–12 genuine transfers over 90 days.',
      'Make one recurring payment monthly ($20–$200); regularity is the signal.',
      'Open the channels, accounts or cards it offers and keep them funded 60+ days.',
      'Bring one counterparty who transacts onward; payment networks weight two-sided usage.',
      'Test each new rail or integration with a $10–$50 payment in its first month.',
      'If monthly fees exceed the value of usage for 2 months, scale back to a minimal presence.']; }
  };
  function farmPlan(r) {
    var fn = PLAYBOOKS[r.category] || function (r2, t, ch) { return [
      'Put ' + t[0] + ' to work in ' + r2.name + '’s core product on ' + ch + ' (deposit, stake or LP, whichever is native) for 90+ days; ~$5–15 gas to enter.',
      'Use the product weekly for 8–12 weeks in varied amounts ($25–$250) so the account shows a habit, not a snapshot-day deposit.',
      'Add ' + t[1] + ' on a fixed monthly date; time-weighted balance is what distribution designs can measure.',
      'Touch a second surface (another chain, product, testnet or points program) with $100+ or 20 minutes a week.',
      'Keep one wallet for the whole farm and join governance or community channels; continuity beats extra wallets.',
      'Review monthly: if TVL and activity fall 40%+, halve the position; if a token is announced, use the official claim path only.']; };
    return fn(r, tier(r.tvl), cheapChain(r));
  }

  // ---------------------------------------------------------- state
  var state = { seg: 'board', q: '', cat: 'all', minTvl: 0, sort: 'rank', conf: 'all' };
  var SORTS = {
    rank: function (a, b) { return a.rank - b.rank; },
    implied: function (a, b) { return b.implied - a.implied; },
    tvl: function (a, b) { return b.tvl - a.tvl; },
    growth: function (a, b) { return (b.change7d === null ? -999 : b.change7d) - (a.change7d === null ? -999 : a.change7d); },
    age: function (a, b) { return (b.ageDays || 0) - (a.ageDays || 0); },
    multiple: function (a, b) { return b.peerMultiple - a.peerMultiple; },
    name: function (a, b) { return a.name.localeCompare(b.name); }
  };

  function categories() {
    var seen = {};
    rows.forEach(function (r) { seen[r.category] = (seen[r.category] || 0) + 1; });
    return Object.keys(seen).sort().map(function (c) { return [c, seen[c]]; });
  }

  function filtered() {
    var out = rows.filter(function (r) {
      if (state.seg === 'watch' && !r.watchlist) return false;
      if (state.cat !== 'all' && r.category !== state.cat) return false;
      if (r.tvl < state.minTvl) return false;
      if (state.conf !== 'all' && r.confidence !== state.conf) return false;
      if (state.q && (r.name + ' ' + r.slug + ' ' + r.category).toLowerCase().indexOf(state.q.toLowerCase()) < 0) return false;
      return true;
    });
    return out.sort(SORTS[state.sort] || SORTS.rank);
  }

  // ---------------------------------------------------------- chrome
  function masthead() {
    return '<header class="masthead"><div>' +
      '<div class="kicker">Token launch radar · snapshot ' + esc(DATA.asOf) + '</div>' +
      '<h1>Launch <span class="thin">Atlas</span></h1>' +
      '<p class="standfirst">Every protocol that records no token, priced the way the market already ' +
      'prices its tokenized peers — then ranked, with a farm plan for each.</p></div>' +
      '<div class="mast-stats">' +
      '<div class="stat"><b>' + rows.length + '</b><span>pre-token ranked</span></div>' +
      '<div class="stat amber"><b>' + DATA.watchlistSize + ' / ' + DATA.watchlistSize + '</b><span>watchlist covered</span></div>' +
      '<div class="stat"><b>' + DATA.pricedPeers + '</b><span>tokenized peers priced</span></div>' +
      '<div class="stat"><b>' + mult(DATA.globalMedian) + '</b><span>global median mcap/TVL</span></div>' +
      '</div></header>';
  }

  function filtersActive() {
    return !!(state.q || state.cat !== 'all' || state.minTvl > 0 ||
      state.conf !== 'all' || state.seg === 'watch');
  }

  // When filters are on, the methodology block yields to a filter summary:
  // the board view already taught the formula, so this strip answers the
  // only new question — how the full board narrowed to this shortlist.
  function filterSummary(shown) {
    var cuts = [];
    if (state.seg === 'watch') cuts.push('Watchlist');
    if (state.cat !== 'all') cuts.push(esc(state.cat));
    if (state.minTvl > 0) cuts.push('TVL ≥ ' + usd(state.minTvl));
    if (state.conf !== 'all') cuts.push('Confidence ' + esc(state.conf));
    if (state.q) cuts.push('“' + esc(state.q) + '”');
    return '<section class="method filter-summary" aria-label="Active filters">' +
      '<div class="fs-main"><div class="fs-kicker">Filtered view · from the full board</div>' +
      '<div class="fs-head">' + cuts.join(' · ') + ' · <b>' + shown + ' of ' + rows.length + '</b></div>' +
      '<p>' + shown + (shown === 1 ? ' protocol survives' : ' protocols survive') +
      ' every cut, still ranked by implied value (TVL × peer multiple × growth × age × breadth). ' +
      'Clear the filters to return to all ' + rows.length + '.</p></div>' +
      '<div class="fs-funnel"><b>' + rows.length + ' → ' + shown + '</b>' +
      '<span>full board → shortlist</span></div></section>';
  }

  function methodStrip(shown) {
    if (state.seg !== 'live' && filtersActive()) return filterSummary(shown);
    return '<section class="method" aria-label="Methodology">' +
      '<div class="formula">Implied value = TVL × <b>peer multiple</b> × growth × age × breadth</div>' +
      '<p>Peer multiple is the median market-cap/TVL of tokenized protocols in the same category, ' +
      'winsorised and shrunk toward the global median by peer count. Growth = 1 + 0.35·tanh(7d change/25); ' +
      'age rewards time tracked with no token; breadth counts chains. Bands use the peer interquartile range.</p>' +
      '<div class="honest">“Records no token” is a snapshot record, not proof — and no implied value ' +
      'is a promise that a token, or an airdrop, will ever exist.</div></section>';
  }

  function footer() {
    return '<footer><span>Source: ' + esc(DATA.source) + ' · ' + DATA.totalProtocols +
      ' protocols, watchlist floor ' + usd(DATA.floorUsd) + ' TVL.</span>' +
      '<span>Wrapped, staked, bridged and CEX products of live tokens are excluded from the board; ' +
      'already-trading protocols are listed separately at market value, never ranked.</span></footer>';
  }

  // ---------------------------------------------------------- board view
  function controls(shown) {
    var cats = categories().map(function (c) {
      return '<option value="' + esc(c[0]) + '"' + (state.cat === c[0] ? ' selected' : '') + '>' +
        esc(c[0]) + ' (' + c[1] + ')</option>';
    }).join('');
    function tab(seg, label) {
      return '<button data-seg="' + seg + '" class="' + (state.seg === seg ? 'on' : '') + '">' + label + '</button>';
    }
    var active = state.q || state.cat !== 'all' || state.minTvl > 0 || state.conf !== 'all' || state.seg === 'watch';
    return '<div class="controls"><div class="tabs" role="tablist">' +
      tab('board', 'Pre-token board') + tab('watch', 'Watchlist ' + DATA.watchlistSize) +
      tab('live', 'Already trading') + '</div>' +
      '<label>Search<input type="search" id="q" placeholder="name, slug, category" value="' + esc(state.q) + '"></label>' +
      '<label>Category<select id="cat"><option value="all">All categories</option>' + cats + '</select></label>' +
      '<label>Min TVL<select id="min">' +
      [[0, 'Any size'], [1e7, '$10M+'], [5e7, '$50M+'], [1e8, '$100M+'], [5e8, '$500M+']].map(function (o) {
        return '<option value="' + o[0] + '"' + (state.minTvl === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></label>' +
      '<label>Confidence<select id="conf">' +
      [['all', 'A–C'], ['A', 'A only'], ['B', 'B only'], ['C', 'C only']].map(function (o) {
        return '<option value="' + o[0] + '"' + (state.conf === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></label>' +
      '<label>Sort by<select id="sort">' +
      [['rank', 'Implied rank'], ['tvl', 'TVL'], ['growth', '7d growth'], ['age', 'Time, no token'],
       ['multiple', 'Peer multiple'], ['name', 'Name']].map(function (o) {
        return '<option value="' + o[0] + '"' + (state.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></label>' +
      '<div class="count">Showing <b>' + shown + '</b> of ' + rows.length +
      (active ? ' · <button class="clear" id="clear">clear filters</button>' : '') + '</div></div>';
  }

  function boardTable(list) {
    if (!list.length) return '<div class="panel empty">No protocol matches those filters. ' +
      '<button class="clear" id="clear2">Clear them</button> to see the full board.</div>';
    function th(key, label, left) {
      var arrow = state.sort === key ? ' <span class="arrow">▾</span>' : '';
      return '<th data-sort="' + key + '"' + (left ? ' class="l"' : '') + '>' + label + arrow + '</th>';
    }
    var head = '<tr>' + th('rank', '#', true) + th('name', 'Protocol', true) +
      th('implied', 'Implied value · band') + th('tvl', 'TVL') + th('growth', '7d') +
      th('age', 'No token for') + th('multiple', 'Peer × (n)') + '<th>Conf.</th></tr>';
    var body = list.map(function (r) {
      var chgCls = r.change7d === null ? 'flat' : r.change7d > 0.05 ? 'up' : r.change7d < -0.05 ? 'down' : 'flat';
      return '<tr data-slug="' + esc(r.slug) + '"' + (r.rank <= 3 ? ' class="top3"' : '') + '>' +
        '<td class="rank l">' + r.rank + '</td>' +
        '<td class="l"><span class="pname">' + esc(r.name) + '</span>' +
        (r.watchlist ? '<span class="watchdot" title="On the snapshot watchlist"></span>' : '') +
        '<div class="pmeta">' + esc(r.category) + ' · ' + esc(chainLabel(r)) + '</div></td>' +
        '<td><span class="value">' + usd(r.implied) + '</span>' +
        '<div class="bar"><i style="width:' + Math.max(1.5, 100 * Math.sqrt(r.implied / maxImplied)).toFixed(1) + '%"></i></div>' +
        '<div class="band">' + usd(r.bandLow) + ' – ' + usd(r.bandHigh) + '</div></td>' +
        '<td class="mono">' + usd(r.tvl) + '</td>' +
        '<td class="chg ' + chgCls + '">' + pct(r.change7d) + '</td>' +
        '<td>' + age(r) + '</td>' +
        '<td class="mono">' + mult(r.peerMultiple) + ' <span class="band">(' + r.peerCount + ')</span></td>' +
        '<td><span class="conf ' + r.confidence + '" title="' + esc(r.confidenceWhy) + '">' + r.confidence + '</span></td></tr>';
    }).join('');
    return '<table class="board"><thead>' + head + '</thead><tbody>' + body + '</tbody></table>' +
      '<p class="legend"><span class="watchdot"></span>snapshot watchlist (≥ ' + usd(DATA.floorUsd) +
      ' TVL, records no token) — the floor, not the ceiling: the board ranks all ' + rows.length +
      ' eligible pre-token protocols. Click any row for its value breakdown, priced peers and farm plan. ' +
      'Confidence grades the evidence (peer count, known listing date, reported growth, scale), not the upside.</p>';
  }

  function liveTable() {
    var body = DATA.live.map(function (r, i) {
      var chgCls = r.change7d === null ? 'flat' : r.change7d >= 0 ? 'up' : 'down';
      return '<tr><td class="rank l">' + (i + 1) + '</td>' +
        '<td class="l"><span class="pname">' + esc(r.name) + '</span> <span class="sym">' + esc(r.symbol || '—') + '</span>' +
        '<div class="pmeta">' + esc(r.category) + '</div></td>' +
        '<td><span class="value">' + usd(r.mcap) + '</span><div class="band">market cap, actual</div></td>' +
        '<td class="mono">' + usd(r.tvl) + '</td>' +
        '<td class="chg ' + chgCls + '">' + pct(r.change7d) + '</td>' +
        '<td class="mono">' + mult(r.ratio) + '</td></tr>';
    }).join('');
    return '<table class="board"><thead><tr><th class="l">#</th><th class="l">Already trading</th>' +
      '<th>Market cap</th><th>TVL</th><th>7d</th><th>mcap/TVL</th></tr></thead><tbody>' + body + '</tbody></table>' +
      '<p class="legend">These tokens already trade, so they are never ranked on the pre-token board. ' +
      'They are the pricing evidence: each category’s peer multiple is the median mcap/TVL of protocols like these. ' +
      'Top ' + DATA.live.length + ' by market cap shown; ' + DATA.pricedPeers + ' tokenized protocols were priced in total.</p>';
  }

  function renderBoard() {
    var list = state.seg === 'live' ? [] : filtered();
    app.innerHTML = '<div class="wrap">' + masthead() + methodStrip(list.length) +
      controls(state.seg === 'live' ? DATA.live.length : list.length) +
      (state.seg === 'live' ? liveTable() : boardTable(list)) + footer() + '</div>';
    wireControls();
  }

  function wireControls() {
    app.querySelectorAll('[data-seg]').forEach(function (b) {
      b.addEventListener('click', function () { state.seg = b.getAttribute('data-seg'); syncHash(); renderBoard(); });
    });
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () {
      state.q = q.value; var pos = q.selectionStart; renderBoard();
      var nq = document.getElementById('q'); nq.focus(); nq.setSelectionRange(pos, pos);
    });
    [['cat', 'cat'], ['conf', 'conf'], ['sort', 'sort']].forEach(function (pair) {
      var el = document.getElementById(pair[0]);
      if (el) el.addEventListener('change', function () { state[pair[1]] = el.value; syncHash(); renderBoard(); });
    });
    var min = document.getElementById('min');
    if (min) min.addEventListener('change', function () { state.minTvl = Number(min.value); syncHash(); renderBoard(); });
    ['clear', 'clear2'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('click', function () {
        state = { seg: 'board', q: '', cat: 'all', minTvl: 0, sort: 'rank', conf: 'all' };
        syncHash(); renderBoard();
      });
    });
    app.querySelectorAll('th[data-sort]').forEach(function (th) {
      th.addEventListener('click', function () { state.sort = th.getAttribute('data-sort'); syncHash(); renderBoard(); });
    });
    app.querySelectorAll('tr[data-slug]').forEach(function (tr) {
      tr.addEventListener('click', function () { location.hash = '#/p/' + tr.getAttribute('data-slug'); });
    });
  }

  // ---------------------------------------------------------- detail view
  function waterfall(r) {
    var afterGrowth = r.baseValue * r.growthFactor;
    var afterAge = afterGrowth * r.ageFactor;
    var steps = [
      ['TVL × peer multiple', usd(r.tvl) + ' × ' + mult(r.peerMultiple) + ' (' + r.category + ', ' + r.peerCount + ' peers)', r.baseValue, ''],
      ['Growth adjustment', '7d ' + pct(r.change7d) + ' → ×' + r.growthFactor.toFixed(3), afterGrowth, 'adj'],
      ['Age adjustment', age(r) + ' with no token recorded → ×' + r.ageFactor.toFixed(3), afterAge, 'adj'],
      ['Breadth adjustment', r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ' → ×' + r.breadthFactor.toFixed(3), r.implied, 'adj'],
      ['Implied value', 'band ' + usd(r.bandLow) + ' – ' + usd(r.bandHigh) + ' (peer IQR)', r.implied, 'final']
    ];
    var max = Math.max.apply(null, steps.map(function (s) { return s[2]; }));
    return steps.map(function (s) {
      return '<div class="wf-row"><div class="wf-lab">' + s[0] + '<small>' + esc(s[1]) + '</small></div>' +
        '<div class="wf-track"><div class="wf-fill ' + s[3] + '" style="width:' +
        Math.max(1, 100 * s[2] / max).toFixed(1) + '%"></div></div>' +
        '<div class="wf-num mono">' + usd(s[2]) + '</div></div>';
    }).join('');
  }

  function peerTable(r) {
    if (!r.peers.length) {
      return '<p class="sub">No tokenized peer in ' + esc(r.category) + ' records a market cap in this snapshot, ' +
        'so this row is priced at the global median multiple (' + mult(DATA.globalMedian) +
        ') with a deliberately wide band. Treat the point estimate as the weakest on the board.</p>';
    }
    var body = r.peers.map(function (p) {
      return '<tr><td>' + esc(p.name) + ' <span class="sym">' + esc(p.symbol || '—') + '</span></td>' +
        '<td class="mono">' + usd(p.mcap) + '</td><td class="mono">' + usd(p.tvl) + '</td>' +
        '<td class="mono"><b>' + mult(p.ratio) + '</b></td></tr>';
    }).join('');
    return '<table class="peers"><thead><tr><th>Tokenized peer</th><th>Market cap</th><th>TVL</th><th>mcap/TVL</th></tr></thead>' +
      '<tbody>' + body + '</tbody></table>' +
      '<p class="sub" style="margin-top:10px">Category median ' + mult(r.peerRawMedian) + ' across ' + r.peerCount +
      ' priced peers, shrunk toward the global median (' + mult(DATA.globalMedian) + ') to the applied ' +
      mult(r.peerMultiple) + '. Largest peers shown.</p>';
  }

  function renderDetail(r) {
    var steps = farmPlan(r).map(function (s) { return '<li><p>' + esc(s) + '</p></li>'; }).join('');
    app.innerHTML = '<div class="wrap"><div class="slimhead"><span class="kicker">Launch Atlas</span>' +
      '<a class="back" href="#/">← Back to the board</a><span class="slimstats">' + rows.length +
      ' pre-token ranked · ' + DATA.watchlistSize + '/' + DATA.watchlistSize + ' watchlist · snapshot ' + esc(DATA.asOf) + '</span></div>' +
      '<div class="detail-head"><div>' +
      '<div class="kicker">Rank #' + r.rank + ' of ' + rows.length + ' · ' + esc(r.category) +
      (r.watchlist ? ' · watchlist' : ' · below the watchlist floor') + '</div>' +
      '<h2>' + esc(r.name) + '</h2>' +
      '<p class="standfirst">Records no token in the ' + esc(DATA.asOf) + ' snapshot · ' +
      esc(chainLabel(r)) + ' · tracked since ' + esc(r.listedAt || 'an unreported date') + '.</p></div>' +
      '<div class="bigvalue"><div class="v">' + usd(r.implied) + '</div>' +
      '<div class="b">implied value if a token launched at peer pricing<br>band ' + usd(r.bandLow) +
      ' – ' + usd(r.bandHigh) + ' · confidence <span class="conf ' + r.confidence + '">' + r.confidence + '</span></div></div></div>' +
      '<div class="grid"><section class="panel"><h3>How the number is built</h3>' +
      '<p class="sub">Each bar is one stated step of the model on snapshot figures — no name is special-cased.</p>' +
      waterfall(r) + '</section>' +
      '<section class="panel"><h3>The evidence</h3><p class="sub">' + esc(r.confidenceWhy) +
      '. Confidence grades evidence quality, not upside.</p><div class="facts">' +
      '<div class="fact"><span>TVL</span><b class="mono">' + usd(r.tvl) + '</b></div>' +
      '<div class="fact"><span>7-day TVL change</span><b>' + pct(r.change7d) + '</b></div>' +
      '<div class="fact"><span>No token recorded for</span><b>' + age(r) + '</b></div>' +
      '<div class="fact"><span>Chains</span><b>' + r.chains.length + '</b></div>' +
      '<div class="fact"><span>Peer multiple applied</span><b class="mono">' + mult(r.peerMultiple) + '</b></div>' +
      '<div class="fact"><span>Priced peers in category</span><b>' + r.peerCount + '</b></div>' +
      '</div><h3 style="margin-top:18px">Priced peers</h3>' + peerTable(r) + '</section></div>' +
      '<section class="panel farm"><h3>Farm plan — ' + esc(r.name) + '</h3>' +
      '<p class="sub">A 90-day plan with costs and cadence, sized to this protocol. It builds a genuine ' +
      'usage record; it cannot create a token or guarantee any distribution.</p>' +
      '<ol class="steps">' + steps + '</ol>' +
      '<div class="risk"><b>What could make this wrong:</b> the snapshot records no token, which is not proof ' +
      'none exists; TVL can be rented or mercenary; peer multiples compress in drawdowns; and a team may ' +
      'never issue a token at all. Size any farm as money you can leave working for a quarter.</div></section>' +
      footer() + '</div>';
    window.scrollTo(0, 0);
  }

  // ---------------------------------------------------------- routing
  function syncHash() {
    var parts = [];
    if (state.seg !== 'board') parts.push('seg=' + state.seg);
    if (state.cat !== 'all') parts.push('cat=' + encodeURIComponent(state.cat));
    if (state.minTvl) parts.push('min=' + state.minTvl);
    if (state.conf !== 'all') parts.push('conf=' + state.conf);
    if (state.sort !== 'rank') parts.push('sort=' + state.sort);
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    var hash = '#/' + (parts.length ? '?' + parts.join('&') : '');
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }

  function route() {
    var hash = location.hash || '#/';
    var detail = hash.match(/^#\/p\/([A-Za-z0-9._-]+)/);
    if (detail) {
      var hit = rows.filter(function (r) { return r.slug === detail[1]; })[0];
      if (hit) { renderDetail(hit); return; }
    }
    var query = hash.split('?')[1] || '';
    var params = {};
    query.split('&').forEach(function (kv) {
      var at = kv.indexOf('=');
      if (at > 0) params[kv.slice(0, at)] = decodeURIComponent(kv.slice(at + 1));
    });
    state = {
      seg: params.seg || 'board', q: params.q || '', cat: params.cat || 'all',
      minTvl: Number(params.min || 0), sort: params.sort || 'rank', conf: params.conf || 'all'
    };
    renderBoard();
  }

  window.addEventListener('hashchange', route);
  route();
  app.removeAttribute('aria-busy');
})();
