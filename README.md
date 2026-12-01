# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/rajebdev/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/rajebdev/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Dual-CV empirical token launch radar (`dual-cv-v3`) accounting for all 758 DefiLlama snapshot protocols across 4 disjoint lanes (40/40 watchlist + 138 clean early-stage ranked, 416 live-token benchmarks, 164 rule-excluded). Fits Huber IRLS launch valuations and L2 Logistic peer token rates strictly from snapshot figures — every candidate term gated by two independent 5-fold cross-validation splits plus a noise control — paired with a runtime integrity strip, conformal P25–P75 bounds, and costed Net-$/Hr 6-step farm verdicts.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=jbxgt3fs&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
