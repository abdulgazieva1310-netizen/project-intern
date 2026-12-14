---
name: role-access-reviewer
description: Use when adding or changing a Django REST Framework endpoint, permission class, object lookup, role-specific action, or reviewing a possible access-control/IDOR issue in InternRadar.
---

# Role Access Reviewer

Review access at both the endpoint and object level. A logged-in user is not automatically allowed to read or change every record the endpoint can identify.

## Workflow

1. **Map the route.** Find the route in `config/urls.py`, its view in `domain/` or `config/`, the HTTP methods, and the records or fields it returns or changes.
2. **List actors.** Consider anonymous visitors, candidates A and B, employers in companies A and B, and an administrator. Include inactive memberships and unverified accounts when relevant.
3. **Check endpoint permissions.** Inspect authentication, DRF `permission_classes`, custom permissions, decorators, and any project-wide default. Confirm that public routes deliberately allow anonymous access and private routes reject it.
4. **Check object scoping.** Follow URL IDs through querysets and service calls. Confirm candidates can reach only their own profile, documents, applications, favorites, notifications, and interviews; employers can reach only records for companies where they have an active membership; admin access is limited to intended moderation/support paths.
5. **Check writes and disclosure.** Verify ownership again on update/delete, do not trust submitted owner/company IDs, and check whether 403 versus 404 behavior leaks private record existence. Review related objects and nested fields, not just the top-level record.
6. **Run the helper, then review its output.** From the repository root run:

   ```sh
   python3 .claude/skills/role-access-reviewer/scripts/scan_drf_permissions.py
   ```

   The scanner reports routed DRF views with no view-level permission declaration it can recognize. A result is a review lead, not proof of a vulnerability; no result is not proof that authorization or object ownership is correct.

7. **Check focused tests.** Read the existing API tests and look for positive and negative cases for each actor/record pairing. Do not call the review complete until cross-owner and cross-company cases are covered or explicitly recorded as a gap.

## Review checklist

- [ ] Anonymous access is intentional and limited to public fields.
- [ ] Candidate A cannot read or mutate candidate B's records by substituting an ID.
- [ ] An employer cannot cross an inactive membership or another company's ID boundary.
- [ ] A company member cannot access an unrelated application, CV, interview, or candidate profile.
- [ ] Administrator access is granted only to the intended admin operations; admin role alone does not bypass private-record ownership.
- [ ] Every write validates the authenticated actor and record relationship on the server.
- [ ] Querysets are scoped before lookup where practical; nested relations and file downloads receive the same checks.
- [ ] Errors and response fields do not expose private data or unnecessarily reveal whether another user's record exists.
- [ ] Tests cover allowed and denied actors, including guessed/foreign IDs.
- [ ] Scanner findings were reviewed against the actual permission source and data flow.

## Interpretation and limits

The helper uses Python's standard-library AST parser to connect direct `path()`/`re_path()` routes in `config/urls.py` to view functions/classes and detect common DRF declarations (`@api_view`, `@permission_classes`, `APIView`, `GenericAPIView`, and ViewSet classes). It intentionally reports only what it can identify. Dynamic URL construction, included URLconfs, project-specific wrappers, inherited permission policies, and custom decorators may need manual inspection. It only finds missing explicit declarations; it does not evaluate permission correctness, global defaults, queryset scoping, object checks, or IDOR safety.
