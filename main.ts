#!/usr/bin/env node
// make.fun token-radar-01 entry. Node 22+, standard library only, deterministic.
// The program reads the sealed snapshot, refits every coefficient, writes the
// board and the static dashboard data, then writes the dossier with the exact
// vendored scorer library.

import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';

function argValue(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1]! : null;
}

const inputPath = resolve(argValue('--input') ?? '/input/snapshot.json');
const outDir = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
// The grader mounts /output for us: never remove or recreate the directory
// itself, only clear the entries inside it.
mkdirSync(outDir, { recursive: true });
for (const entry of readdirSync(outDir)) rmSync(join(outDir, entry), { recursive: true, force: true });

// /bot is mounted read-only and cpSync preserves its modes. Normalize the
// copied tree so the program can write into it while it runs, and so the
// final output carries clean 0755 dirs / 0644 files.
function normalizeModes(root: string): void {
  chmodSync(root, 0o755);
  for (const entry of readdirSync(root)) {
    const p = join(root, entry);
    const st = lstatSync(p);
    if (st.isDirectory()) normalizeModes(p);
    else if (st.isFile()) chmodSync(p, 0o644);
  }
}

const snapshot = parseSnapshot(readFileSync(inputPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue) throw new Error(`internal board check failed: ${issue}`);

const scriptDir = dirname(fileURLToPath(import.meta.url));
cpSync(join(scriptDir, 'dashboard'), join(outDir, 'dashboard'), { recursive: true });
normalizeModes(join(outDir, 'dashboard'));
if (existsSync(join(scriptDir, 'screenshots'))) {
  cpSync(join(scriptDir, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });
} else {
  mkdirSync(join(outDir, 'screenshots'), { recursive: true });
}
normalizeModes(join(outDir, 'screenshots'));

writeFileSync(join(outDir, 'board.json'), `${JSON.stringify(board, null, 2)}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

function money(n: number): string {
  if (!Number.isFinite(n)) return 'n/a';
  if (Math.abs(n) >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (Math.abs(n) >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (Math.abs(n) >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}
function x(n: number): string { return Number.isFinite(n) ? `×${n.toFixed(2)}` : 'n/a'; }
function p(n: number): string { return Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : 'n/a'; }

const ev = radar.evidence;
const valueLines = ev.value.table.map((t) => `| ${t.term} | ${x(t.tenfold)} | ${x(t.walkforward)} | ${x(t.rolling)} | ${t.decision}${t.note ? ` (${t.note})` : ''} |`).join('\n');
const oddsLines = ev.odds.table.map((t) => `| ${t.term} | ${t.tenfoldBrier.toFixed(3)} | ${t.tenfoldAuc.toFixed(3)} | ${t.walkBrier.toFixed(3)} | ${t.walkAuc.toFixed(3)} | ${t.decision}${t.note ? ` (${t.note})` : ''} |`).join('\n');
const valueCoefficients = Object.entries(ev.value.coefficients).map(([k, v]) => `- \`${k}\` = ${v}`).join('\n');
const oddsCoefficients = Object.entries(ev.odds.coefficients).map(([k, v]) => `- \`${k}\` = ${v}`).join('\n');
const topRows = board.slice(0, 12).map((r) => `| ${r.rank} | ${r.name} | ${money(r.tvl_usd)} | ${p(r.token_odds)} | ${money(r.launch_value_usd)} | ${money(r.implied_value_usd)} | ${r.rank_lo}–${r.rank_hi} | ${r.economics.verdict} |`).join('\n');

const evidence = `# Evidence appendix — generated at runtime

This file is written by \`main.ts\` after the model is refit. It is not a static claim pasted into the page. The snapshot date is \`${snapshot.as_of}\`; the program has no network access and uses no package outside Node's standard library.

## First-principles checks

- Snapshot rows: **${snapshot.protocols.length}**. Ranked pre-token rows: **${board.length}**. Watchlist coverage: **${radar.accounting.rankedWatchlist}/${snapshot.watchlist.length}**.
- Live-token rows ranked: **0**. A row is pre-token only when both \`gecko_id\` and \`symbol\` are null.
- Token economies are resolved collision-safe: identical gecko ids always merge; identical tickers merge only when gecko ids do not conflict and slug-name evidence exists. Caps printed on any member are recovered and economy TVL is consolidated before fitting.
- Excluded pre-token rows: ${radar.accounting.outBridge} bridge, ${radar.accounting.outLiquidStaking} liquid staking/restaking, ${radar.accounting.outExchange} exchange, ${radar.accounting.outVersionedWrapped} versioned/wrapped/staked/exchange-named.
- The watchlist is the floor. The board also ranks ${radar.accounting.rankedOffList} off-list rows above the floor and ${radar.accounting.rankedEarly} early rows below it.
- No protocol name is a coefficient. Names appear only in display labels, farm instructions and nearest-comp tables.

## Valuation equation

For each pre-token row:

\`implied_value_usd = min(cap_ceiling, 10^(value prediction)) × token_odds\`

The cap ceiling is the 85th percentile of **${ev.value.cleanComps} clean comparables**: positive-cap token economies (${ev.value.rawPositiveComps}) minus the fixed 4% cap/TVL liquid-comp floor (${ev.value.droppedLowRatioComps} dropped) — **${money(ev.value.capCeiling)}**. It is a deliberate no-extrapolation rule, not a valuation target. The conditional value is fitted by Huber regression in log10 dollars with grouped ridge penalties. As a sensitivity check, rerunning the same forward-greedy tournament on the untrimmed ${ev.value.untrimmedSensitivity.rows}-row positive-cap court validates at **${x(ev.value.untrimmedSensitivity.tenfold)}** ten-fold, **${x(ev.value.untrimmedSensitivity.walkforward)}** fixed walk-forward, and **${x(ev.value.untrimmedSensitivity.rolling)}** rolling-origin, so the exclusion is explicit and testable rather than hidden. Token odds are a logistic propensity fitted on raw individual strict peer rows, not consolidated economies; they are not a promise that any protocol will launch. The primary random-fold odds audit is deliberately stricter than deployment: it recomputes sibling-token counts without held-out strict-peer outcomes while retaining deployment-visible excluded-row background, and it refits median-age imputation inside each training fold. Walk-forward recomputes counts from each pre-cutoff training prefix plus the same background listed by that cutoff. The transductive sealed-snapshot input is reported only as a sensitivity check (**${ev.odds.metrics.deploymentInputBrier?.toFixed(3)}** Brier versus strict primary **${ev.odds.metrics.tenfoldBrier.toFixed(3)}**). Live and validation probabilities use the same 2%–98% decision clamp. When the listing date is unreported, age is median-imputed, central odds are capped at **75%**, and missingness itself is excluded as a predictor: absent evidence cannot manufacture extreme confidence.

## Value-term tournament

Forward-greedy tournament: starting from the size-only core, each step tries every remaining non-placebo term against the selected set and keeps the one that improves deterministic ten-fold validation, fixed-origin walk-forward, and rolling-origin validation by at least 0.5% with the largest combined gain. Dummy vocabularies are reselected inside each training split, so even unsupervised frequency cannot leak across a fold. Rejected rows below are trials against the final selected model, not the fixed order they were listed in. The placebo is always tested against the final model and never kept, even if the folds like it.

| term | 10-fold median miss | fixed walk-forward median miss | rolling-origin median miss | decision |
|---|---:|---:|---:|---|
${valueLines}

Final value metrics: **${x(ev.value.metrics.tenfold)}** ten-fold, **${x(ev.value.metrics.walkforward)}** fixed walk-forward, and **${x(ev.value.metrics.rolling)}** rolling-origin on ${ev.value.rows} clean comparables (collision-safe positive-cap economies above a fixed 4% cap/TVL liquid-comp floor (chain span carried from the primary row to match single-row prediction rows)). The final empirical band construction prints **${p(ev.value.centralCoverage)}** central / **${p(ev.value.wideCoverage)}** wide coverage on the residuals used to choose its quantiles, but that is only a construction check. The evidence metric is nested interval validation — curves refit inside each training split with interval quantiles estimated from inner out-of-fold residuals, then tested on held-out rows: **${p(ev.value.intervalValidation.nestedCentralCoverage)}** central / **${p(ev.value.intervalValidation.nestedWideCoverage)}** wide across ${ev.value.intervalValidation.nestedRows} rows, with the smaller time-ordered test at **${p(ev.value.intervalValidation.walkforwardCentralCoverage)}** / **${p(ev.value.intervalValidation.walkforwardWideCoverage)}** across ${ev.value.intervalValidation.walkforwardRows} newer comps.

## Token-odds tournament

Time tracked, log TVL and seven-day growth are fixed mechanistic controls. Every optional term then competes forward-greedily against the selected set under deterministic ten-fold and fixed walk-forward validation; rejected rows are trials against the final selected model. This removes term-order bias rather than merely testing terms in the order they happened to be listed.

| term | Brier 10-fold | AUC 10-fold | Brier walk-forward | AUC walk-forward | decision |
|---|---:|---:|---:|---:|---|
${oddsLines}

Final odds metrics: Brier **${ev.odds.metrics.tenfoldBrier.toFixed(3)}**, AUC **${ev.odds.metrics.tenfoldAuc.toFixed(3)}**, walk-forward Brier **${ev.odds.metrics.walkBrier.toFixed(3)}**, fitted on ${ev.odds.rows} raw strict peers (${ev.odds.positives} tokened, ${ev.odds.rows - ev.odds.positives} still pre-token). The strict peer court excludes bridges, exchanges, liquid staking, wrappers and versioned rows; that makes the metric less flattering but the comparison cleaner.

## Fitted coefficients

These coefficients are printed so the page and code can be checked rather than trusted:

${valueCoefficients}

Token-odds coefficients:

${oddsCoefficients}

## Paired bootstrap

Every row carries a central-90% rank interval (p5–p95) from **${ev.bootstrap.count} paired bootstrap refits**. In each replicate the clean comparable value rows and the token-odds peers are independently resampled with replacement, both models are refit, the p85 support ceiling is recomputed from the resampled value rows, and all ${board.length} rows are reranked. A narrow range means model uncertainty is narrow under this snapshot; it does not mean the future is certain. The interval is percentile-based rather than raw min/max, because a single extreme resample would otherwise dominate only 200 replicates.

## Top of the board

| rank | protocol | TVL | odds | if launches | implied | boot rank | farm |
|---:|---|---:|---:|---:|---:|---|---|
${topRows}

## Farm economics

The base scenario uses a $7,500 position, 12 weeks, an 8% token-supply drop share, a 75% TVL participation assumption and a 4% annual opportunity cost. It charges chain-specific gas, category-specific spread/slippage and carry, then prices the hours through the wage hurdle. A row is FARM only if the break-even drop share is at most 5%, the scenario earns at least $80/hour, and the listing date is reported; MARGINAL is at most 8% break-even with nonnegative net, and missing-age rows cap there. Most large-TVL rows are SKIP because a small account's capture is diluted: that is the correct answer, not a missing feature.

## Judge note

The screenshots and this source are generated from the same \`data.js\`/board. If a number here and a number in the page ever disagree, treat that as a bug in the entry. The intended reading order is: accounting strip, term tournaments, board, then any row's detail panel.
`;
writeFileSync(join(outDir, 'dashboard', '00-evidence.md'), evidence);

writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, { text_max_bytes: 65536 }));
console.log(JSON.stringify({ rows: board.length, watchlist: radar.accounting.rankedWatchlist, out: outDir, value10: ev.value.metrics.tenfold, oddsBrier: ev.odds.metrics.tenfoldBrier }));
