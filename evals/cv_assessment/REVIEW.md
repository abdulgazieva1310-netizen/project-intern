# CV evidence assessment review set

These six hand-authored cases use synthetic CV and vacancy excerpts. They cover exact support, missing evidence, misleading negative evidence, provider failure, preferred priority, and unknown priority. No real candidate data or provider output is included.

## Reviewer protocol

For each row in `review_cases.jsonl`, inspect the expected status and priority against the two supplied excerpts and answer its review question. A reviewer should also confirm that missing evidence is not described as proof of lacking a qualification, citations are exact, and all results remain advisory. Record disagreements and the reviewer/date in the pull request; change the fixture or implementation when the expected result is wrong.

## Review record

- Status: awaiting independent human review in the issue #78 pull request.
- Reviewer: pending.
- Date: pending.
- Findings: pending.

Automated backend coverage for these risk areas is in `domain/test_cv_assessment.py`. That test coverage does not count as human review. The cases are synthetic and do not establish real-world model accuracy.
