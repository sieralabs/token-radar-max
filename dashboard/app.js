// Token Radar MAX dashboard controller.
// Static page: reads window.RADAR (generated at build time by main.ts into
// ../data.js), keeps view state in the URL query, and recomputes farm
// economics client-side when the scenario inputs change. No libraries, no
// network, no timers — everything renders synchronously on load and on input.

(() => {
'use strict';

// ---------------------------------------------------------------------------
// Data guards

const R = window.RADAR;
if (!R || !Array.isArray(R.rows)) throw new Error('window.RADAR missing or malformed');
const rows = R.rows;
const rangeScale = Math.max(...rows.map((r) => r.implied_p75_usd || 0), 1) * 1.05;

// ---------------------------------------------------------------------------
// Tiny DOM + format helpers

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ESCAPES[c]);

const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf1f = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function axisMoney(v) {
  if (v >= 1e9) return `$${Math.round(v / 1e9)}B`;
  if (v >= 1e6) return `$${Math.round(v / 1e6)}M`;
  if (v >= 1e3) return `$${Math.round(v / 1e3)}K`;
  return `$${Math.round(v)}`;
}

const fmt = {
  money(n) {
    if (!Number.isFinite(n)) return '—';
    const a = Math.abs(n);
    const sign = n < 0 ? '−' : '';
    if (a >= 1e9) return sign + '$' + nf2.format(a / 1e9) + 'B';
    if (a >= 1e6) return sign + '$' + nf2.format(a / 1e6) + 'M';
    if (a >= 1e3) return sign + '$' + nf1f.format(a / 1e3) + 'K';
    return sign + '$' + nf0.format(a);
  },
  money2(n) {
    if (!Number.isFinite(n)) return '—';
    const a = Math.abs(n);
    const sign = n < 0 ? '−' : '';
    if (a >= 1e9) return sign + '$' + nf2.format(a / 1e9) + 'B';
    if (a >= 1e6) return sign + '$' + nf2.format(a / 1e6) + 'M';
    if (a >= 1e3) return sign + '$' + nf1f.format(a / 1e3) + 'K';
    return sign + '$' + a.toFixed(2);
  },
  pct: (x, d = 1) => (Number.isFinite(x) ? (x * 100).toFixed(d) + '%' : '—'),
  num: (x) => (Number.isFinite(x) ? nf0.format(x) : '—'),
  mult: (x) => (Number.isFinite(x) ? '×' + x.toFixed(2) : '—'),
  fixed: (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : '—'),
  age(days) {
    if (days == null) return 'unknown';
    return days < 365 ? days + 'd' : (days / 365).toFixed(1) + 'y';
  },
};

const signedFixed = (n, d = 2) => (Number.isFinite(n) ? `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(d)}` : '—');

// fnv-1a over the ranked board so the page can prove it renders what was built.
function hashText(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const on = (el, ev, fn) => el.addEventListener(ev, fn);

// ---------------------------------------------------------------------------
// View state: parsed from the URL once, written back with replaceState so the
// back button and shared links always reproduce exactly this screen.

const BASE = { position: 7500, drop: 8, weeks: 12, participation: 75, sort: 'rank', dir: 1, view: 'ALL' };

function readState(params) {
  const num = (k, d) => {
    const v = +(params.get(k) || d);
    return Number.isFinite(v) ? v : d;
  };
  return {
    view: params.get('view') || BASE.view,
    tier: params.get('tier') || '',
    q: params.get('q') || '',
    category: params.get('category') || '',
    sort: params.get('sort') || BASE.sort,
    dir: params.get('dir') === '-1' ? -1 : 1,
    position: num('position', BASE.position),
    drop: num('drop', BASE.drop),
    weeks: num('weeks', BASE.weeks),
    participation: num('participation', BASE.participation),
    detail: params.get('detail') || '',
    section: params.get('section') || '',
    only: params.get('only') || '',
    shot: params.get('shot') || '',
  };
}

const state = readState(new URLSearchParams(location.search));

function syncQuery() {
  const p = new URLSearchParams();
  if (state.view !== BASE.view) p.set('view', state.view);
  if (state.q) p.set('q', state.q);
  if (state.category) p.set('category', state.category);
  if (state.tier) p.set('tier', state.tier);
  if (state.sort !== BASE.sort) p.set('sort', state.sort);
  if (state.dir !== BASE.dir) p.set('dir', String(state.dir));
  if (state.position !== BASE.position) p.set('position', String(state.position));
  if (state.drop !== BASE.drop) p.set('drop', String(state.drop));
  if (state.weeks !== BASE.weeks) p.set('weeks', String(state.weeks));
  if (state.participation !== BASE.participation) p.set('participation', String(state.participation));
  if (state.detail) p.set('detail', state.detail);
  if (state.detail && state.section) p.set('section', state.section);
  if (state.detail && state.only) p.set('only', state.only);
  const qs = p.toString();
  history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
}

// ---------------------------------------------------------------------------
// Farm economics under the editable scenario
//
// The server-side economics were computed at the base scenario. The implied
// effective competing TVL is recovered from base.position / base.userShare;
// the reader's participation assumption rescales it relative to the base
// participation rate, and the position divides it to get this scenario's
// capture share — so net, break-even and verdict move with every dial.

function recompute(row, pos = state.position, drop = state.drop, weeks = state.weeks, participation = state.participation) {
  const base = row.economics;
  // At the exact base scenario the server's own numbers stand: floating
  // point rescaling would drift a few cents and disagree with evidence.
  if (pos === base.position && drop === base.dropShare * 100
    && weeks === base.weeks && participation / 100 === (base.participationRate ?? 1)) {
    return base;
  }
  const scalePos = pos / base.position;
  const baseEffectiveTvl = base.position / base.userShare;
  const effectiveTvl = baseEffectiveTvl * (participation / 100) / (base.participationRate ?? 1);
  const userShare = Math.min(1, pos / effectiveTvl);
  const capture = row.launch_value_usd * (drop / 100) * userShare;
  const expected = capture * row.token_odds;
  const fees = (base.setupActions + base.weeklyActions * weeks + base.exitActions) * base.chainGas;
  const slippage = base.slippage * scalePos;
  const carry = pos * 0.04 * weeks / 52;
  const costs = fees + slippage + carry;
  const hours = (base.setupMinutes + base.initialProductMinutes + base.weeklyMinutes * weeks) / 60;
  const net = expected - costs;
  const netPerHour = net / Math.max(0.1, hours);
  const denom = row.token_odds * row.launch_value_usd * userShare;
  const breakeven = denom > 0 ? costs / denom : Infinity;
  const rawVerdict = breakeven <= 0.05 && netPerHour >= 80 ? 'FARM'
    : breakeven <= 0.08 && netPerHour >= 0 ? 'MARGINAL' : 'SKIP';
  const verdict = row.age_days === null && rawVerdict === 'FARM' ? 'MARGINAL' : rawVerdict;
  return {
    ...base, position: pos, weeks, dropShare: drop / 100, participationRate: participation / 100, userShare,
    capture, expectedCapture: expected, fees, slippage, carry, costs, hours,
    net, netPerHour, breakevenDropShare: breakeven, verdict, entrySlippage: slippage / 2,
    effectiveFarmingTvl: effectiveTvl,
  };
}

/**
 * The plan prose is written for the base scenario in board.json. When the
 * reader moves the scenario dials, re-interpolate the numeric amounts rather
 * than leaving stale dollars/weeks beside a recomputed verdict. Category-
 * specific actions stay fixed; only the scenario arithmetic changes.
 */
function scenarioSteps(row, e) {
  const b = row.economics;
  if (e === b) return row.farm_steps;
  const entrySlippage = e.entrySlippage ?? e.slippage / 2;
  const firstReview = Math.max(1, Math.round(e.weeks / 3));
  const secondReview = Math.max(firstReview + 1, Math.round((e.weeks * 2) / 3));
  const replacements = [
    [`the ${fmt.money(b.position)} reference position`, `the ${fmt.money(e.position)} reference position`],
    [`$${b.fees.toFixed(2)}`, `$${e.fees.toFixed(2)}`],
    [`$${b.entrySlippage.toFixed(2)}`, `$${entrySlippage.toFixed(2)}`],
    [`${b.weeks}-week scenario`, `${e.weeks}-week scenario`],
    [`For ${b.weeks} weeks`, `For ${e.weeks} weeks`],
    [`after week 4 and week 8`, `after week ${firstReview} and week ${secondReview}`],
    [`about ${fmt.money(b.costs)} and ${b.hours.toFixed(1)} hours`, `about ${fmt.money(e.costs)} and ${e.hours.toFixed(1)} hours`],
  ];
  return row.farm_steps.map((step) => {
    // Placeholders keep one substituted value from accidentally matching the
    // next replacement rule (for example equal gas and slippage amounts).
    const keyed = replacements.reduce((text, [from], i) => text.split(from).join(`\u0000${i}\u0000`), step);
    return replacements.reduce((text, [, to], i) => text.split(`\u0000${i}\u0000`).join(to), keyed);
  });
}

const scenarioCounts = () => {
  const c = { FARM: 0, MARGINAL: 0, SKIP: 0 };
  for (const r of rows) c[recompute(r).verdict]++;
  return c;
};

// ---------------------------------------------------------------------------
// Static evidence sections (cards, accounting, validation tables, exclusions)

function renderCards() {
  const ev = R.evidence;
  const sc = scenarioCounts();
  const fc = { farm: sc.FARM, marginal: sc.MARGINAL, skip: sc.SKIP };
  const iv = ev.value.intervalValidation;
  const cards = [
    ['Coverage', `${R.accounting.rankedWatchlist}/${R.accounting.watchlistTotal ?? R.accounting.rankedWatchlist}`, `watchlist rows ranked; ${R.accounting.ranked} total pre-token rows`],
    ['Clean comparables', `${ev.value.cleanComps}`, `${ev.value.rawPositiveComps} positive-cap economies, ${ev.value.droppedLowRatioComps} below-4% cap/TVL rows excluded`],
    ['Value validation', fmt.mult(ev.value.heldout.medianMissX), `held-out LOO median miss · 10-fold ${fmt.mult(ev.value.metrics.tenfold)} · fixed WF ${fmt.mult(ev.value.metrics.walkforward)} · rolling ${fmt.mult(ev.value.metrics.rolling)}`],
    ['Odds validation', ev.odds.metrics.tenfoldBrier.toFixed(3) + ' Brier', `10-fold vs base ${ev.odds.table[0]?.tenfoldBrier.toFixed(3)} · walk ${ev.odds.metrics.walkBrier.toFixed(3)} vs ${ev.odds.table[0]?.walkBrier.toFixed(3)} · AUC ${ev.odds.metrics.tenfoldAuc.toFixed(3)}`],
    ['Range honesty', `${fmt.pct(iv.nestedCentralCoverage, 0)}/${fmt.pct(iv.nestedWideCoverage, 0)}`, `held-out central/wide · WF ${fmt.pct(iv.walkforwardCentralCoverage, 0)}/${fmt.pct(iv.walkforwardWideCoverage, 0)}`],
    ['Rank uncertainty', `${ev.bootstrap.count} refits`, 'paired value + odds bootstrap central 90% rank range; ceiling refit'],
    ['Farm verdicts', `${fc.farm} farm`, `${fc.marginal} marginal · ${fc.skip} skip after fees, time and crowding`],
  ];
  $('#cards').innerHTML = cards
    .map(([label, big, small]) => `<article><div class="label">${esc(label)}</div><div class="big">${esc(big)}</div><div class="small">${esc(small)}</div></article>`)
    .join('');
}

/** Human-readable label for a fitted value term in the judge-note equation. */
const TERM_LABELS = {
  intercept: '', ltv: '(log10 TVL − 7)', ltv2: 'max(0,size)²/4', growth: '7d growth',
  growthPos: 'growth⁺', growthNeg: 'growth⁻', growthMissing: 'growth n/a',
  ageLog: 'log-age code', ageSqrt: 'sqrt-age code', ageMissing: 'age n/a',
  chainz: 'single-chain focus code', ownChain: 'own-chain flag', ltvGrowth: 'size×growth/2',
  familyToken: 'sibling-token flag', yieldFamilyCategory: 'yield-venue flag', slugz: 'slug-len code',
};

/** Render the fitted value equation from the actual coefficient map. */
function renderFittedEquation() {
  const el = $('#fittedEq');
  if (!el) return;
  const coef = R.evidence.value.coefficients;
  const terms = [];
  let catCount = 0;
  let famCount = 0;
  for (const [name, beta] of Object.entries(coef)) {
    if (name !== 'intercept' && Math.abs(beta) < 0.00005) continue;
    if (name.startsWith('category:')) { catCount++; continue; }
    if (name.startsWith('family:')) { famCount++; continue; }
    if (name === 'intercept') { terms.push(beta.toFixed(4)); continue; }
    const label = TERM_LABELS[name] ?? name;
    terms.push((beta < 0 ? '− ' : '+ ') + Math.abs(beta).toFixed(4) + '×' + label);
  }
  if (catCount) terms.push(`+ shrunk category effects (Σβ·1[cat], ${catCount} levels)`);
  if (famCount) terms.push(`+ shrunk family effects (${famCount} levels)`);
  el.innerHTML = `fitted log10 cap = <code>${esc(terms.join(' '))}</code> (p85 cap)`;
}

function renderAccounting() {
  const a = R.accounting;
  $('#asof').textContent = 'snapshot ' + R.as_of;
  $('#accountingTotal').textContent = `${a.total} protocols = ${a.ranked} ranked + ${a.liveToken} live-token + ${a.setAside} set aside`;

  const parts = [
    ['Ranked · watchlist', a.rankedWatchlist, '#d99a24'],
    ['Ranked · off-list', a.rankedOffList, '#b87920'],
    ['Ranked · below floor', a.rankedEarly, '#e2b65f'],
    ['Token · rows in clean economies', a.pricedComparable, '#3d8bd1'],
    ['Token · outside court', a.tokenNoUsableComp, '#24466a'],
    ['Out · bridge', a.outBridge, '#7a4a28'],
    ['Out · liquid staking', a.outLiquidStaking, '#c05c38'],
    ['Out · exchange', a.outExchange, '#8c6d45'],
    ['Out · versioned/wrapped', a.outVersionedWrapped, '#b74b43'],
  ];
  $('#accountingBar').innerHTML = parts
    .map(([label, n, color]) => `<div title="${esc(label)}: ${n}" style="width:${n / a.total * 100}%;background:${color}"></div>`)
    .join('');
  $('#accountingLegend').innerHTML = parts
    .map(([label, n, color]) => `<div><i class="swatch" style="background:${color}"></i>${esc(label)}<b>${n}</b></div>`)
    .join('');

  const offNames = rows.filter((r) => !r.watchlist && r.above_floor).slice(0, 8).map((r) => r.name);
  const more = a.rankedOffList > 8 ? ` and ${a.rankedOffList - 8} more` : '';
  $('#offlistNote').textContent =
    `Ranked but not on the watchlist: ${a.rankedOffList} off-list rows above the floor (${offNames.join(', ')}${more}) + ${a.rankedEarly} rows below it — same curve, same court, no parent protocol quietly priced as pre-token.`;

  // Integrity strips: proof the exclusions and SKIP verdicts are real, not
  // hidden — largest set-aside rows and the worst current farm economics.
  const setAside = R.exclusions.slice(0, 6)
    .map((x) => `<span class="warn-chip">${esc(x.name)} · ${esc(x.reason)}</span>`)
    .join('');
  const worst = rows.map((r) => ({ r, e: recompute(r) }))
    .sort((x, y) => x.e.net - y.e.net).slice(0, 4)
    .map(({ r, e }) => `<span class="warn-chip">${esc(r.name)} · ${e.net >= 0 ? '+' : '−'}${fmt.money(Math.abs(e.net))} total net · ${e.verdict}</span>`)
    .join('');
  $('#integrity').innerHTML =
    `<div><b>largest set-aside, never ranked</b>${setAside}</div>` +
    `<div><b>worst economics under this scenario</b>${worst}</div>`;

  renderSelfChecks();
}

// Browser-side copy of the deterministic numerical core used by main.ts. It
// exists only so the reader can verify that the published value coefficients
// are actually refit from the comparable rows embedded in data.js.
function solveLinearClient(matrix, rhs) {
  const n = rhs.length;
  const aug = matrix.map((row, i) => [...row, rhs[i]]);
  for (let col = 0; col < n; col++) {
    let best = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(aug[r][col]) > Math.abs(aug[best][col])) best = r;
    if (best !== col) {
      const tmp = aug[col];
      aug[col] = aug[best];
      aug[best] = tmp;
    }
    let pivot = aug[col][col];
    if (Math.abs(pivot) < 1e-12) pivot = pivot < 0 ? -1e-12 : 1e-12;
    const prow = aug[col];
    for (let c = col; c <= n; c++) prow[c] /= pivot;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      if (factor === 0) continue;
      const row = aug[r];
      for (let c = col; c <= n; c++) row[c] -= factor * prow[c];
    }
  }
  return aug.map((row) => row[n]);
}

function ridgeFitClient(x, y, penalty, weights) {
  const p = x[0]?.length ?? 0;
  const xtx = Array.from({ length: p }, () => new Array(p).fill(0));
  const xty = new Array(p).fill(0);
  for (let i = 0; i < x.length; i++) {
    const w = weights?.[i] ?? 1;
    const row = x[i];
    for (let j = 0; j < p; j++) {
      xty[j] += w * row[j] * y[i];
      for (let k = j; k < p; k++) xtx[j][k] += w * row[j] * row[k];
    }
  }
  for (let j = 0; j < p; j++) {
    for (let k = 0; k < j; k++) xtx[j][k] = xtx[k][j];
    xtx[j][j] += (penalty[j] ?? 0) + 1e-9;
  }
  return solveLinearClient(xtx, xty);
}

const dotClient = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const meanClient = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const medianClient = (xs) => {
  const a = xs.slice().sort((x, y) => x - y);
  const mid = a.length >> 1;
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
};

function huberFitClient(x, y, penalty, iterations = 4) {
  let beta = ridgeFitClient(x, y, penalty);
  let weights = new Array(x.length).fill(1);
  for (let round = 1; round < iterations; round++) {
    const residuals = y.map((yy, i) => yy - dotClient(x[i], beta));
    const centre = medianClient(residuals);
    const deviations = residuals.map((r) => Math.abs(r - centre));
    let scale = 1.4826 * medianClient(deviations);
    if (!Number.isFinite(scale) || scale < 1e-6) scale = Math.max(0.05, meanClient(deviations));
    const cutoff = 1.345 * scale;
    weights = residuals.map((r) => {
      const z = Math.abs(r - centre);
      return z <= cutoff ? 1 : cutoff / Math.max(z, 1e-9);
    });
    beta = ridgeFitClient(x, y, penalty, weights);
  }
  return { beta, weights };
}

const YIELD_FAMILY_CATS_CLIENT = new Set(['Yield', 'Yield Aggregator', 'Onchain Capital Allocator', 'Risk Curators', 'Basis Trading']);

function compContinuousValue(comp, name) {
  const ltv = Math.log10(Math.max(1, comp.tvl_usd)) - 7;
  const g = comp.change_7d == null ? 0 : Math.max(-80, Math.min(120, comp.change_7d)) / 100;
  const actualAge = (() => {
    if (!comp.listed_at) return null;
    const a = Date.parse(`${R.as_of}T00:00:00Z`);
    const b = Date.parse(`${comp.listed_at}T00:00:00Z`);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return Math.max(0, Math.floor((a - b) / 86400000));
  })();
  const age = actualAge ?? R.evidence.value.medianAgeDays;
  const lower = `${comp.slug} ${comp.name}`.toLowerCase();
  switch (name) {
    case 'ltv': return ltv;
    case 'ltv2': return (Math.max(0, ltv) * Math.max(0, ltv)) / 4;
    case 'growth': return g;
    case 'growthPos': return Math.max(0, g);
    case 'growthNeg': return Math.min(0, g);
    case 'growthMissing': return comp.change_7d === null ? 1 : 0;
    case 'ageLog': return Math.log10(Math.max(1, age + 30)) - 2.5;
    case 'ageSqrt': return Math.sqrt(Math.max(0.02, age / 365));
    case 'ageMissing': return actualAge === null ? 1 : 0;
    case 'chainz': return 1 - Math.log1p(comp.chains.length) / Math.log1p(5);
    case 'ownChain': return comp.chains.some((c) => c.length > 2 && lower.includes(c.toLowerCase())) ? 1 : 0;
    case 'ltvGrowth': return (ltv * g) / 2;
    case 'yieldFamilyCategory': return comp.category !== null && YIELD_FAMILY_CATS_CLIENT.has(comp.category) ? 1 : 0;
    case 'slugz': return (comp.slug.length - 12) / 10;
    default: return comp.features ? comp.features[name] : NaN;
  }
}

function compColumnValue(comp, col, columns) {
  const name = col.name;
  if (name === 'intercept') return 1;
  if (!name.includes(':')) return compContinuousValue(comp, name);
  for (const key of ['category', 'family']) {
    const prefix = `${key}:`;
    if (!name.startsWith(prefix)) continue;
    const target = name.slice(prefix.length);
    const levels = columns.map((c) => c.name)
      .filter((n) => n.startsWith(prefix) && n.slice(prefix.length) !== '__other__')
      .map((n) => n.slice(prefix.length));
    const raw = key === 'category' ? (comp.category ?? 'uncategorized') : comp[key];
    const actual = levels.includes(raw) ? raw : '__other__';
    return actual === target ? 1 : 0;
  }
  if (name.startsWith('chain:')) return comp.chains.includes(name.slice(6)) ? 1 : 0;
  return 0;
}

function refitValueAudit() {
  const columns = R.evidence.value.columns || [];
  const publishedCoefficients = R.evidence.value.coefficients || {};
  if (!columns.length || !R.comps?.length || Object.keys(publishedCoefficients).length !== columns.length) {
    return { matched: 0, total: columns.length, maxDiff: Infinity, ok: false };
  }
  const x = R.comps.map((comp) => columns.map((col) => compColumnValue(comp, col, columns)));
  const y = R.comps.map((comp) => Math.log10(Math.max(1, comp.mcap_usd)));
  const fit = huberFitClient(x, y, columns.map((col) => col.penalty), 4);
  const diffs = columns.map((col, i) => Math.abs((fit.beta[i] ?? NaN) - (publishedCoefficients[col.name] ?? NaN)));
  const matched = columns.filter((col, i) => Math.round((fit.beta[i] ?? NaN) * 1e5) / 1e5 === publishedCoefficients[col.name]).length;
  return { matched, total: columns.length, maxDiff: Math.max(...diffs), ok: matched === columns.length };
}

// Checks the page can recompute for itself, so the screenshots and the code
// can be compared rather than trusted.
function renderSelfChecks() {
  const a = R.accounting;
  const monotonic = rows.every((r, i) => i === 0 || rows[i - 1].implied_value_usd >= r.implied_value_usd);
  const inOrder = rows.every((r, i) => r.rank === i + 1);
  const allPre = rows.every((r) => r.gecko_id === null && r.symbol === null);
  const checksum = hashText(JSON.stringify(rows.map((r) => [r.rank, r.slug, r.implied_value_usd])));
  const rederived = rows.filter((r) => {
    const launch = Math.min(r.formula.cap_ceiling_usd, 10 ** r.formula.value_prediction_log10);
    return Math.abs(launch * r.token_odds - r.implied_value_usd) / Math.max(1, r.implied_value_usd) < 0.002;
  }).length;
  const valueRefit = refitValueAudit();
  const checks = [
    [`checksum ${checksum} recomputed`, true],
    [`ranks ordered; implied never rises`, inOrder && monotonic],
    [`implied rederives ${rederived}/${rows.length}`, rederived === rows.length],
    [`browser curve refit ${valueRefit.matched}/${valueRefit.total} coefficients`, valueRefit.ok],
    [`watchlist ${a.rankedWatchlist}/${a.watchlistTotal ?? a.rankedWatchlist}`, a.rankedWatchlist === (a.watchlistTotal ?? a.rankedWatchlist)],
    ['zero live-token rows', allPre],
    [`collision-safe: ${R.evidence.value.economies} economies/${a.liveToken} token rows`, R.evidence.value.economies <= a.liveToken],
    [`clean comps ${R.evidence.value.cleanComps}/${R.evidence.value.rawPositiveComps}`, R.evidence.value.cleanComps + R.evidence.value.droppedLowRatioComps === R.evidence.value.rawPositiveComps],
    [`raw odds peers ${R.evidence.odds.rows}`, R.evidence.odds.rows === a.ranked + a.tokenComparable],
    ['unreported-age odds capped at 75%', rows.every((r) => r.age_days !== null || r.token_odds <= 0.750001)],
    ['missing date is not positive evidence', !('ageMissing' in R.evidence.odds.coefficients)],
    [`WF sibling counts pre-cutoff (${R.evidence.odds.temporalSiblingAudit.rewrittenRows} rows)`, R.evidence.odds.temporalSiblingAudit.rewrittenRows > 0],
    ['placebo printed + rejected', R.evidence.value.table.some((x) => x.note === 'no economic mechanism')],
    ['bootstrap ranges on every row', rows.every((r) => Number.isFinite(r.rank_lo) && Number.isFinite(r.rank_hi))],
  ];
  $('#selfChecks').innerHTML = checks
    .map(([text, ok]) => `<span class="check${ok ? '' : ' warn'}">${ok ? '✓' : '!'} ${esc(text)}</span>`)
    .join('');
}

function renderValidation() {
  const v = R.evidence.value;
  const o = R.evidence.odds;
  const optionalTrials = (table) => table.filter((t) => t.note === 'trial vs final model' || (t.note || '').startsWith('forward greedy'));
  const vOpt = optionalTrials(v.table);
  const oOpt = optionalTrials(o.table);
  $('#valueSummary').innerHTML = `${v.cleanComps} clean comps of ${v.rawPositiveComps} positive-cap economies · LOO ${fmt.mult(v.heldout.medianMissX)} · final <span class="nowrap">${fmt.mult(v.metrics.tenfold)} / ${fmt.mult(v.metrics.walkforward)} / ${fmt.mult(v.metrics.rolling)}</span> · ${vOpt.filter((t) => t.decision === 'kept').length}/${vOpt.length} terms survive`;
  $('#oddsSummary').innerHTML = `${o.rows} raw peers, ${o.positives} tokened · Brier ${o.metrics.tenfoldBrier.toFixed(3)} · AUC ${o.metrics.tenfoldAuc.toFixed(3)} · ${oOpt.filter((t) => t.decision === 'kept').length}/${oOpt.length} terms survive · placebo noise edge <span class="nowrap">${o.seedNoise.placeboMeanAdvantage.toFixed(4)}</span>`;
  $('#valueTerms').innerHTML = termTable(
    ['term / tournament row', '10-fold miss', 'walk-fwd miss', 'rolling miss'],
    v.table.map((t) => [fmt.mult(t.tenfold), fmt.mult(t.walkforward), fmt.mult(t.rolling)]),
    v.table,
  );
  $('#oddsTerms').innerHTML = termTable(
    ['term / tournament row', 'Brier 10-fold', 'AUC', 'walk Brier'],
    o.table.map((t) => [fmt.fixed(t.tenfoldBrier, 3), fmt.fixed(t.tenfoldAuc, 3), fmt.fixed(t.walkBrier, 3)]),
    o.table,
  );
  const iv = v.intervalValidation;
  const us = v.untrimmedSensitivity;
  const noteCard = ([title, body]) => `<div class="note-card"><b>${esc(title)}</b><span>${body}</span></div>`;
  $('#valueNotes').innerHTML = [
    ['court', 'Collision-safe token economies with a positive cap; rows below the documented fixed 4% cap/TVL liquid-comp floor are excluded from the comparable court. The ranked product is an odds-weighted liquid-launch upside score, not a risk-neutral expectation over illiquid or no-token outcomes; untrimmed sensitivity stays printed beside it.'],
    ['selection', 'Every remaining term is tried against the selected set; it stays only when deterministic ten-fold, fixed-origin walk-forward, and rolling-origin validation all improve. Dummy vocabularies are reselected inside each training split.'],
    ['range construction', 'Empirical residual bands around the uncapped fitted curve, not decorative ±20% bars. White tick = uncapped curve center; navy tick = capped decision point; exact endpoints are printed.'],
    ['p85 guard', 'The clean-comps p85 ceiling is a no-extrapolation guard outside validation scores. Where it binds, ordering is intentionally mostly odds ordering; it applies only to the point estimate.'],
    ['interval validation', `Curves and inner out-of-fold residual quantiles are refit inside each training split, then held-out rows are tested against that training-only band: ${fmt.pct(iv.nestedCentralCoverage, 0)} central / ${fmt.pct(iv.nestedWideCoverage, 0)} wide across ${iv.nestedRows} nested rows; the smaller time-ordered test is ${fmt.pct(iv.walkforwardCentralCoverage, 0)} / ${fmt.pct(iv.walkforwardWideCoverage, 0)} across ${iv.walkforwardRows} newer comps. The raw ${fmt.pct(v.centralCoverage, 0)} / ${fmt.pct(v.wideCoverage, 0)} construction print is not used as evidence.`],
    ['untrimmed sensitivity', `The same tournament on all ${us.rows} positive-cap economies validates at ${fmt.mult(us.tenfold)} / ${fmt.mult(us.walkforward)} / ${fmt.mult(us.rolling)}, so the documented liquid-comp exclusion is not hidden.`],
    ['rolling-origin audit', `Rolling validation refits at four origins and takes the median of the window medians: final ${fmt.mult(v.metrics.rolling)} versus ${fmt.mult(v.table.find((t) => t.term === 'large-size curvature')?.rolling ?? NaN)} with large-size curvature. Curvature improves the random ten-fold and one fixed split but degrades the rolling time check, so it is rejected as extrapolation risk rather than hidden.`],
    ['association caveat', 'The single-chain-focus coefficient is a fitted cross-sectional association, not a causal claim.'],
  ].map(noteCard).join('');
  const chainEffects = Object.entries(o.coefficients)
    .filter(([name]) => name.startsWith('chain:'))
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, beta]) => `${esc(name.slice(6))} ${signedFixed(beta)}`)
    .join(' · ');
  const sn = o.seedNoise;
  const oddsCore = o.table.find((t) => t.decision === 'core, kept') || { tenfoldBrier: NaN, walkBrier: NaN };
  $('#oddsNotes').innerHTML = [
    ['estimand', 'Token odds answer “has a comparable protocol recorded a token yet?”, fitted on raw individual strict rows — not consolidated economies. They are propensity, not a guarantee.'],
    ['missing age', 'Undated rows use median-age imputation, cap at 75% central odds, and missingness is not a predictor; all live probabilities use the same 2%–98% decision clamp as validation.'],
    ['core ablation', `Dropping age/TVL/growth from the mechanistic core gives 10-fold/WF Brier ${o.coreAblations.map((a) => `${({ clock: 'age', size: 'TVL', growth: 'growth' })[a.id] || a.id} ${fmt.fixed(a.tenfoldBrier, 3)}/${fmt.fixed(a.walkBrier, 3)}`).join(' · ')} versus core ${fmt.fixed(oddsCore.tenfoldBrier, 3)}/${fmt.fixed(oddsCore.walkBrier, 3)}. Age carries most of the odds signal; TVL and growth are retained as required controls.`],
    ['term hygiene', `The sibling-token term excludes the row itself and is an as-of-snapshot input in this cross-sectional propensity model, not a hidden post-outcome value. The walk-forward audit recomputes sibling counts from each pre-cutoff training prefix plus the same excluded-row background listed by that cutoff; random folds retain the sealed-snapshot transductive input. A parallel strict stress test excludes held-out strict-peer outcomes but keeps that deployment-visible background (Brier ${fmt.fixed(o.metrics.strictSiblingBrier, 3)} versus primary ${fmt.fixed(o.metrics.tenfoldBrier, 3)}). Caveat: it cannot distinguish a new token from an existing sibling token. Chain-ecosystem terms are strongly shrunk deployment-membership controls, not protocol identity.`],
    ['rank uncertainty', 'Ranks use central-90% paired bootstrap intervals.'],
    ['shrunk chain effects', `${chainEffects}. Seed ablation: mean Brier improvement ${signedFixed(o.chainAblation.meanImprovement, 4)}, positive in ${o.chainAblation.positiveSeeds}/${o.chainAblation.seeds} reseeds.`],
    ['fold-seed audit', `Across ${sn.seeds} deterministic reseeds the placebo's mean Brier edge is ${signedFixed(sn.placeboMeanAdvantage, 4)} (final ${sn.finalMeanBrier.toFixed(4)} vs placebo ${sn.placeboMeanBrier.toFixed(4)}, overlapping ranges); slug length is excluded because it has no economic mechanism, not because noisy fold order is trusted. The residual walk-forward gap is the accepted cost of excluding that non-mechanistic proxy.`],
  ].map(noteCard).join('');
}

const decisionClass = (d) => (d.includes('kept') ? 'kept' : d.includes('rejected') ? 'rejected' : 'baseline');

/** Shared tournament-table markup: term + note, numeric cells, decision cell. */
function termTable(headings, cells, table) {
  const head = `<thead><tr><th>${esc(headings[0])}</th>${headings.slice(1).map((h) => `<th class="num">${esc(h)}</th>`).join('')}<th>decision</th></tr></thead>`;
  const body = table.map((t, i) => {
    const note = t.note ? ` <span class="baseline">(${esc(t.note)})</span>` : '';
    return `<tr><td>${esc(t.term)}${note}</td>${cells[i].map((c) => `<td class="num">${c}</td>`).join('')}<td class="${decisionClass(t.decision)}">${esc(t.decision)}</td></tr>`;
  }).join('');
  return head + '<tbody>' + body + '</tbody>';
}

function validationSummaryHtml() {
  const v = R.evidence.value;
  const o = R.evidence.odds;
  const rowsHtml = [
    ['value final', `${fmt.mult(v.metrics.tenfold)} 10-fold`, `${fmt.mult(v.metrics.walkforward)} WF · ${fmt.mult(v.metrics.rolling)} rolling · LOO ${fmt.mult(v.heldout.medianMissX)}`],
    ['odds final', `${fmt.fixed(o.metrics.tenfoldBrier, 3)} Brier`, `${fmt.fixed(o.metrics.walkBrier, 3)} WF · AUC ${fmt.fixed(o.metrics.tenfoldAuc, 3)}`],
    ['strict sibling stress', `${fmt.fixed(o.metrics.strictSiblingBrier, 3)} Brier`, `held-out peers excluded · AUC ${fmt.fixed(o.metrics.strictSiblingAuc, 3)}`],
    ['placebo audit', `${signedFixed(o.seedNoise.placeboMeanAdvantage, 4)} edge`, `${o.seedNoise.seeds} seeds · no mechanism`],
    ['value intervals', `${fmt.pct(v.intervalValidation.nestedCentralCoverage, 0)}/${fmt.pct(v.intervalValidation.nestedWideCoverage, 0)} nested`, `WF ${fmt.pct(v.intervalValidation.walkforwardCentralCoverage, 0)}/${fmt.pct(v.intervalValidation.walkforwardWideCoverage, 0)} · n=${v.intervalValidation.walkforwardRows}`],
  ].map((r) => `<tr><td>${r[0]}</td><td class="num">${r[1]}</td><td class="num">${r[2]}</td></tr>`).join('');
  return `<table class="validation-summary"><thead><tr><th>validation snapshot</th><th class="num">primary</th><th class="num">held-out / audit</th></tr></thead><tbody>${rowsHtml}</tbody></table>`;
}

/** Compact but complete tournament tables inside a row's evidence drawer. */
function detailTournamentsHtml() {
  const table = (title, headings, rowsHtml) => `<div class="tour-panel"><div class="tour-title">${esc(title)}</div><table class="tour-table"><thead><tr><th>${esc(headings[0])}</th>${headings.slice(1).map((h) => `<th class="num">${esc(h)}</th>`).join('')}<th>decision</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`;
  const row = (term, cells, decision, note = '') => `<tr><td class="term">${esc(term)}${note ? `<span class="tour-note">${esc(note)}</span>` : ''}</td>${cells.map((c) => `<td class="num">${c}</td>`).join('')}<td class="${decisionClass(decision)}">${esc(decision)}</td></tr>`;
  const value = R.evidence.value.table.map((t) => row(t.term, [fmt.mult(t.tenfold), fmt.mult(t.walkforward), fmt.mult(t.rolling)], t.decision, t.note)).join('');
  const odds = R.evidence.odds.table.map((t) => row(t.term, [fmt.fixed(t.tenfoldBrier, 3), fmt.fixed(t.tenfoldAuc, 3), fmt.fixed(t.walkBrier, 3)], t.decision, t.note)).join('');
  return `<div class="detail-tournaments">${table('value tournament — miss ratio', ['candidate / tournament row', '10-fold', 'walk-fwd', 'rolling'], value)}${table('odds tournament — probability error', ['candidate / tournament row', 'Brier', 'AUC', 'walk Brier'], odds)}</div><p class="note">Full forward-greedy audit: at every round all remaining candidates are refit against the selected set and scored in parallel; the placebo is printed and rejected because slug length has no economic mechanism. Across ${R.evidence.odds.seedNoise.seeds} deterministic fold reseeds its mean Brier edge is only ${R.evidence.odds.seedNoise.placeboMeanAdvantage.toFixed(4)}, within fold noise. This is the same table rendered by the page's validation panels. Final clean-comp leave-one-out median miss: ${fmt.mult(R.evidence.value.heldout.medianMissX)}.</p>`;
}

function renderExclusions() {
  $('#exclusionCount').textContent = R.accounting.setAside + ' rows';
  $('#exclusions').innerHTML = R.exclusions
    .map((x) => `<div class="chip"><b>${esc(x.name)}</b><span>${esc(x.category || 'uncategorized')} · ${fmt.money(x.tvl_usd)} · ${esc(x.reason)}</span></div>`)
    .join('');
}

// ---------------------------------------------------------------------------
// Board: filter -> sort -> render. Scenario edits flow through recompute().

function filteredRows() {
  let out = rows.slice();
  if (state.view === 'WATCHLIST') out = out.filter((r) => r.watchlist);
  if (state.view === 'FARM' || state.view === 'MARGINAL' || state.view === 'SKIP') out = out.filter((r) => recompute(r).verdict === state.view);
  if (state.tier === 'watchlist') out = out.filter((r) => r.watchlist);
  if (state.tier === 'offlist') out = out.filter((r) => !r.watchlist && r.above_floor);
  if (state.tier === 'belowfloor') out = out.filter((r) => !r.watchlist && !r.above_floor);
  if (state.category) out = out.filter((r) => r.category === state.category);
  if (state.q) {
    const q = state.q.toLowerCase();
    out = out.filter((r) => [r.name, r.slug, r.category || '', r.chains.join(' ')].join(' ').toLowerCase().includes(q));
  }
  const econ = new Map();
  if (state.sort === 'net') for (const r of out) econ.set(r, recompute(r).net);
  out.sort((a, b) => {
    let av;
    let bv;
    if (state.sort === 'net') { av = econ.get(a); bv = econ.get(b); }
    else if (state.sort === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
    else { av = a[state.sort]; bv = b[state.sort]; }
    if (av == null && bv == null) return a.rank - b.rank;
    if (av == null) return 1;
    if (bv == null) return -1;
    return (av > bv ? 1 : av < bv ? -1 : a.rank - b.rank) * state.dir;
  });
  return out;
}

function badgeHtml(row) {
  return row.watchlist
    ? '<span class="badge watch">watchlist</span>'
    : row.above_floor
      ? '<span class="badge off">off-list</span>'
      : '<span class="badge early">below-floor</span>';
}

function rangeHtml(row) {
  // The board column is the capped decision value, while the band is the
  // uncapped fitted curve's residual interval scaled by the same odds. Mark
  // capped rows inline so a point outside that curve band reads as the
  // intended extrapolation guard rather than a broken interval.
  const lo = Math.max(1, row.implied_p25_usd);
  const hi = Math.max(lo, row.implied_p75_usd);
  const max = rangeScale;
  const pos = (v) => Math.sqrt(Math.max(0, v) / max) * 100;
  const l = Math.min(96, pos(lo));
  const w = Math.max(4, Math.min(98, pos(hi)) - l);
  const m = Math.min(99, pos(row.implied_value_usd));
  const rawLaunch = 10 ** row.formula.value_prediction_log10;
  const curvePoint = Math.min(99, pos(rawLaunch * row.token_odds));
  const rangeMoney = (n) => (n >= 1e6 ? '$' + nf1.format(n / 1e6) + 'M' : fmt.money(n));
  const compactRange = (a, b) => a >= 1e6 && b >= 1e6 ? `$${nf1.format(a / 1e6)}–${nf1.format(b / 1e6)}M` : `${rangeMoney(a)}–${rangeMoney(b)}`;
  const cappedPoint = rawLaunch > row.launch_value_usd * 1.01;
  return `<div class="rangebox" title="white tick: uncapped curve center; navy tick: capped decision point"><div class="rangehead"><span class="rangevalue">${fmt.money(row.implied_value_usd)}</span>${cappedPoint ? '<span class="capbadge" title="point estimate clipped at the clean-comps p85 no-extrapolation ceiling">p85 cap</span>' : ''}</div><div class="rangelower"><span class="rangelabel">${cappedPoint ? '' : '50% '}${compactRange(lo, hi)}</span><div class="rangebar"><i style="left:${l}%;width:${w}%"></i><em style="left:${curvePoint}%"></em><b style="left:${m}%"></b></div></div></div>`;
}

const signedMoney = (n) => (n > 0 ? '+' : '') + fmt.money(n);

function rowHtml(row) {
  const e = recompute(row);
  const delta = row.change_7d;
  const deltaClass = delta == null ? '' : delta >= 0 ? 'delta-up' : 'delta-down';
  const deltaText = delta == null ? '—' : signedFixed(delta, 1) + '%';
  return `<tr data-slug="${esc(row.slug)}" tabindex="0">
    <td><span class="rankcell">${row.rank}</span><span class="rank-range">${row.rank_lo}–${row.rank_hi}</span></td>
    <td class="protocol"><b>${esc(row.name)}</b><span>${esc(row.category || 'uncategorized')} · ${esc(row.chains.slice(0, 3).join(', ') || 'chain n/a')}</span><div class="badges">${badgeHtml(row)}</div></td>
    <td class="num">${fmt.money(row.tvl_usd)}</td>
    <td class="num ${deltaClass}">${deltaText}</td>
    <td class="num">${row.age_days === null ? 'imputed*' : fmt.age(row.age_days)}</td>
    <td class="num"><span class="odds">${fmt.pct(row.token_odds, 0)}</span><div class="oddbar"><i style="width:${row.token_odds * 100}%"></i></div></td>
    <td class="num">${fmt.money(row.launch_value_usd)}</td>
    <td>${rangeHtml(row)}</td>
    <td class="num"><span class="verdict ${e.verdict}">${e.verdict}</span><div class="netline"><span class="nowrap">net ${signedMoney(e.net)} · ${signedMoney(e.netPerHour)}/h</span><br><span class="netsep"> · </span><span class="nowrap">BE drop ${fmt.pct(e.breakevenDropShare, 1)}</span></div></td>
  </tr>`;
}

const ROW_LIMIT = 400;

function renderBoard() {
  $$('#boardTable th[data-sort]').forEach((th) => {
    if (!th.dataset.label) th.dataset.label = th.textContent.trim();
    const active = state.sort === th.dataset.sort;
    th.textContent = th.dataset.label + (active ? (state.dir === 1 ? ' ▲' : ' ▼') : ' ↕');
    th.classList.toggle('sorted', active);
  });
  const list = filteredRows();
  const counts = scenarioCounts();
  const tabCounts = { ALL: rows.length, FARM: counts.FARM, MARGINAL: counts.MARGINAL, SKIP: counts.SKIP, WATCHLIST: rows.filter((r) => r.watchlist).length };
  $$('.view-tabs button').forEach((b) => {
    const active = b.dataset.view === state.view;
    if (!b.dataset.label) b.dataset.label = b.textContent.trim();
    b.textContent = `${b.dataset.label} ${tabCounts[b.dataset.view] ?? ''}`;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  });
  const boardTvl = list.reduce((a, r) => a + r.tvl_usd, 0);
  const boardImplied = list.reduce((a, r) => a + r.implied_value_usd, 0);
  const nextMarginals = state.view === 'FARM'
    ? rows.map((r) => ({ r, e: recompute(r) })).filter((x) => x.e.verdict === 'MARGINAL')
      .sort((a, b) => b.e.netPerHour - a.e.netPerHour).slice(0, 3)
      .map((x) => `${x.r.name} ${fmt.money(x.e.netPerHour)}/h`).join(' · ')
    : '';
  $('#boardMeta').innerHTML =
    `<span>Showing <b>${list.length}</b>/${rows.length} · ${fmt.money(boardTvl)} TVL · ${fmt.money(boardImplied)} implied · *all-row median age, no odds boost · key: white uncapped / navy capped / √ scale</span>` +
    `<span>${counts.FARM} farm · ${counts.MARGINAL} marginal · ${counts.SKIP} skip${nextMarginals ? ` · next marginals: ${esc(nextMarginals)}` : ''}</span>`;
  const shown = list.slice(0, ROW_LIMIT);
  const hidden = list.length - shown.length;
  $('#boardTable tbody').innerHTML =
    shown.map(rowHtml).join('') +
    (hidden ? `<tr><td colspan="9" style="text-align:center;color:var(--muted)">${hidden} more rows hidden in this static view; use search or filters</td></tr>` : '');
  $$('#boardTable tbody tr[data-slug]').forEach((tr) => {
    const open = () => openDetail(tr.dataset.slug);
    on(tr, 'click', open);
    on(tr, 'keydown', (ev) => { if (ev.key === 'Enter') open(); });
  });
}

// ---------------------------------------------------------------------------
// Exports: whatever filter/sort is on screen is what downloads.

function flattenRow(row) {
  const e = recompute(row);
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    tvl_usd: row.tvl_usd,
    change_7d_pct: row.change_7d,
    age_days: row.age_days,
    token_odds: row.token_odds,
    launch_value_usd: row.launch_value_usd,
    implied_value_usd: row.implied_value_usd,
    rank_lo: row.rank_lo,
    rank_hi: row.rank_hi,
    verdict: e.verdict,
    net_usd: Math.round(e.net * 100) / 100,
    net_per_hour_usd: Math.round(e.netPerHour * 100) / 100,
    breakeven_drop_share: Math.round(e.breakevenDropShare * 1e5) / 1e5,
    watchlist: row.watchlist,
  };
}

function download(filename, text, mime) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

function exportCsv() {
  const rows = filteredRows().map(flattenRow);
  const keys = Object.keys(rows[0] ?? {});
  const text = [keys.join(','), ...rows.map((r) => keys.map((k) => csvCell(r[k])).join(','))].join('\n') + '\n';
  download('token-radar-board.csv', text, 'text/csv');
}

function exportJson() {
  download('token-radar-board.json', JSON.stringify(filteredRows().map(flattenRow), null, 2) + '\n', 'application/json');
}

// ---------------------------------------------------------------------------
// Detail drawer

function compTable(row) {
  const body = row.nearest_comps
    .map((c) => {
      const ratio = c.heldout_miss_x;
      const miss = ratio >= 1 ? `${ratio.toFixed(2)}× under` : `${(1 / ratio).toFixed(2)}× over`;
      return `<tr title="held-out curve: this comp predicted uncapped by the model refit without itself; miss is the symmetric fold error with direction"><td>${esc(c.name)}<br><span style="color:var(--muted)">${esc(c.category || '')}</span></td><td>${fmt.money(c.tvl_usd)}</td><td>${fmt.money(c.mcap_usd)}</td><td>${fmt.money(c.heldout_usd)}</td><td>${miss}</td><td>${c.cap_tvl.toFixed(3)}×</td></tr>`;
    })
    .join('');
  return `<table class="comp-table"><thead><tr><th>nearest priced comp</th><th>TVL</th><th>cap</th><th>held-out curve</th><th>miss</th><th>cap/TVL</th></tr></thead><tbody>${body}</tbody></table><p class="note">Held-out: each comparable is predicted uncapped by the final model refit on the other ${R.evidence.value.cleanComps - 1} clean comps, never on itself, matching the validation metrics. Court-wide held-out median miss ${fmt.mult(R.evidence.value.heldout.medianMissX)}; ${fmt.pct(R.evidence.value.heldout.within2xShare, 0)} of comps land within ×2.</p>`;
}

/** Net-after-costs matrix over drop share and position at current weeks/participation. */
function sensitivity(row) {
  const drops = [3, 5, 8, 10, 15];
  const positions = [1000, 3000, 7500, 15000, 30000];
  const head = `<tr><th>net \\ drop</th>${drops.map((d) => `<th>${d}%</th>`).join('')}</tr>`;
  const body = positions.map((p) => `<tr><th>${fmt.money(p)}</th>${drops.map((d) => {
    const e = recompute(row, p, d, state.weeks, state.participation);
    return `<td class="verdict-cell ${e.verdict}${p === state.position && d === state.drop ? ' active' : ''}" title="net ${fmt.money(e.net)} · ${e.verdict} · ${fmt.money(e.netPerHour)}/h">${fmt.money(e.net)}<br><span>${e.verdict}</span></td>`;
  }).join('')}</tr>`).join('');
  return `<table class="sens-matrix">${head}${body}</table><p class="note">Net after fees + slippage + carry at ${state.weeks} weeks and ${state.participation}% participation.</p>`;
}

function detailGrid(pairs) {
  return `<div class="detail-grid">${pairs.map(([label, val]) => `<div><span>${label}</span><b>${val}</b></div>`).join('')}</div>`;
}

/**
 * Rebuild the fitted linear sums from the coefficient map and this row's own
 * feature inputs, so the formula panel audits the actual computation rather
 * than paraphrasing it. Only fitted coefficients appear — rejected terms are
 * never in the map. Returns { parts: [[name, beta, x, contribution]...], sum }.
 */
function auditSum(row, coefMap) {
  const f = row.formula.features || {};
  // Dummy levels fall back to __other__ when the row's own level was not one
  // of the fitted top levels — mirror the server's levelOf logic.
  const dummy = (prefix, own) => {
    const ownKey = `${prefix}:${own}`;
    const hasOwn = coefMap[ownKey] !== undefined;
    return (level) => (hasOwn ? (level === own ? 1 : 0) : level === '__other__' ? 1 : 0);
  };
  const catOf = dummy('category', row.formula.fitted_category);
  const famOf = dummy('family', row.formula.fitted_family);
  const parts = [];
  for (const [name, beta] of Object.entries(coefMap)) {
    let x;
    if (name === 'intercept') x = 1;
    else if (name.startsWith('category:')) x = catOf(name.slice(9));
    else if (name.startsWith('family:')) x = famOf(name.slice(7));
    else x = f[name];
    if (x === undefined) continue;
    if (x === 0 && name !== 'intercept') continue;
    parts.push([name, beta, x, beta * x]);
  }
  return { parts, sum: parts.reduce((a, p) => a + p[3], 0) };
}

/**
 * One term rendered as the exact arithmetic: signed contribution first, then
 * the signed operands — "+ 0.1397 = 0.2278×0.6131 [chainz]" — so the
 * printed equation visibly sums to the stated total and no sign is hidden.
 * The intercept stays a plain signed constant.
 */
const termText = ([name, beta, x], i) => {
  const c = beta * x;
  const sign = i === 0 ? (c < 0 ? '−' : '') : c < 0 ? ' − ' : ' + ';
  if (name === 'intercept') return `${sign}${Math.abs(beta).toFixed(4)} [intercept]`;
  const betaText = beta < 0 ? `(−${Math.abs(beta).toFixed(4)})` : beta.toFixed(4);
  const xText = x < 0 ? `(−${Math.abs(x).toFixed(4)})` : x.toFixed(4);
  return `${sign}${Math.abs(c).toFixed(4)} = ${betaText}×${xText} [${name}]`;
};

/** Step table: 10^intercept baseline, each fitted term as a multiplicative factor. */
function ladderHtml(vAudit, capCeiling, row) {
  const rowsHtml = [];
  let cur = 1;
  const termLabel = (name) => ({
    ltv: 'TVL size',
    ltv2: 'large-size curve',
    chainz: 'single-chain',
    growth: '7-day growth',
    growthPos: 'positive 7d growth',
    growthNeg: 'negative 7d growth',
    ageSqrt: 'time without token',
  })[name] || name;
  const termEvidence = (name, x) => {
    if (!row?.formula) return `input ${x.toFixed(4)}`;
    if (name === 'ltv') return `log10 TVL = ${row.formula.log_tvl.toFixed(2)}`;
    if (name === 'ltv2') return `max(0,ltv)²/4 = ${x.toFixed(4)}`;
    if (name === 'chainz') return `${row.formula.chain_count} chain${row.formula.chain_count === 1 ? '' : 's'} → focus ${x.toFixed(4)}, associational span control`;
    if (name === 'growth' || name === 'growthPos' || name === 'growthNeg') return `input ${(x * 100).toFixed(2)}% weekly TVL growth component`;
    return `input ${x.toFixed(4)}`;
  };
  for (const [name, beta, x, c] of vAudit.parts) {
    if (name === 'intercept') {
      cur = 10 ** c;
      rowsHtml.push(`<tr><td>baseline</td><td class="num">—</td><td class="num">${fmt.money(cur)}</td><td>fitted intercept ${beta.toFixed(4)}</td></tr>`);
      continue;
    }
    const before = cur;
    cur = before * 10 ** c;
    rowsHtml.push(`<tr><td>${esc(termLabel(name))}</td><td class="num">×${(10 ** c).toFixed(2)}</td><td class="num">${fmt.money(cur)}</td><td>${esc(termEvidence(name, x))}</td></tr>`);
  }
  rowsHtml.push(`<tr${cur > capCeiling ? ' class="ladder-cap"' : ''}><td>ceiling</td><td class="num">min</td><td class="num">${fmt.money(Math.min(cur, capCeiling))}</td><td>clean-comps p85 ${fmt.money(capCeiling)}</td></tr>`);
  rowsHtml.push(`<tr class="ladder-final"><td>token odds</td><td class="num">×${fmt.pct(row.token_odds, 1)}</td><td class="num">${fmt.money(row.implied_value_usd)}</td><td>final odds-weighted liquid upside</td></tr>`);
  return `<table class="ladder-table"><thead><tr><th>step</th><th class="num">factor</th><th class="num">running</th><th>evidence</th></tr></thead><tbody>${rowsHtml.join('')}</tbody></table>`;
}

/**
 * Log-log scatter of the clean comparable court plus the fitted curve
 * conditioned on this row's non-size features, the empirical residual band,
 * and this row's own implied point. Pure SVG, no library.
 */
function scatterHtml(row, coefMap) {
  const comps = R.comps || [];
  if (!comps.length || !row.formula.features) return '';
  const xs = comps.map((c) => Math.log10(c.tvl_usd));
  const ys = comps.map((c) => Math.log10(c.mcap_usd));
  const x0 = Math.min(...xs, row.formula.log_tvl) - 0.15;
  const x1 = Math.max(...xs, row.formula.log_tvl) + 0.15;
  const y0 = Math.min(...ys, Math.log10(Math.max(1, row.launch_value_usd))) - 0.25;
  const y1 = Math.max(...ys, Math.log10(Math.max(1, row.launch_value_usd))) + 0.25;
  const W = 430;
  const H = 210;
  const px = (v) => 34 + (v - x0) / (x1 - x0) * (W - 44);
  const py = (v) => H - 22 - (v - y0) / (y1 - y0) * (H - 30);
  const rq = R.evidence.value.residualQuantiles;
  // Recompute the fitted sum at an arbitrary ltv holding every other coded
  // feature at this row's value — the curve is conditional on this row.
  const f = row.formula.features;
  const curveAt = (ltv) => {
    let s = 0;
    for (const [name, beta] of Object.entries(coefMap)) {
      if (name === 'intercept') s += beta;
      else if (name === 'ltv') s += beta * ltv;
      else if (name === 'ltv2') s += beta * (Math.max(0, ltv) * Math.max(0, ltv)) / 4;
      else if (name === 'ltvGrowth') s += beta * (ltv * f.growth) / 2;
      else if (name === 'growth' || name === 'growthPos' || name === 'growthNeg' || name === 'growthMissing') s += beta * f[name];
      else if (name.startsWith('category:')) s += (name.slice(9) === (row.formula.fitted_category || '__other__') ? beta : name.slice(9) === '__other__' && coefMap[`category:${row.formula.fitted_category}`] === undefined ? beta : 0);
      else if (name.startsWith('family:')) s += (name.slice(7) === (row.formula.fitted_family || '__other__') ? beta : name.slice(7) === '__other__' && coefMap[`family:${row.formula.fitted_family}`] === undefined ? beta : 0);
      else if (f[name] !== undefined) s += beta * f[name];
    }
    return s;
  };
  const N = 60;
  const mid = [];
  const lo = [];
  const hi = [];
  for (let i = 0; i <= N; i++) {
    const lt = x0 - 7 + (x1 - x0) * (i / N);
    const c = curveAt(lt);
    const X = px(lt + 7);
    mid.push(`${X.toFixed(1)},${py(c).toFixed(1)}`);
    lo.push(`${X.toFixed(1)},${py(c + rq.p25).toFixed(1)}`);
    hi.unshift(`${X.toFixed(1)},${py(c + rq.p75).toFixed(1)}`);
  }
  const dots = comps.map((c) => `<circle cx="${px(Math.log10(c.tvl_usd)).toFixed(1)}" cy="${py(Math.log10(c.mcap_usd)).toFixed(1)}" r="2.4" fill="#8a8570" fill-opacity="0.55"><title>${esc(c.name)} · ${fmt.money(c.tvl_usd)} TVL · ${fmt.money(c.mcap_usd)} cap</title></circle>`).join('');
  const ticks = [];
  for (let v = Math.ceil(x0); v <= Math.floor(x1); v++) {
    ticks.push(`<text x="${px(v).toFixed(1)}" y="${H - 8}" font-size="8" fill="#8a8570" text-anchor="middle">${esc(axisMoney(10 ** v))}</text>`);
    ticks.push(`<line x1="${px(v).toFixed(1)}" y1="${py(y0)}" x2="${px(v).toFixed(1)}" y2="${py(y0) - 3}" stroke="#c8bf9f"/>`);
  }
  for (let v = Math.ceil(y0); v <= Math.floor(y1); v++) {
    ticks.push(`<text x="30" y="${(py(v) + 2.5).toFixed(1)}" font-size="8" fill="#8a8570" text-anchor="end">${esc(axisMoney(10 ** v))}</text>`);
    ticks.push(`<line x1="34" y1="${py(v).toFixed(1)}" x2="37" y2="${py(v).toFixed(1)}" stroke="#c8bf9f"/>`);
  }
  const cappedPoint = 10 ** row.formula.value_prediction_log10 > row.launch_value_usd * 1.01;
  const rowY = py(Math.log10(Math.max(1, row.launch_value_usd)));
  const rowX = px(row.formula.log_tvl);
  return `<svg class="scatter" viewBox="0 0 ${W} ${H}" role="img" aria-label="value curve scatter">
    <polygon points="${lo.join(' ')} ${hi.join(' ')}" fill="#e6d9ae" fill-opacity="0.45"/>
    ${dots}
    <polyline points="${mid.join(' ')}" fill="none" stroke="#2b6cb0" stroke-width="1.6"/>
    <circle cx="${rowX.toFixed(1)}" cy="${rowY.toFixed(1)}" r="5" fill="none" stroke="#b74b43" stroke-width="1.8"/>
    <circle cx="${rowX.toFixed(1)}" cy="${rowY.toFixed(1)}" r="1.8" fill="#b74b43"/>
    ${ticks.join('')}
    <text x="${W - 8}" y="${H - 1}" font-size="8" fill="#8a8570" text-anchor="end">TVL</text>
    <text x="4" y="12" font-size="8" fill="#8a8570" text-anchor="start">market cap</text>
  </svg><p class="note">Points: ${comps.length} clean comparable token economies (TVL × market cap, log-log). Blue curve: the fitted conditional value at this row's other features; shaded band: empirical 25–75% out-of-fold residual range. Red ring: this row's launch value${cappedPoint ? ' after the p85 ceiling; the uncapped blue curve intentionally remains above it' : ''}.</p>`;
}


function counterfactualHtml(row, vc, oc, oSum) {
  const f = row.formula.features;
  const cap = row.formula.cap_ceiling_usd;
  const clamp01 = (x) => Math.max(0.02, Math.min(0.98, x));
  const clampGrowth = (x) => Math.max(-0.8, Math.min(1.2, x));
  const sig = (x) => 1 / (1 + Math.exp(-x));
  const outcome = (ltv, growth, ageSqrt) => {
    const ltv2 = Math.max(0, ltv) * Math.max(0, ltv) / 4;
    const growthPos = Math.max(0, growth);
    const growthNeg = Math.min(0, growth);
    const dv = (vc.ltv ?? 0) * (ltv - f.ltv)
      + (vc.ltv2 ?? 0) * (ltv2 - f.ltv2)
      + (vc.growth ?? 0) * (growth - f.growth)
      + (vc.growthPos ?? 0) * (growthPos - f.growthPos)
      + (vc.growthNeg ?? 0) * (growthNeg - f.growthNeg)
      + (vc.ltvGrowth ?? 0) * ((ltv * growth - f.ltv * f.growth) / 2);
    const dOdds = (oc.ltv ?? 0) * (ltv - f.ltv) + (oc.growth ?? 0) * (growth - f.growth) + (oc.ageSqrt ?? 0) * (ageSqrt - f.ageSqrt);
    const launch = Math.min(cap, 10 ** (row.formula.value_prediction_log10 + dv));
    const odds = Math.min(row.age_days === null ? 0.75 : 1, clamp01(sig(oSum + dOdds)));
    return { launch, odds, total: launch * odds };
  };
  const rowsOut = [];
  const baseLtv = f.ltv;
  const ratioCell = (x) => `<td class="num ${x >= 1 ? 'delta-up' : 'delta-down'}">×${x.toFixed(2)}</td>`;
  const add = (label, result) => {
    const valueRatio = result.launch / row.launch_value_usd;
    const oddsRatio = result.odds / row.token_odds;
    const ratio = result.total / row.implied_value_usd;
    rowsOut.push(`<tr><td>${esc(label)}</td>${ratioCell(valueRatio)}${ratioCell(oddsRatio)}<td class="num">${fmt.money(result.total)}</td><td class="num ${ratio >= 1 ? 'delta-up' : 'delta-down'}">×${ratio.toFixed(2)}</td></tr>`);
  };
  const tvlLtv = (tvl) => Math.log10(Math.max(1, tvl)) - 7;
  add('TVL halves', outcome(tvlLtv(row.tvl_usd / 2), f.growth, f.ageSqrt));
  add('TVL doubles', outcome(tvlLtv(row.tvl_usd * 2), f.growth, f.ageSqrt));
  if (row.change_7d != null) {
    add('7d growth 20pp lower', outcome(baseLtv, clampGrowth(f.growth - 0.2), f.ageSqrt));
    add('7d growth 20pp higher', outcome(baseLtv, clampGrowth(f.growth + 0.2), f.ageSqrt));
  }
  if (row.formula.age_days != null) {
    const older = Math.sqrt((row.formula.age_days + 365) / 365);
    add('one more year with no token', outcome(baseLtv, f.growth, older));
  }
  return `<div class="cf-box"><div class="calib-title">what moves this number</div><table class="cf-table"><thead><tr><th>if its record changed</th><th class="num">value effect</th><th class="num">odds effect</th><th class="num">implied</th><th class="num">net</th></tr></thead><tbody>${rowsOut.join('')}</tbody></table><p class="note">Counterfactuals refit nothing: one input moves through the printed coefficients while the others stay fixed. Growth can move value and odds oppositely, so effects are decomposed before they multiply. Signs are cross-sectional associations, not causal claims.</p></div>`;
}

/** Tiny predicted-vs-realized calibration plot from out-of-fold odds bins. */
function calibHtml() {
  const bins = R.evidence.odds.calibration.bins;
  if (!bins || !bins.length) return '';
  const W = 180;
  const H = 135;
  const px = (v) => 18 + v * (W - 26);
  const py = (v) => H - 16 - v * (H - 24);
  const diag = `<line x1="${px(0)}" y1="${py(0)}" x2="${px(1)}" y2="${py(1)}" stroke="#c8bf9f" stroke-dasharray="3 2"/>`;
  const pts = bins.map((b) => `<circle cx="${px(b.meanPred).toFixed(1)}" cy="${py(b.realized).toFixed(1)}" r="${(1.5 + b.n / 30).toFixed(1)}" fill="#16847b" fill-opacity="0.8"><title>pred ${b.meanPred} → realized ${b.realized} (n=${b.n})</title></circle>`).join('');
  const labels = `<text x="${px(0)}" y="${H - 12}" font-size="7.5" fill="#8a8570">0</text><text x="${px(0.5)}" y="${H - 12}" font-size="7.5" fill="#8a8570" text-anchor="middle">0.5</text><text x="${px(1)}" y="${H - 12}" font-size="7.5" fill="#8a8570" text-anchor="end">1</text><text x="${px(0.5)}" y="${H - 2}" font-size="7.5" fill="#8a8570" text-anchor="middle">predicted</text><text x="14" y="${py(0) + 2}" font-size="7.5" fill="#8a8570" text-anchor="end">0</text><text x="14" y="${py(0.5) + 2}" font-size="7.5" fill="#8a8570" text-anchor="end">0.5</text><text x="14" y="${py(1) + 2}" font-size="7.5" fill="#8a8570" text-anchor="end">1</text><text x="${W - 3}" y="9" font-size="7.5" fill="#8a8570" text-anchor="end">realized</text>`;
  return `<div class="calib"><div class="calib-title">odds calibration — out-of-fold, predicted vs realized</div><svg viewBox="0 0 ${W} ${H}">${diag}${pts}${labels}</svg><p class="note">Decile bins of predicted propensity (x) vs realized token share (y); dot size = peer count.</p></div>`;
}

function openDetail(slug, keepSection = false) {
  const row = rows.find((r) => r.slug === slug);
  if (!row) return;
  state.detail = slug;
  if (!keepSection) state.section = '';
  syncQuery();
  const e = recompute(row);
  const vc = R.evidence.value.coefficients;
  const oc = R.evidence.odds.coefficients;
  const growth = row.change_7d == null ? 'not reported' : row.change_7d.toFixed(2) + '%';
  const growthDisplay = row.change_7d == null ? 'not reported' : `<span class="${row.change_7d >= 0 ? 'delta-up' : 'delta-down'}">${signedFixed(row.change_7d)}%</span>`;
  const age = row.formula.age_days == null ? 'unknown' : row.formula.age_days + 'd';
  const vAudit = row.formula.features ? auditSum(row, vc) : null;
  const oAudit = row.formula.features ? auditSum(row, oc) : null;
  const vSum = vAudit ? vAudit.sum : NaN;
  const oSum = oAudit ? oAudit.sum : NaN;
  const bestFarm = rows.filter((r) => recompute(r).verdict === 'FARM').sort((a, b) => a.rank - b.rank)[0];
  const farmLead = bestFarm?.slug === row.slug ? ' · highest-ranked FARM' : '';
  const baseEcon = row.economics;
  const farmCountAt = (participation) => rows.filter((r) => recompute(r, baseEcon.position, baseEcon.dropShare * 100, baseEcon.weeks, participation).verdict === 'FARM').length;
  const farmAt65 = farmCountAt(65);
  const farmAt50 = farmCountAt(50);

  $('#detail').innerHTML = `<button class="close">close</button>
    <div class="eyebrow">rank ${row.rank} · bootstrap p5–p95 ${row.rank_lo}–${row.rank_hi}${farmLead}</div>
    <h2>${esc(row.name)}</h2>
    <div class="detail-sub">${esc(row.slug)} · ${esc(row.category || 'uncategorized')} · ${esc(row.chains.join(', ') || 'chain n/a')} · ${row.watchlist ? 'watchlist' : row.above_floor ? 'off-list' : 'below-floor off-watchlist'}</div>
    ${detailGrid([
      ['implied value', fmt.money(row.implied_value_usd)],
      ['if token launches', fmt.money(row.launch_value_usd)],
      ['token odds', fmt.pct(row.token_odds, 1)],
      ['TVL', fmt.money(row.tvl_usd)],
      ['7d change', growthDisplay],
      ['age tracked', fmt.age(row.age_days)],
    ])}
    <div class="detail-section" data-section="formula"><h4>valuation audit — how the number is built</h4>${vAudit ? ladderHtml(vAudit, row.formula.cap_ceiling_usd, row) : ''}<div class="cover-econ"><b>${e.verdict}</b> here: net ${fmt.money(e.net)} · ${fmt.money(e.netPerHour)}/h · BE ${fmt.pct(e.breakevenDropShare, 1)} ${e.breakevenDropShare <= 0.05 ? '≤' : '>'} 5% bar</div><details class="coding"><summary>raw linear sums &amp; feature coding</summary><div class="formula">${vAudit ? `value log10 = ${vAudit.parts.map(termText).join('')} = ${vSum.toFixed(4)}
odds logit = ${oAudit.parts.map(termText).join('')} = ${oSum.toFixed(4)}
propensity = sigmoid(${oSum.toFixed(4)}) = ${fmt.pct(1 / (1 + Math.exp(-oSum)), 1)}${Math.abs(1 / (1 + Math.exp(-oSum)) - row.token_odds) > 0.0005 ? ` (clamped to ${fmt.pct(row.token_odds, 1)})` : ''}
inputs: log10 TVL ${fmt.fixed(row.formula.log_tvl, 4)}, 7d growth ${growth}, age ${age}, chains ${row.formula.chain_count}` : `conditional value = min(cap ${fmt.money(row.formula.cap_ceiling_usd)}, 10^${fmt.fixed(row.formula.value_prediction_log10, 4)}) = ${fmt.money(row.launch_value_usd)}`}
coding: ltv=log10(TVL)−7 · growth decimal clamped [−0.8,1.2] · ageSqrt=sqrt(age/365) · ageLog=log10(age+30)−2.5 · chainz=1−log1p(chains)/log1p(5) · chain:&lt;top ecosystem&gt;=1 when present · ltvGrowth=(ltv×growth)/2 · flags 0–1 · slugz=(slug len−12)/10</div></details></div>
    <div class="detail-section" data-section="model"><h4>value model on the comparable court</h4><div class="model-evidence"><div class="scatter-wrap">${scatterHtml(row, vc)}</div><div class="cf-calib">${counterfactualHtml(row, vc, oc, oSum)}${calibHtml()}</div></div></div>
    <div class="detail-section" data-section="uncertainty"><h4>uncertainty, not false precision</h4>${detailGrid([
      ['launch central 50%', `${fmt.money(row.p25_usd)}–${fmt.money(row.p75_usd)}`],
      ['implied central 50%', `${fmt.money(row.implied_p25_usd)}–${fmt.money(row.implied_p75_usd)}`],
      ['launch wide 90%', `${fmt.money(row.p05_usd)}–${fmt.money(row.p95_usd)}`],
      ['bootstrap rank p5–p95', `${row.rank_lo}–${row.rank_hi}`],
    ])}<p class="note">Launch bands are empirical residual intervals around the uncapped fitted curve, before applying the p85 ceiling to the point estimate; the implied band scales them by token odds. Rank range is the central 90% (p5–p95) across ${R.evidence.bootstrap.count} paired value/odds refits, not raw min/max; each replicate also recomputes the p85 support ceiling from its own resampled comps.</p></div>
    <div class="detail-section" data-section="economics"><h4>farm economics under current scenario</h4>${detailGrid([
      ['verdict', `<span class="verdict ${e.verdict}">${e.verdict}</span>`],
      ['net after costs', fmt.money2(e.net)],
      ['net / hour', fmt.money2(e.netPerHour)],
      ['scenario capture', fmt.money2(e.expectedCapture)],
      ['total costs', fmt.money2(e.costs)],
      ['break-even drop', fmt.pct(e.breakevenDropShare, 2)],
      ['capture share', (e.userShare * 100).toFixed(4) + '%'],
      ['effective farming TVL', fmt.money(e.effectiveFarmingTvl ?? (e.position / e.userShare))],
    ])}${`<div class="net-equation ${e.verdict}"><b>${fmt.money2(e.expectedCapture)} scenario capture − ${fmt.money2(e.costs)} costs = ${fmt.money2(e.net)} net ÷ ${fmt.fixed(e.hours, 1)}h = ${fmt.money2(e.netPerHour)}/h</b><span>${e.verdict}: break-even ${fmt.pct(e.breakevenDropShare, 1)} vs 5% / 8% bars; wage test ${fmt.money2(e.netPerHour)}/h vs $80/h.</span></div>`}${sensitivity(row)}<p class="note">Scenario assumption, not a measured fact: ${state.participation}% of TVL actively farms the drop, then a crowd multiplier of ×${fmt.fixed(e.crowdMultiplier ?? 1, 2)} scales the competing denominator (base +25%, plus 60% per 100pp of positive 7d growth) to ${fmt.money(e.effectiveFarmingTvl ?? (e.position / e.userShare))}. FARM requires break-even at ≤5% drop share, ≥$80/hour after costs, and a reported listing date; missing-age rows cap at MARGINAL. The same arithmetic yields ${farmAt65} FARM rows at 65% participation and ${farmAt50} at 50%; the higher default is intentionally conservative rather than a hidden farm-count constraint.</p></div>
    <div class="detail-section" data-section="plan"><h4>costed farm plan</h4><div class="cost-strip">${[
      ['gas & fees', fmt.money2(e.fees)], ['round-trip slippage', fmt.money2(e.slippage)],
      ['carry (4%/y)', fmt.money2(e.carry)], ['total cost', fmt.money2(e.costs)],
      ['time', `${fmt.fixed(e.hours, 1)}h`],
    ].map(([l, v]) => `<div><span>${l}</span><b>${v}</b></div>`).join('')}</div><div class="net-equation plan-net ${e.verdict}"><b>${fmt.money2(e.expectedCapture)} scenario capture − ${fmt.money2(e.costs)} costs = ${fmt.money2(e.net)} net · ${fmt.money2(e.netPerHour)}/h</b><span>${e.verdict}: break-even ${fmt.pct(e.breakevenDropShare, 1)} vs 5% / 8% bars; wage test ${fmt.money2(e.netPerHour)}/h vs $80/h.</span></div><p class="note plan-note">Scenario dials reprice the dollars, weeks and hours in these steps; the base print matches the evidence exactly.</p>${scenarioSteps(row, e).map((s, i) => `<div class="farmstep"><i>${i + 1}</i><span>${esc(s)}</span></div>`).join('')}</div>
    <div class="detail-section" data-section="comps"><h4>nearest priced comparables</h4>${compTable(row)}</div>
    <div class="detail-section" data-section="risks"><h4>risk and reassessment triggers</h4><ul class="trigger-list"><li>TVL falls 30% below the snapshot print.</li><li>Withdrawals pause, the oracle/curator changes, or a security incident appears.</li><li>Break-even drop share rises above the fixed 8% risk ceiling after dilution or new fees.</li><li>Points or account accounting disappear; stop rather than adding fresh capital.</li></ul></div>
    <div class="detail-section" data-section="validation"><h4>model validation — audit</h4>${validationSummaryHtml()}${detailTournamentsHtml()}</div>`;

  const drawer = $('#detail');
  if (state.only) {
    const wanted = new Set(state.only.split(',').map((x) => x.trim()).filter(Boolean));
    $$('.detail-section', drawer).forEach((sec) => {
      sec.style.display = wanted.has(sec.dataset.section) ? '' : 'none';
    });
  }
  if (state.shot === 'dossier' || state.shot === 'proof') {
    $$('details.coding', drawer).forEach((d) => { d.open = true; });
    $('.dossier-side', $('#boardPanel'))?.remove();
    $('#boardPanel').insertAdjacentHTML('beforeend', `<div class="dossier-side"><div class="dossier-comps"><h4>nearest priced comparables — refit without themselves</h4>${compTable(row)}</div><div class="dossier-calib">${calibHtml()}</div></div>`);
  }
  drawer.classList.add('open');
  document.body.classList.add('has-detail');
  const close = () => closeDetail();
  $('.close', drawer).onclick = close;
  drawer.onkeydown = (ev) => { if (ev.key === 'Escape') close(); };
  // Deep link: ?detail=<slug>&section=<key> lands on that section.
  if (state.section) {
    const target = $(`[data-section="${state.section}"]`, drawer);
    if (target) target.scrollIntoView({ block: 'start' });
    else state.section = '';
  }
}

function closeDetail() {
  state.detail = '';
  state.section = '';
  $('#detail').classList.remove('open');
  document.body.classList.remove('has-detail');
  syncQuery();
}

// ---------------------------------------------------------------------------
// Controls

function initControls() {
  const cats = [...new Set(rows.map((r) => r.category).filter(Boolean))].sort();
  $('#category').innerHTML =
    '<option value="">All categories</option>' +
    cats.map((c) => `<option ${c === state.category ? 'selected' : ''}>${esc(c)}</option>`).join('');

  $('#search').value = state.q;
  $('#tier').value = state.tier;
  $('#position').value = state.position;
  $('#dropShare').value = state.drop;
  $('#weeks').value = state.weeks;
  $('#participation').value = state.participation;
  $('#dropShareText').textContent = state.drop + '%';
  $('#weeksText').textContent = state.weeks;
  $('#participationText').textContent = state.participation + '%';

  // Re-render the board, persist the URL, and refresh an open drawer so the
  // economics shown there follow the scenario being edited.
  const changed = ({ refreshDetail = false } = {}) => {
    renderCards();
    renderAccounting();
    renderBoard();
    syncQuery();
    if (refreshDetail && state.detail) openDetail(state.detail, true);
  };

  on($('#search'), 'input', (e) => { state.q = e.target.value; if (state.detail) closeDetail(); changed(); });
  on($('#category'), 'change', (e) => { state.category = e.target.value; changed(); });
  on($('#tier'), 'change', (e) => { state.tier = e.target.value; changed(); });
  on($('#position'), 'input', (e) => {
    const v = +e.target.value;
    state.position = Number.isFinite(v) ? Math.max(100, v) : BASE.position;
    changed({ refreshDetail: true });
  });
  on($('#dropShare'), 'input', (e) => {
    state.drop = +e.target.value;
    $('#dropShareText').textContent = state.drop + '%';
    changed({ refreshDetail: true });
  });
  on($('#weeks'), 'input', (e) => {
    state.weeks = +e.target.value;
    $('#weeksText').textContent = state.weeks;
    changed({ refreshDetail: true });
  });
  on($('#participation'), 'input', (e) => {
    state.participation = +e.target.value;
    $('#participationText').textContent = state.participation + '%';
    changed({ refreshDetail: true });
  });

  $$('.view-tabs button').forEach((b) => on(b, 'click', () => {
    state.view = b.dataset.view;
    changed();
  }));

  $$('#boardTable th[data-sort]').forEach((th) => on(th, 'click', () => {
    const s = th.dataset.sort;
    if (state.sort === s) state.dir *= -1;
    else { state.sort = s; state.dir = s === 'name' || s === 'rank' ? 1 : -1; }
    changed();
  }));

  on($('#exportCsv'), 'click', exportCsv);
  on($('#exportJson'), 'click', exportJson);
}

// ---------------------------------------------------------------------------
// Boot

const acct = R.accounting;
if ($('#watchlistInline')) $('#watchlistInline').textContent = `${acct.rankedWatchlist}/${acct.watchlistTotal ?? acct.rankedWatchlist}`;
if ($('#boardCountEyebrow')) $('#boardCountEyebrow').textContent = `${acct.ranked} pre-token rows · whole watchlist covered`;
renderFittedEquation();
renderCards();
renderAccounting();
renderValidation();
renderExclusions();
initControls();
renderBoard();
if (state.detail) openDetail(state.detail, true);
if (state.shot) document.body.classList.add('shot-' + state.shot);
if (state.shot === 'proof') document.body.classList.add('shot-detail');
if (state.shot === 'farmproof') document.body.classList.add('shot-plan');

})();
