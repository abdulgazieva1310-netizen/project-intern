# ADR 0006: Use OpenAI Responses API for advisory matching with deterministic fallback

- **Status:** Accepted (Baseline implemented; extending to evidence-backed CV analysis in #78)
- **Scope:** Implemented baseline (MVP) · Planned extension (MVP — #78, #55)
- **Related:** [PRD.md](../specs/PRD.md), [ARCHITECTURE.md](../specs/ARCHITECTURE.md), `domain/matching_api.py`, `domain/skills_matching.py`, `docs/product/ceo-review.md`, `docs/product/design-review.md`, `docs/product/eng-review.md`

## Context

Candidates—especially 3rd/4th-year students and recent graduates—frequently hesitate to apply because they are unsure whether their skills and CV match a vacancy's requirements. InternRadar's product value proposition includes AI-assisted fit analysis, but AI outputs must be trustworthy, privacy-minimized, schema-safe, advisory (never a hiring guarantee), and resilient when the external provider is unconfigured, slow, or unavailable.

## Decision

Use the **OpenAI Responses API** (`https://api.openai.com/v1/responses`) via a server-side adapter with **strict JSON Schema validation**, **`store: false`**, and a **deterministic rule-based fallback**:

1. **Implemented baseline (`domain/skills_matching.py`):**
   - Calls OpenAI directly over stdlib `urllib` (20 s timeout, `max_output_tokens: 300`, `store: false`) without adding an SDK dependency.
   - Sends only cleaned skill label lists (`candidate_skills` and `required_skills`)—never personal profile metadata or raw CV bytes.
   - Validates the response against `MATCH_SCHEMA` (`match_level`, `matched_skills`, `skill_gaps`, `explanation`), ensuring every required skill appears in exactly one list without invented labels, and grounds the explanation string deterministically.
   - Falls back automatically to `_fallback()` (`source="rule_based"`) whenever `OPENAI_API_KEY` is absent/placeholder, lists are empty, or the provider refuses, times out, or returns invalid output.
   - Protects the endpoint with DRF throttling (`matching`: `10/minute`).
2. **Planned MVP extension (#78, evaluated in #55):**
   - Per owner-approved CEO, Design, and Engineering Reviews (#40), extend matching from profile skill labels to **evidence-backed CV and vacancy analysis** showing matched requirements, gaps, traceable CV/vacancy evidence, mandatory vs. preferred (or explicit unknown) classification, and a pre-request data-use transparency notice.
   - Preserve the non-blocking failure guarantee: provider errors or insufficient evidence must never block vacancy browsing or applying.
   - Exclude AI CV rewriting from MVP scope (#78).

## Alternatives considered

- **Rule-based exact string matching only:** Deterministic and free, but cannot handle semantic skill equivalence or explain nuanced CV evidence against unstructured vacancy descriptions.
- **Unstructured LLM free-text responses without fallback:** High risk of hallucinated skills, broken UI rendering, and hard failures during provider outages.
- **Self-hosted open-weights LLM:** Significant GPU/hosting cost and operational burden unsuitable for an MVP team.

## Consequences

- **Positive:** Predictable typed output contract, privacy minimization (`store: false`), zero external SDK bloat, and graceful degradation when API keys or network access are unavailable (including in CI).
- **Negative / Trade-offs:** The currently implemented matcher compares profile skill labels only and does not yet fulfill the full evidence-backed CV analysis requirement; #78 and #55 remain required MVP implementation and evaluation work, and OpenAPI documentation for the matching endpoint is tracked in #79.
