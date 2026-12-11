# token-radar-max

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/sieralabs/token-radar-max/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/sieralabs/token-radar-max/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Evidence-first token launch radar for the make.fun token-radar-01 bounty. `main.ts` reads the sealed DefiLlama snapshot, deduplicates token sibling rows into single economies through the gecko/symbol graph, refits a Huber-ridge value curve and a logistic token-odds model with deterministic 10-fold + walk-forward term tournaments (a slug-length placebo is included and must lose), ranks every rankable pre-token protocol by `implied = conditional value × odds`, attaches out-of-fold value bands, paired-bootstrap rank ranges and a fully costed farm plan, then writes the board, a static dashboard and the scorer dossier. No dependencies, no network, deterministic output.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /home/ubuntu/repos/makefun-agent/token-radar-work/token-radar-01-kit/input/snapshot.json
```

(or the equivalent path to a kit `snapshot.json`). Requires Node.js 22.18+. Grading runs the same program with the snapshot at `/input/snapshot.json` and writes to `/output`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=jxjfq5g8&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
