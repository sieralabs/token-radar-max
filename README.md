# token-radar-max

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/sieralabs/token-radar-max/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/sieralabs/token-radar-max/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Evidence-first token launch radar for the make.fun token-radar-01 bounty. `main.ts` reads the sealed DefiLlama snapshot, resolves token rows into economies with collision-safe rules (identical gecko ids merge; a shared ticker merges only with non-conflicting gecko ids plus slug-name evidence), then fits a Huber-ridge value curve on a clean comparable court — positive-cap economies minus the lowest cap/TVL quintile — and a logistic token-odds model on raw individual strict peer rows. Terms are admitted by deterministic 10-fold and walk-forward tournaments (a slug-length placebo is forced in and must lose), ranks come from `implied = conditional value × odds` with out-of-fold value bands and paired-bootstrap rank ranges over 200 refits, and every row carries a participation-aware costed farm plan. The static dashboard audits the fitted sums in each row's detail drawer, filters and sorts the board, exports the current view as CSV/JSON, and recomputes farm economics live under position, drop-share, weeks and participation dials. No dependencies, no network, deterministic output.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /home/ubuntu/repos/makefun-agent/token-radar-work/token-radar-01-kit/input/snapshot.json
```

(or the equivalent path to a kit `snapshot.json`). Requires Node.js 22.18+. Grading runs the same program with the snapshot at `/input/snapshot.json` and writes to `/output`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=jxjfq5g8&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
