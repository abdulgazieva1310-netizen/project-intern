#!/usr/bin/env python3
"""Replay synthetic recorded responses or evaluate the live skills matcher."""

import argparse
import json
import os
import statistics
import sys
import time
from pathlib import Path
from unittest.mock import patch

REPOSITORY_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPOSITORY_ROOT))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

import django

django.setup()

from django.conf import settings
from django.test import override_settings

from domain.skills_matching import match_candidate_to_vacancy


GOLDEN_SET = Path(__file__).parent / "skills_matching" / "golden.jsonl"
VALID_LEVELS = {"strong", "moderate", "developing", "insufficient_data"}


def load_cases(path):
    cases = []
    for line_number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        try:
            case = json.loads(line)
        except json.JSONDecodeError as exc:
            raise ValueError(f"{path}:{line_number}: invalid JSON: {exc.msg}") from exc
        required = {"id", "candidate_skills", "required_skills", "expected_match_level", "recorded_response"}
        if not isinstance(case, dict) or not required.issubset(case):
            raise ValueError(f"{path}:{line_number}: missing required fields")
        if case["expected_match_level"] not in VALID_LEVELS:
            raise ValueError(f"{path}:{line_number}: unsupported expected_match_level")
        if not isinstance(case["candidate_skills"], list) or not isinstance(case["required_skills"], list):
            raise ValueError(f"{path}:{line_number}: skills must be arrays")
        cases.append(case)
    if len(cases) < 30:
        raise ValueError(f"golden set has {len(cases)} cases; at least 30 are required")
    ids = [case["id"] for case in cases]
    if len(set(ids)) != len(ids):
        raise ValueError("golden set case IDs must be unique")
    return cases


def percentile(values, fraction):
    ordered = sorted(values)
    return ordered[max(0, int((len(ordered) * fraction + 0.999999)) - 1)]


def run(cases, live):
    if live and not settings.OPENAI_API_KEY:
        raise ValueError("--live requires OPENAI_API_KEY")
    durations = []
    outcomes = []
    for case in cases:
        if live:
            provider = None
        else:
            provider = patch(
                "domain.skills_matching._call_openai",
                return_value=case["recorded_response"],
            )
        with override_settings(OPENAI_API_KEY=settings.OPENAI_API_KEY or "recorded-eval-key"):
            if provider is None:
                started = time.perf_counter()
                result = match_candidate_to_vacancy(case["candidate_skills"], case["required_skills"])
            else:
                with provider:
                    started = time.perf_counter()
                    result = match_candidate_to_vacancy(case["candidate_skills"], case["required_skills"])
            durations.append((time.perf_counter() - started) * 1000)
        outcomes.append({
            "id": case["id"],
            "expected": case["expected_match_level"],
            "actual": result["match_level"],
            "source": result["source"],
            "correct": result["match_level"] == case["expected_match_level"],
        })
    return outcomes, durations


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", help="call the configured OpenAI model")
    parser.add_argument("--min-accuracy", type=float, default=0.85)
    parser.add_argument("--golden-set", type=Path, default=GOLDEN_SET)
    args = parser.parse_args()
    if not 0 <= args.min_accuracy <= 1:
        parser.error("--min-accuracy must be between 0 and 1")
    try:
        cases = load_cases(args.golden_set)
        outcomes, durations = run(cases, args.live)
    except (OSError, ValueError) as exc:
        print(f"Eval error: {exc}", file=sys.stderr)
        return 2

    correct = sum(outcome["correct"] for outcome in outcomes)
    accuracy = correct / len(outcomes)
    sources = {}
    confusion = {}
    for outcome in outcomes:
        sources[outcome["source"]] = sources.get(outcome["source"], 0) + 1
        row = confusion.setdefault(outcome["expected"], {})
        row[outcome["actual"]] = row.get(outcome["actual"], 0) + 1
    print(f"Mode: {'live' if args.live else 'recorded synthetic responses'}")
    print(f"Cases: {len(outcomes)}")
    print(f"Match-level accuracy: {correct}/{len(outcomes)} ({accuracy:.1%}); threshold {args.min_accuracy:.1%}")
    print(f"Latency: mean {statistics.mean(durations):.2f} ms, p50 {statistics.median(durations):.2f} ms, p95 {percentile(durations, 0.95):.2f} ms")
    print(f"Result source counts: {json.dumps(sources, sort_keys=True)}")
    print(f"Confusion matrix (expected -> actual counts): {json.dumps(confusion, sort_keys=True)}")
    if accuracy < args.min_accuracy:
        print("FAIL: accuracy is below the configured threshold")
        return 1
    print("PASS: accuracy meets the configured threshold")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
