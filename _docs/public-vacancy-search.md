# Public vacancy search filters

> **Release scope note (#40 / #59):** Basic vacancy search and filters remain in the MVP ([`docs/specs/PRD.md`](../docs/specs/PRD.md)). The advanced filter parameters documented below are implemented in the backend API as historical work, while advanced filter UI delivery is **Post-MVP (Deferred)** per CEO Review ([`docs/product/ceo-review.md`](../docs/product/ceo-review.md)).

`GET /api/vacancies/` is public and keeps the existing pagination and public
response fields. Every supplied filter is combined with the others using AND
semantics. Repeating `skills` or putting comma-separated values in it requires
all listed skills to match a vacancy's complete skill labels, ignoring case.

| Query parameter | Behavior |
|---|---|
| `salary_min` | Minimum salary the visitor is considering. A vacancy matches when its `salary_max` is at least this value. |
| `salary_max` | Maximum salary the visitor is considering. A vacancy matches when its `salary_min` is at most this value. |
| `salary_currency` | Three-letter currency code, required when either salary bound is supplied. |
| `skills` | One or more exact required skill labels. Use repeated values or a comma-separated list; every requested skill must be present. |
| `deadline_from` | Inclusive earliest application deadline, in `YYYY-MM-DD` format. |
| `deadline_to` | Inclusive latest application deadline, in `YYYY-MM-DD` format. |
| `employment_type` | Exact `full_time` or `part_time` value. |
| `english_requirement` | Exact `none`, `basic`, `intermediate`, `advanced`, or `fluent` value. |

Salary ranges are inclusive overlaps in the selected currency. A missing lower
or upper salary bound is treated as open-ended; listings without a stated
currency do not match a salary filter. Deadline bounds are inclusive; a
listing with no deadline remains visible without a deadline filter and is
excluded when either deadline bound is requested. The public visibility rules
still exclude unapproved, inactive, and expired vacancies.

Example:

```text
GET /api/vacancies/?salary_min=1500&salary_max=3000&salary_currency=USD&skills=Python,Django&deadline_to=2027-01-31&employment_type=full_time&english_requirement=intermediate
```

Invalid choices, dates, salary amounts, duplicate skills, and reversed ranges
return field-specific HTTP 400 errors. The public list and detail endpoints do
not require sign-in and do not expose candidate information.
