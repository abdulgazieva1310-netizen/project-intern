"""Maintained OpenAPI contract for the MVP REST API."""

def _vacancy_write(summary):
    return {
        "tags": ["Employer"],
        "summary": summary,
        "security": [{"sessionCookie": [], "csrfCookie": []}],
        "responses": {
            "200": {"description": "Updated vacancy"},
            "400": {"$ref": "#/components/responses/ValidationError"},
            "403": {"$ref": "#/components/responses/Forbidden"},
            "404": {"$ref": "#/components/responses/NotFound"},
            "409": {"description": "Imported listings are source-managed, or vacancy state prevents this operation."},
        },
    }


_VACANCY_IDS = [
    {"$ref": "#/components/parameters/CompanyId"},
    {"$ref": "#/components/parameters/VacancyId"},
]


OPENAPI_SCHEMA = {
    "openapi": "3.1.0",
    "info": {
        "title": "InternRadar API",
        "version": "1.0.0",
        "description": (
            "First-party browser API. Authentication uses Django session cookies and CSRF; "
            "there are no public API keys or third-party developer credentials. "
            "Private candidate fields and CV contents are excluded from public schemas."
        ),
    },
    "servers": [{"url": "http://127.0.0.1:8000", "description": "Local development"}],
    "tags": [
        {"name": "Auth"}, {"name": "Vacancies"}, {"name": "Applications"},
        {"name": "Candidate"}, {"name": "Employer"}, {"name": "Interviews"},
        {"name": "Admin"},
    ],
    "paths": {
        "/api/health/": {"get": {"tags": ["Auth"], "summary": "Health check", "security": [], "responses": {"200": {"description": "API is ready", "content": {"application/json": {"example": {"status": "ok"}}}}}}},
        "/api/auth/csrf/": {"get": {"tags": ["Auth"], "summary": "Issue CSRF cookie and token", "security": [], "responses": {"200": {"description": "CSRF token", "content": {"application/json": {"example": {"csrfToken": "token"}}}}}}},
        "/api/auth/register/": {"post": {"tags": ["Auth"], "summary": "Register candidate or employer", "security": [{"csrfCookie": []}], "requestBody": {"required": True, "content": {"application/json": {"example": {"email": "person@example.test", "password": "strong password", "role": "candidate"}}}}, "responses": {"201": {"description": "Created; email verification is required", "content": {"application/json": {"example": {"user": {"id": 1, "email": "person@example.test", "role": "candidate"}}}}}, "400": {"$ref": "#/components/responses/ValidationError"}, "429": {"$ref": "#/components/responses/RateLimited"}}}},
        "/api/auth/sign-in/": {"post": {"tags": ["Auth"], "summary": "Create an authenticated session", "security": [{"csrfCookie": []}], "requestBody": {"required": True, "content": {"application/json": {"example": {"email": "person@example.test", "password": "strong password"}}}}, "responses": {"200": {"description": "Signed in", "content": {"application/json": {"example": {"user": {"id": 1, "email": "person@example.test", "role": "candidate"}}}}}, "400": {"$ref": "#/components/responses/ValidationError"}, "403": {"$ref": "#/components/responses/Forbidden"}, "429": {"$ref": "#/components/responses/RateLimited"}}}},
        "/api/auth/me/": {"get": {"tags": ["Auth"], "summary": "Get current session", "security": [], "responses": {"200": {"description": "Session state", "content": {"application/json": {"example": {"authenticated": False, "user": None}}}}}}},
        "/api/auth/sign-out/": {"post": {"tags": ["Auth"], "summary": "End current session", "security": [{"csrfCookie": []}], "responses": {"200": {"description": "Signed out", "content": {"application/json": {"example": {"authenticated": False}}}}}}},
        "/api/auth/verification/request/": {"post": {"tags": ["Auth"], "summary": "Request email verification message", "security": [{"csrfCookie": []}], "requestBody": {"content": {"application/json": {"example": {"email": "person@example.test"}}}}, "responses": {"200": {"description": "Generic response that does not disclose account existence"}, "429": {"$ref": "#/components/responses/RateLimited"}}}},
        "/api/auth/verification/confirm/": {"post": {"tags": ["Auth"], "summary": "Consume email verification token", "security": [{"csrfCookie": []}], "requestBody": {"required": True, "content": {"application/json": {"example": {"token": "one-time-token"}}}}, "responses": {"200": {"description": "Email verified"}, "400": {"$ref": "#/components/responses/ValidationError"}}}},
        "/api/auth/password-reset/request/": {"post": {"tags": ["Auth"], "summary": "Request password reset message", "security": [{"csrfCookie": []}], "requestBody": {"content": {"application/json": {"example": {"email": "person@example.test"}}}}, "responses": {"200": {"description": "Generic response that does not disclose account existence"}, "429": {"$ref": "#/components/responses/RateLimited"}}}},
        "/api/auth/password-reset/confirm/": {"post": {"tags": ["Auth"], "summary": "Set password with a reset token", "security": [{"csrfCookie": []}], "requestBody": {"required": True, "content": {"application/json": {"example": {"token": "one-time-token", "password": "new strong password"}}}}, "responses": {"200": {"description": "Password reset"}, "400": {"$ref": "#/components/responses/ValidationError"}}}},
        "/api/vacancies/": {
            "get": {
                "tags": ["Vacancies"],
                "summary": "Search public approved vacancies",
                "security": [],
                "parameters": [
                    {"name": "page", "in": "query", "schema": {"type": "integer", "default": 1}},
                    {"name": "page_size", "in": "query", "schema": {"type": "integer", "minimum": 1, "maximum": 100, "default": 20}},
                    {"name": "q", "in": "query", "schema": {"type": "string"}},
                    {"name": "country", "in": "query", "schema": {"type": "string"}},
                    {"name": "city", "in": "query", "schema": {"type": "string"}},
                    {"name": "work_format", "in": "query", "schema": {"type": "string", "enum": ["remote", "hybrid", "on_site"]}},
                    {"name": "opportunity_type", "in": "query", "schema": {"type": "string", "enum": ["internship", "trainee", "junior"]}},
                    {"name": "employment_type", "in": "query", "schema": {"type": "string", "enum": ["full_time", "part_time"]}},
                    {"name": "experience_required", "in": "query", "schema": {"type": "boolean"}},
                    {"name": "salary_min", "in": "query", "schema": {"type": "number"}},
                    {"name": "salary_max", "in": "query", "schema": {"type": "number"}},
                    {"name": "salary_currency", "in": "query", "schema": {"type": "string", "minLength": 3, "maxLength": 3}},
                    {"name": "skills", "in": "query", "description": "Repeat this parameter or provide comma-separated skill names; all requested skills must match.", "schema": {"type": "array", "items": {"type": "string"}}},
                    {"name": "deadline_from", "in": "query", "schema": {"type": "string", "format": "date"}},
                    {"name": "deadline_to", "in": "query", "schema": {"type": "string", "format": "date"}},
                    {"name": "english_requirement", "in": "query", "schema": {"type": "string", "enum": ["none", "basic", "intermediate", "advanced", "fluent"]}},
                ],
                "responses": {
                    "200": {
                        "description": "Paginated public vacancy summaries",
                        "content": {
                            "application/json": {
                                "schema": {"type": "object", "properties": {
                                    "results": {"type": "array", "items": {
                                        "$ref": "#/components/schemas/VacancySourceAttribution"
                                    }}
                                }},
                                "example": {
                                    "count": 1,
                                    "page": 1,
                                    "page_size": 20,
                                    "next": None,
                                    "previous": None,
                                    "results": [{
                                        "id": 7,
                                        "title": "Junior developer",
                                        "opportunity_type": "junior",
                                        "work_format": "on_site",
                                        "employment_type": "full_time",
                                        "company": {"id": 2, "name": "Example Co"},
                                    }],
                                }
                            }
                        },
                    },
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "429": {"$ref": "#/components/responses/RateLimited"},
                },
            }
        },
        "/api/vacancies/{vacancy_id}/": {"get": {"tags": ["Vacancies"], "summary": "Get public vacancy details", "security": [], "parameters": [{"$ref": "#/components/parameters/VacancyId"}], "responses": {"200": {"description": "Public vacancy and approved company fields", "content": {"application/json": {"schema": {"$ref": "#/components/schemas/VacancySourceAttribution"}}}}, "404": {"$ref": "#/components/responses/NotFound"}}}},
        "/api/candidate/profile/": {
            "get": {
                "tags": ["Candidate"],
                "summary": "Read own candidate profile",
                "security": [{"sessionCookie": []}],
                "responses": {
                    "200": {"description": "Private profile for the signed-in candidate"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                },
            },
            "patch": {
                "tags": ["Candidate"],
                "summary": "Partially update own candidate profile",
                "description": (
                    "Partially updates the authenticated, email-verified candidate's profile. "
                    "Omitted fields are preserved. Requires an authenticated candidate session "
                    "cookie and a valid X-CSRFToken header."
                ),
                "security": [{"sessionCookie": [], "csrfCookie": []}],
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "example": {"skills": ["Python"], "city": "Almaty"},
                        }
                    },
                },
                "responses": {
                    "200": {"description": "Updated private profile"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                },
            },
        },
        "/api/candidate/vacancies/{vacancy_id}/match/": {
            "post": {
                "tags": ["Candidate"],
                "summary": "Evaluate an advisory profile-skills or evidence-backed CV assessment",
                "description": (
                    "With an empty object, compares listed profile skills against the public vacancy without reading a CV. "
                    "With cv_document_id and consent=true, reads only the signed-in candidate's own PDF or DOCX, extracts "
                    "and redacts bounded text locally, then sends that text and public vacancy text to OpenAI for this "
                    "request. Original CV bytes and extracted text are not sent to the provider together; only extracted "
                    "text is sent. The response storage flag is disabled, but provider retention remains subject to its "
                    "applicable policy. InternRadar does not persist extracted text or assessment results. Returned "
                    "evidence quotes must be verbatim source excerpts; absent evidence is not proof of a missing skill. "
                    "This is advisory and not a hiring prediction. Provider failure and unreadable CVs return a clearly "
                    "labeled deterministic or insufficient-evidence result; vacancy browsing and applying remain available."
                ),
                "security": [{"sessionCookie": [], "csrfCookie": []}],
                "parameters": [{"$ref": "#/components/parameters/VacancyId"}],
                "requestBody": {
                    "required": False,
                    "description": (
                        "Send {} for the profile-skills-only comparison. CV analysis requires both the ID of a CV "
                        "owned by the signed-in candidate and explicit per-request consent."
                    ),
                    "content": {
                        "application/json": {
                            "schema": {
                                "oneOf": [
                                    {
                                        "type": "object",
                                        "maxProperties": 0,
                                        "additionalProperties": False,
                                    },
                                    {
                                        "type": "object",
                                        "properties": {
                                            "cv_document_id": {"type": "integer", "minimum": 1},
                                            "consent": {"type": "boolean", "const": True},
                                        },
                                        "required": ["cv_document_id", "consent"],
                                        "additionalProperties": False,
                                    },
                                ],
                            },
                            "examples": {
                                "profileSkillsOnly": {"value": {}},
                                "consentedCvAssessment": {"value": {"cv_document_id": 7, "consent": True}},
                            },
                        }
                    },
                },
                "responses": {
                    "200": {
                        "description": "Advisory skills comparison with AI or deterministic rule-based source",
                        "content": {
                            "application/json": {
                                "schema": {
                                    "type": "object",
                                    "required": [
                                        "match_level",
                                        "matched_skills",
                                        "skill_gaps",
                                        "explanation",
                                        "source",
                                        "notice",
                                    ],
                                    "properties": {
                                        "match_level": {
                                            "type": "string",
                                            "enum": ["strong", "moderate", "developing", "insufficient_data"],
                                        },
                                        "matched_skills": {
                                            "type": "array",
                                            "items": {"type": "string"},
                                        },
                                        "skill_gaps": {
                                            "type": "array",
                                            "items": {"type": "string"},
                                        },
                                        "explanation": {"type": "string"},
                                        "source": {
                                            "type": "string",
                                            "enum": ["ai", "rule_based"],
                                        },
                                        "notice": {"type": "string"},
                                        "assessment_mode": {
                                            "type": "string",
                                            "enum": ["profile_skills", "cv_evidence"],
                                        },
                                        "assessment_status": {
                                            "type": "string",
                                            "enum": ["complete", "provider_fallback", "insufficient_evidence"],
                                        },
                                        "evidence_items": {
                                            "type": "array",
                                            "items": {
                                                "type": "object",
                                                "required": [
                                                    "requirement", "priority", "status", "cv_evidence",
                                                    "vacancy_evidence", "note",
                                                ],
                                                "properties": {
                                                    "requirement": {"type": "string"},
                                                    "priority": {
                                                        "type": "string",
                                                        "enum": ["mandatory", "preferred", "unknown"],
                                                    },
                                                    "status": {
                                                        "type": "string",
                                                        "enum": ["matched", "gap", "uncertain"],
                                                    },
                                                    "cv_evidence": {"type": ["string", "null"]},
                                                    "vacancy_evidence": {"type": "string"},
                                                    "note": {"type": "string"},
                                                },
                                                "additionalProperties": False,
                                            },
                                        },
                                        "uncertainty_notes": {
                                            "type": "array",
                                            "items": {"type": "string"},
                                        },
                                    },
                                },
                                "example": {
                                    "match_level": "moderate",
                                    "matched_skills": ["Python"],
                                    "skill_gaps": ["Django"],
                                    "explanation": "Your listed skills match 1 of 2 requirements; 1 listed skill gaps remain.",
                                    "source": "rule_based",
                                    "notice": "This skills comparison is advisory and is not a hiring prediction.",
                                },
                            }
                        },
                    },
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                    "429": {"$ref": "#/components/responses/RateLimited"},
                    "503": {"description": "Private CV storage is unavailable; browsing and applying remain available."},
                },
            }
        },
        "/api/candidate/applications/": {"get": {"tags": ["Applications"], "summary": "List own applications", "security": [{"sessionCookie": []}], "parameters": [{"$ref": "#/components/parameters/Page"}, {"$ref": "#/components/parameters/PageSize"}], "responses": {"200": {"description": "Paginated applications, CV metadata, and status"}, "400": {"$ref": "#/components/responses/ValidationError"}, "401": {"$ref": "#/components/responses/Unauthenticated"}}}, "post": {"tags": ["Applications"], "summary": "Apply to a public vacancy", "description": "Imported vacancies are discovery-only. POST returns 400 with a vacancy_id error for these listings.", "security": [{"sessionCookie": []}, {"csrfCookie": []}], "requestBody": {"required": True, "content": {"application/json": {"example": {"vacancy_id": 7, "cv_document_id": 3, "portfolio_links": [], "supporting_document_ids": []}}}}, "responses": {"201": {"description": "Application created"}, "400": {"$ref": "#/components/responses/ValidationError"}, "401": {"$ref": "#/components/responses/Unauthenticated"}, "409": {"description": "Duplicate application"}}}},
        "/api/candidate/applications/{application_id}/": {"get": {"tags": ["Applications"], "summary": "Read own application and status history", "security": [{"sessionCookie": []}], "parameters": [{"name": "application_id", "in": "path", "required": True, "schema": {"type": "integer", "minimum": 1}}], "responses": {"200": {"description": "Application details and ordered history"}, "404": {"$ref": "#/components/responses/NotFound"}}}},
        "/api/candidate/documents/": {"get": {"tags": ["Candidate"], "summary": "List own document metadata", "security": [{"sessionCookie": []}], "responses": {"200": {"description": "Private document metadata; file bytes are not included"}}}, "post": {"tags": ["Candidate"], "summary": "Upload a private CV or supporting document", "security": [{"sessionCookie": []}, {"csrfCookie": []}], "responses": {"201": {"description": "Document metadata"}, "400": {"$ref": "#/components/responses/ValidationError"}}}},
        "/api/candidate/favorites/": {"get": {"tags": ["Candidate"], "summary": "List saved vacancies", "security": [{"sessionCookie": []}], "responses": {"200": {"description": "Own saved vacancies"}}}},
        "/api/candidate/saved-searches/": {"get": {"tags": ["Candidate"], "summary": "List own saved vacancy searches", "security": [{"sessionCookie": []}], "responses": {"200": {"description": "Own named criteria and reapplicable public search URL"}, "401": {"$ref": "#/components/responses/Unauthenticated"}}}, "post": {"tags": ["Candidate"], "summary": "Save public vacancy search criteria", "security": [{"sessionCookie": []}, {"csrfCookie": []}], "requestBody": {"required": True, "content": {"application/json": {"example": {"name": "Remote Python", "criteria": {"q": "python", "work_format": "remote", "skills": ["Python"]}}}}}, "responses": {"201": {"description": "Saved search"}, "400": {"$ref": "#/components/responses/ValidationError"}, "403": {"$ref": "#/components/responses/Forbidden"}}}},
        "/api/candidate/saved-searches/{saved_search_id}/": {"patch": {"tags": ["Candidate"], "summary": "Rename or update own saved criteria", "security": [{"sessionCookie": []}, {"csrfCookie": []}], "parameters": [{"name": "saved_search_id", "in": "path", "required": True, "schema": {"type": "integer", "minimum": 1}}], "requestBody": {"content": {"application/json": {"example": {"name": "Junior remote", "criteria": {"work_format": "remote"}}}}}, "responses": {"200": {"description": "Updated saved search"}, "400": {"$ref": "#/components/responses/ValidationError"}, "404": {"$ref": "#/components/responses/NotFound"}}}, "delete": {"tags": ["Candidate"], "summary": "Delete own saved search", "security": [{"sessionCookie": []}, {"csrfCookie": []}], "parameters": [{"name": "saved_search_id", "in": "path", "required": True, "schema": {"type": "integer", "minimum": 1}}], "responses": {"204": {"description": "Deleted"}, "404": {"$ref": "#/components/responses/NotFound"}}}},
        "/api/interviews/": {"get": {"tags": ["Interviews"], "summary": "List interviews visible to the signed-in candidate or employer", "security": [{"sessionCookie": []}], "parameters": [{"$ref": "#/components/parameters/Page"}, {"$ref": "#/components/parameters/PageSize"}, {"name": "start_after", "in": "query", "schema": {"type": "string", "format": "date-time"}}, {"name": "start_before", "in": "query", "schema": {"type": "string", "format": "date-time"}}], "responses": {"200": {"description": "Role-scoped interview list"}, "400": {"$ref": "#/components/responses/ValidationError"}, "403": {"$ref": "#/components/responses/Forbidden"}}}},
        "/api/employer/companies/{company_id}/vacancies/{vacancy_id}/": {
            "parameters": _VACANCY_IDS,
            "get": {
                "tags": ["Employer"],
                "summary": "Read a company vacancy",
                "security": [{"sessionCookie": []}],
                "responses": {
                    "200": {"description": "Company vacancy"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            },
            "patch": {
                **_vacancy_write("Edit a company vacancy"),
                "requestBody": {"content": {"application/json": {"example": {"title": "Junior developer"}}}},
            },
        },
        "/api/employer/companies/{company_id}/vacancies/{vacancy_id}/submit/": {
            "parameters": _VACANCY_IDS,
            "post": _vacancy_write("Submit a company vacancy for moderation"),
        },
        "/api/employer/companies/{company_id}/applications/": {"get": {"tags": ["Employer"], "summary": "List applications for an authorized company", "security": [{"sessionCookie": []}], "parameters": [{"$ref": "#/components/parameters/CompanyId"}, {"$ref": "#/components/parameters/Page"}, {"$ref": "#/components/parameters/PageSize"}], "responses": {"200": {"description": "Candidate application data visible to the company"}, "403": {"$ref": "#/components/responses/Forbidden"}}}},
        "/api/admin/vacancies/pending/": {"get": {"tags": ["Admin"], "summary": "List pending vacancies for administrators", "security": [{"sessionCookie": []}], "responses": {"200": {"description": "Paginated moderation queue"}, "403": {"$ref": "#/components/responses/Forbidden"}}}},
        "/api/admin/dashboard/summary/": {"get": {"tags": ["Admin"], "summary": "Read administrator dashboard counts", "security": [{"sessionCookie": []}], "responses": {"200": {"description": "Persisted user, employer, vacancy-state, and application-state counts"}, "403": {"$ref": "#/components/responses/Forbidden"}}}},
        "/api/admin/dashboard/users/": {"get": {"tags": ["Admin"], "summary": "List users for administrators", "security": [{"sessionCookie": []}], "parameters": [{"$ref": "#/components/parameters/Page"}, {"$ref": "#/components/parameters/PageSize"}], "responses": {"200": {"description": "Paginated minimal user records; candidate profile fields are excluded"}, "403": {"$ref": "#/components/responses/Forbidden"}}}},
        "/api/admin/dashboard/employers/": {"get": {"tags": ["Admin"], "summary": "List employer companies for administrators", "security": [{"sessionCookie": []}], "parameters": [{"$ref": "#/components/parameters/Page"}, {"$ref": "#/components/parameters/PageSize"}], "responses": {"200": {"description": "Paginated company and verification states"}, "403": {"$ref": "#/components/responses/Forbidden"}}}},
        "/api/admin/dashboard/vacancies/": {"get": {"tags": ["Admin"], "summary": "List vacancies and moderation states for administrators", "security": [{"sessionCookie": []}], "parameters": [{"$ref": "#/components/parameters/Page"}, {"$ref": "#/components/parameters/PageSize"}], "responses": {"200": {"description": "Paginated minimal vacancy and company summaries"}, "403": {"$ref": "#/components/responses/Forbidden"}}}},
    },
    "components": {
        "schemas": {
            "VacancySourceAttribution": {
                "type": "object",
                "description": "Additional fields for discovery-only ATS listings. Direct vacancies omit them.",
                "properties": {
                    "source_type": {"type": "string", "enum": ["ats", "employer", "curated"]},
                    "source_name": {"type": "string"},
                    "source_url": {"type": "string", "format": "uri"},
                    "last_fetched_at": {"type": "string", "format": "date-time"},
                    "application_delivery_verified": {"type": "boolean", "description": "False for all imported listings."},
                },
            },
        },
        "securitySchemes": {
            "sessionCookie": {"type": "apiKey", "in": "cookie", "name": "sessionid", "description": "Django session cookie issued by sign-in."},
            "csrfCookie": {"type": "apiKey", "in": "cookie", "name": "csrftoken", "description": "Send the matching value in the X-CSRFToken header for unsafe requests."},
        },
        "parameters": {
            "Page": {"name": "page", "in": "query", "schema": {"type": "integer", "minimum": 1, "default": 1}},
            "PageSize": {"name": "page_size", "in": "query", "schema": {"type": "integer", "minimum": 1, "maximum": 100, "default": 20}},
            "VacancyId": {"name": "vacancy_id", "in": "path", "required": True, "schema": {"type": "integer", "minimum": 1}},
            "CompanyId": {"name": "company_id", "in": "path", "required": True, "schema": {"type": "integer", "minimum": 1}},
        },
        "responses": {
            "ValidationError": {"description": "Invalid request. Field errors are returned as {field: [messages]} or {detail: message}.", "content": {"application/json": {"example": {"page_size": ["Ensure this value is between 1 and 100."]}}}},
            "Unauthenticated": {"description": "Authentication credentials were not provided."},
            "Forbidden": {"description": "The user lacks the required role or resource membership."},
            "NotFound": {"description": "The resource is unavailable or not visible to this user."},
            "RateLimited": {"description": "Request rate limit exceeded."},
        },
    },
}
