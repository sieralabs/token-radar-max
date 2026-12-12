# token-radar-max

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/sieralabs/token-radar-max/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/sieralabs/token-radar-max/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Evidence-first token launch radar for the make.fun token-radar-01 bounty. `main.ts` reads the sealed DefiLlama snapshot, resolves token rows into economies with collision-safe rules (identical gecko ids merge; a shared ticker merges only with non-conflicting gecko ids plus slug-name evidence; economy chain span uses the primary row so its schema matches single-row prediction rows), then fits a Huber-ridge value curve with monotone small-size behavior on a clean comparable court — positive-cap economies above a fixed 4% cap/TVL liquid-comp floor, with the untrimmed-court sensitivity printed beside it — and a logistic token-odds model on raw individual strict peer rows. Terms are admitted only when deterministic 10-fold, fixed-origin walk-forward, and rolling-origin validation all improve (a slug-length placebo is forced in and rejected even when noisy folds reward it; 20 deterministic fold reseeds quantify that noise floor), ranks come from `odds-weighted liquid upside = conditional value × launch odds` (explicitly an upside score, not a risk-neutral expectation over illiquid/no-token outcomes) with uncapped-curve empirical value bands whose coverage is validated with inner out-of-fold residual quantiles in nested training splits (plus a small time-ordered test) and paired-bootstrap central-90% rank intervals over 200 refits with the ceiling recomputed per replicate, and every row carries a participation-aware costed farm plan. The walk-forward odds audit recomputes sibling-token slug counts only from each pre-cutoff training prefix. Unreported listing ages are median-imputed and capped rather than treated as positive evidence. No dependencies, no network, deterministic output.

The static dashboard is built to be audited visually, not merely asserted:

- each detail view turns the fitted log-linear sum into a valuation ladder, with the exact signed linear audit available underneath;
- a log-log scatter plots the clean comparable court, the row's conditional fitted curve, and empirical out-of-fold residual bands;
- token odds show out-of-fold predicted-vs-realized calibration, not only Brier/AUC; value-band coverage is reported from nested held-out validation rather than the tautological in-sample print;
- nearest priced comparables quote leave-one-out predictions from models refit without that comp;
- farm views show net after gas, round-trip slippage, exit transactions and carry, explicit setup/product/weekly minutes, an $80/hour skilled-time hurdle, a drop-share/position sensitivity matrix, and an eight-step executable plan whose scenario numbers reprice with the dials;
- the board filters and sorts, exports the current view as CSV/JSON, and recomputes farm economics live under position, drop-share, weeks and participation dials.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json
```

Copy the kit's `input/snapshot.json` beside the repo first, or pass its path instead. Requires Node.js 22.18+. Grading runs the same program with the snapshot at `/input/snapshot.json` and writes to `/output`.

The checked-in screenshots are static reflows of the same live dashboard DOM and data, rearranged or panel-scoped for legibility at capture size; they never inject capture-only figures.

---

<sub>Entered on [make.fun](https://make.fun/?ref=jxjfq5g8&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
