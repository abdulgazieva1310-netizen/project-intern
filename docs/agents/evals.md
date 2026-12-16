# Skills matching evaluations

Run the deterministic golden-set replay with:

```sh
uv run python evals/run_skills_matching.py --min-accuracy 0.85
```

The pull request CI workflow runs the same command without API credentials. It replays the synthetic response fixtures in `evals/skills_matching/golden.jsonl` through the production matcher’s response validation and fallback path. The command reports match-level accuracy, mean/p50/p95 elapsed time, result source counts, and a confusion matrix; it exits nonzero below the threshold. The 32 cases cover strong, moderate, developing, and insufficient-data labels.

For a live provider check, set `OPENAI_API_KEY` and run:

```sh
OPENAI_API_KEY=... uv run python evals/run_skills_matching.py --live --min-accuracy 0.85
```

Live mode calls the configured model. It is nondeterministic and may incur provider charges; its latency includes the network request. Recorded mode does not call the provider. Its latency measures local matcher/fixture replay time and is not a model latency estimate.

## Baseline measurement

The first recorded-mode baseline is 32/32 correct (100.0%) against the synthetic expected labels, with no live model calls. This measures fixture replay and matcher integration only; the fixture responses are intentionally synthetic and do not establish real-world model accuracy. Each label follows the exact, case-insensitive skill overlap convention represented by the cases and should not be read as a hiring outcome.

## Scope and known gaps

- Examples are synthetic; no CV or vacancy text from a real person is stored in the golden set.
- The matcher receives skill-name arrays only. It cannot cite source passages from a CV or vacancy, determine whether a skill is mandatory or preferred, or distinguish an unmentioned skill from lack of evidence. Its “matched” and “gap” claims are limited to exact listed-skill overlap and its API response remains advisory.
- Missing candidate or vacancy skills are covered as `insufficient_data`. Existing matcher tests cover provider outage and malformed-response fallback; those cases are exercised in the backend test job, not counted as model accuracy examples.
- This baseline does not measure fairness, ranking quality, or downstream hiring outcomes. Add consented and independently labeled cases before making those claims. Re-run the live eval after prompt/model changes and record the model, date, and measured results separately; do not replace the synthetic CI baseline with an unverified claim.
