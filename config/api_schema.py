"""Maintained OpenAPI 3.1 contract for the InternRadar REST API."""

_SESSION_ONLY = [{"sessionCookie": []}]
_SESSION_AND_CSRF = [{"sessionCookie": [], "csrfCookie": []}]
_CSRF_ONLY = [{"csrfCookie": []}]


def _vacancy_write(summary):
    return {
        "tags": ["Employer"],
        "summary": summary,
        "security": _SESSION_AND_CSRF,
        "responses": {
            "200": {"description": "Updated vacancy"},
            "400": {"$ref": "#/components/responses/ValidationError"},
            "401": {"$ref": "#/components/responses/Unauthenticated"},
            "403": {"$ref": "#/components/responses/Forbidden"},
            "404": {"$ref": "#/components/responses/NotFound"},
            "409": {"description": "Imported listings are source-managed, or vacancy state prevents this operation."},
        },
    }


def _calendar_oauth_connect(provider_name):
    return {
        "tags": ["Calendar"],
        "summary": f"Start {provider_name} OAuth flow (Post-MVP deferred)",
        "description": (
            f"Historical post-MVP endpoint preserved from external calendar sync. "
            f"Redirects an authenticated candidate or employer to {provider_name} OAuth."
        ),
        "security": _SESSION_ONLY,
        "responses": {
            "302": {"description": f"Redirect to {provider_name} authorization page"},
            "401": {"$ref": "#/components/responses/Unauthenticated"},
            "403": {"$ref": "#/components/responses/Forbidden"},
            "503": {"description": f"{provider_name} connection is not configured."},
        },
    }


def _calendar_oauth_callback(provider_name):
    return {
        "tags": ["Calendar"],
        "summary": f"Complete {provider_name} OAuth callback (Post-MVP deferred)",
        "description": (
            f"Historical post-MVP endpoint. Validates OAuth state/code, stores encrypted tokens "
            f"server-side, queues interview sync, and redirects back to the browser app."
        ),
        "security": _SESSION_ONLY,
        "parameters": [
            {"name": "state", "in": "query", "schema": {"type": "string"}},
            {"name": "code", "in": "query", "schema": {"type": "string"}},
        ],
        "responses": {
            "302": {"description": "Redirect to browser client with calendar connection status query parameter"},
            "401": {"$ref": "#/components/responses/Unauthenticated"},
        },
    }


def _calendar_disconnect(provider_name):
    return {
        "tags": ["Calendar"],
        "summary": f"Disconnect {provider_name} sync (Post-MVP deferred)",
        "security": _SESSION_AND_CSRF,
        "responses": {
            "204": {"description": "Disconnected"},
            "401": {"$ref": "#/components/responses/Unauthenticated"},
            "403": {"$ref": "#/components/responses/Forbidden"},
            "404": {"$ref": "#/components/responses/NotFound"},
            "503": {"description": f"Could not revoke {provider_name} connection; retry disconnect."},
        },
    }


def _calendar_retry(provider_name):
    return {
        "tags": ["Calendar"],
        "summary": f"Queue retry of {provider_name} interview sync (Post-MVP deferred)",
        "security": _SESSION_AND_CSRF,
        "responses": {
            "202": {
                "description": "Retry tasks queued",
                "content": {"application/json": {"example": {"queued": 1}}},
            },
            "401": {"$ref": "#/components/responses/Unauthenticated"},
            "403": {"$ref": "#/components/responses/Forbidden"},
        },
    }


_COMPANY_PARAM = [{"$ref": "#/components/parameters/CompanyId"}]
_VACANCY_IDS = [
    {"$ref": "#/components/parameters/CompanyId"},
    {"$ref": "#/components/parameters/VacancyId"},
]
_COMPANY_APP_IDS = [
    {"$ref": "#/components/parameters/CompanyId"},
    {"$ref": "#/components/parameters/ApplicationId"},
]
_COMPANY_INTERVIEW_IDS = [
    {"$ref": "#/components/parameters/CompanyId"},
    {"$ref": "#/components/parameters/InterviewId"},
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
        {"name": "Auth"},
        {"name": "Companies"},
        {"name": "Vacancies"},
        {"name": "Applications"},
        {"name": "Candidate"},
        {"name": "Employer"},
        {"name": "Interviews"},
        {"name": "Notifications"},
        {"name": "Admin"},
        {"name": "Calendar"},
    ],
    "paths": {
        "/api/openapi.json": {
            "get": {
                "tags": ["Auth"],
                "summary": "Retrieve the OpenAPI 3.1 contract document",
                "security": [],
                "responses": {
                    "200": {
                        "description": "OpenAPI 3.1 JSON schema document",
                        "content": {"application/json": {"schema": {"type": "object"}}},
                    },
                },
            }
        },
        "/api/health/": {
            "get": {
                "tags": ["Auth"],
                "summary": "Health check",
                "security": [],
                "responses": {
                    "200": {
                        "description": "API is ready",
                        "content": {"application/json": {"example": {"status": "ok"}}},
                    }
                },
            }
        },
        "/api/auth/csrf/": {
            "get": {
                "tags": ["Auth"],
                "summary": "Issue CSRF cookie and token",
                "security": [],
                "responses": {
                    "200": {
                        "description": "CSRF token",
                        "content": {"application/json": {"example": {"csrfToken": "token"}}},
                    }
                },
            }
        },
        "/api/auth/register/": {
            "post": {
                "tags": ["Auth"],
                "summary": "Register candidate or employer",
                "security": _CSRF_ONLY,
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "example": {
                                "email": "person@example.test",
                                "password": "strong password",
                                "role": "candidate",
                            }
                        }
                    },
                },
                "responses": {
                    "202": {
                        "description": "Request accepted; the response does not disclose whether the address was registered",
                        "content": {
                            "application/json": {
                                "example": {
                                    "detail": "If this email address can be registered, check your inbox for next steps."
                                }
                            }
                        },
                    },
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "429": {"$ref": "#/components/responses/RateLimited"},
                    "503": {"description": "Verification email provider is not configured; no account was created"},
                },
            }
        },
        "/api/auth/sign-in/": {
            "post": {
                "tags": ["Auth"],
                "summary": "Create an authenticated session",
                "security": _CSRF_ONLY,
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "example": {
                                "email": "person@example.test",
                                "password": "strong password",
                            }
                        }
                    },
                },
                "responses": {
                    "200": {
                        "description": "Signed in",
                        "content": {
                            "application/json": {
                                "example": {
                                    "user": {
                                        "id": 1,
                                        "email": "person@example.test",
                                        "role": "candidate",
                                    }
                                }
                            }
                        },
                    },
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "429": {"$ref": "#/components/responses/RateLimited"},
                },
            }
        },
        "/api/auth/me/": {
            "get": {
                "tags": ["Auth"],
                "summary": "Get current session",
                "security": [],
                "responses": {
                    "200": {
                        "description": "Session state",
                        "content": {
                            "application/json": {
                                "example": {"authenticated": False, "user": None}
                            }
                        },
                    }
                },
            }
        },
        "/api/auth/sign-out/": {
            "post": {
                "tags": ["Auth"],
                "summary": "End current session",
                "security": _CSRF_ONLY,
                "responses": {
                    "200": {
                        "description": "Signed out",
                        "content": {"application/json": {"example": {"authenticated": False}}},
                    }
                },
            }
        },
        "/api/auth/verification/request/": {
            "post": {
                "tags": ["Auth"],
                "summary": "Request email verification message",
                "security": _CSRF_ONLY,
                "requestBody": {
                    "content": {"application/json": {"example": {"email": "person@example.test"}}}
                },
                "responses": {
                    "200": {"description": "Generic response that does not disclose account existence"},
                    "429": {"$ref": "#/components/responses/RateLimited"},
                    "503": {"description": "Verification email provider is not configured"},
                },
            }
        },
        "/api/auth/verification/confirm/": {
            "post": {
                "tags": ["Auth"],
                "summary": "Consume email verification token",
                "security": _CSRF_ONLY,
                "requestBody": {
                    "required": True,
                    "content": {"application/json": {"example": {"token": "one-time-token"}}},
                },
                "responses": {
                    "200": {"description": "Email verified"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                },
            }
        },
        "/api/auth/password-reset/request/": {
            "post": {
                "tags": ["Auth"],
                "summary": "Request password reset message",
                "security": _CSRF_ONLY,
                "requestBody": {
                    "content": {"application/json": {"example": {"email": "person@example.test"}}}
                },
                "responses": {
                    "200": {"description": "Generic response that does not disclose account existence"},
                    "429": {"$ref": "#/components/responses/RateLimited"},
                    "503": {"description": "Password reset email provider is not configured"},
                },
            }
        },
        "/api/auth/password-reset/confirm/": {
            "post": {
                "tags": ["Auth"],
                "summary": "Set password with a reset token",
                "security": _CSRF_ONLY,
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "example": {
                                "token": "one-time-token",
                                "password": "new strong password",
                            }
                        }
                    },
                },
                "responses": {
                    "200": {"description": "Password reset"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                },
            }
        },
        "/api/companies/": {
            "get": {
                "tags": ["Companies"],
                "summary": "List approved public company profiles",
                "security": [],
                "responses": {
                    "200": {
                        "description": "Approved company profiles ordered by name",
                        "content": {
                            "application/json": {
                                "example": [
                                    {
                                        "id": 2,
                                        "name": "Example Co",
                                        "description": "Software engineering team",
                                        "website": "https://example.test",
                                        "size": "51-200",
                                        "headquarters_city": "Almaty",
                                        "headquarters_country": "Kazakhstan",
                                        "locations": [],
                                    }
                                ]
                            }
                        },
                    }
                },
            }
        },
        "/api/companies/{company_id}/": {
            "get": {
                "tags": ["Companies"],
                "summary": "Read an approved public company profile",
                "security": [],
                "parameters": _COMPANY_PARAM,
                "responses": {
                    "200": {"description": "Public company profile fields"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            }
        },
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
                                "schema": {
                                    "type": "object",
                                    "properties": {
                                        "jooble_available": {
                                            "type": "boolean",
                                            "description": "Present when live Jooble Kazakhstan search is available.",
                                        },
                                        "results": {
                                            "type": "array",
                                            "items": {
                                                "$ref": "#/components/schemas/VacancySourceAttribution"
                                            },
                                        }
                                    },
                                },
                                "example": {
                                    "count": 1,
                                    "page": 1,
                                    "page_size": 20,
                                    "next": None,
                                    "previous": None,
                                    "results": [
                                        {
                                            "id": 7,
                                            "title": "Junior developer",
                                            "opportunity_type": "junior",
                                            "work_format": "on_site",
                                            "employment_type": "full_time",
                                            "company": {"id": 2, "name": "Example Co"},
                                        }
                                    ],
                                },
                            }
                        },
                    },
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "429": {"$ref": "#/components/responses/RateLimited"},
                },
            }
        },
        "/api/vacancies/jooble/": {
            "get": {
                "tags": ["Vacancies"],
                "summary": "Search live Jooble Kazakhstan discovery listings",
                "security": [],
                "parameters": [
                    {"name": "q", "in": "query", "schema": {"type": "string", "maxLength": 100}},
                    {"name": "country", "in": "query", "schema": {"type": "string", "maxLength": 120}},
                    {"name": "city", "in": "query", "schema": {"type": "string", "maxLength": 120}},
                    {"name": "opportunity_type", "in": "query", "schema": {"type": "string", "enum": ["internship", "trainee", "junior"]}},
                ],
                "responses": {
                    "200": {
                        "description": "Filtered metadata from the first Jooble result page. Applications take place on the source site.",
                        "content": {"application/json": {"schema": {
                            "type": "object",
                            "required": ["results"],
                            "properties": {"results": {"type": "array", "items": {
                                "$ref": "#/components/schemas/JoobleVacancy",
                            }}},
                        }}},
                    },
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                    "429": {"$ref": "#/components/responses/RateLimited"},
                    "503": {"description": "Jooble or the request budget is unavailable"},
                },
            },
        },
        "/api/vacancies/{vacancy_id}/": {
            "get": {
                "tags": ["Vacancies"],
                "summary": "Get public vacancy details",
                "security": [],
                "parameters": [{"$ref": "#/components/parameters/VacancyId"}],
                "responses": {
                    "200": {
                        "description": "Public vacancy and approved company fields",
                        "content": {
                            "application/json": {
                                "schema": {"$ref": "#/components/schemas/VacancySourceAttribution"}
                            }
                        },
                    },
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            }
        },
        "/api/candidate/profile/": {
            "get": {
                "tags": ["Candidate"],
                "summary": "Read own candidate profile",
                "security": _SESSION_ONLY,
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
                "security": _SESSION_AND_CSRF,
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
                "security": _SESSION_AND_CSRF,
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
        "/api/candidate/skill-gaps/": {
            "post": {
                "tags": ["Candidate"],
                "summary": "Rank CV skill gaps by active public vacancies they appear in",
                "description": (
                    "Requires a CV document owned by the signed-in candidate and explicit per-request consent. "
                    "The API extracts and redacts bounded text locally, compares exact skill phrases against "
                    "requirements on currently public active vacancies, and returns real database counts with "
                    "free learning links. It does not call an AI provider or persist CV text or results. A missing "
                    "phrase is not proof the candidate lacks that skill; counts can change as vacancies change. "
                    "Set include_vacancies to return up to 10 public vacancies with structured requirements, "
                    "ordered by the fraction of distinct skills with supporting CV excerpts, then ID. "
                    "Ambiguous mentions are unscored. Percentages are rounded for display."
                ),
                "security": _SESSION_AND_CSRF,
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "schema": {
                                "type": "object",
                                "required": ["cv_document_id", "consent"],
                                "properties": {
                                    "cv_document_id": {"type": "integer", "minimum": 1},
                                    "consent": {"type": "boolean", "const": True},
                                    "include_vacancies": {"type": "boolean", "default": False},
                                },
                                "additionalProperties": False,
                            },
                            "example": {"cv_document_id": 7, "consent": True},
                        }
                    },
                },
                "responses": {
                    "200": {
                        "description": "Current CV skill gaps ranked by the number of active public vacancies",
                        "content": {
                            "application/json": {
                                "schema": {"$ref": "#/components/schemas/SkillGapResponse"},
                                "example": {
                                    "assessment_status": "complete",
                                    "missing_skills": [{
                                        "skill": "Django",
                                        "active_vacancies_unlocked": 4,
                                        "resources": [{
                                            "title": "Django getting started tutorial",
                                            "url": "https://docs.djangoproject.com/en/stable/intro/tutorial01/",
                                            "free": True,
                                        }],
                                    }],
                                    "active_vacancy_count": 12,
                                    "uncertainty": "A missing phrase does not prove a skill is absent.",
                                    "cv_notes": [],
                                }
                            }
                        },
                    },
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                    "429": {"$ref": "#/components/responses/RateLimited"},
                    "503": {"description": "Private CV storage is unavailable."},
                },
            }
        },
        "/api/candidate/applications/": {
            "get": {
                "tags": ["Applications"],
                "summary": "List own applications",
                "security": _SESSION_ONLY,
                "parameters": [
                    {"$ref": "#/components/parameters/Page"},
                    {"$ref": "#/components/parameters/PageSize"},
                ],
                "responses": {
                    "200": {"description": "Paginated applications, CV metadata, and status"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                },
            },
            "post": {
                "tags": ["Applications"],
                "summary": "Apply to a public vacancy",
                "description": "Imported vacancies are discovery-only and synthetic demo vacancies are assessment-only. POST returns 400 with a vacancy_id error for these listings.",
                "security": _SESSION_AND_CSRF,
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "example": {
                                "vacancy_id": 7,
                                "cv_document_id": 3,
                                "portfolio_links": [],
                                "supporting_document_ids": [],
                            }
                        }
                    },
                },
                "responses": {
                    "201": {"description": "Application created"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "409": {"description": "Duplicate application"},
                },
            },
        },
        "/api/candidate/applications/{application_id}/": {
            "get": {
                "tags": ["Applications"],
                "summary": "Read own application and status history",
                "security": _SESSION_ONLY,
                "parameters": [{"$ref": "#/components/parameters/ApplicationId"}],
                "responses": {
                    "200": {"description": "Application details and ordered history"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            }
        },
        "/api/candidate/documents/": {
            "get": {
                "tags": ["Candidate"],
                "summary": "List own document metadata",
                "security": _SESSION_ONLY,
                "responses": {
                    "200": {"description": "Private document metadata; file bytes are not included"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                },
            },
            "post": {
                "tags": ["Candidate"],
                "summary": "Upload a private CV or supporting document",
                "security": _SESSION_AND_CSRF,
                "requestBody": {
                    "required": True,
                    "content": {
                        "multipart/form-data": {
                            "schema": {
                                "type": "object",
                                "required": ["file"],
                                "properties": {
                                    "file": {"type": "string", "format": "binary"}
                                },
                            }
                        }
                    },
                },
                "responses": {
                    "201": {"description": "Document metadata"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "503": {"description": "Document storage is unavailable."},
                },
            },
        },
        "/api/candidate/documents/{document_id}/": {
            "parameters": [{"$ref": "#/components/parameters/DocumentId"}],
            "get": {
                "tags": ["Candidate"],
                "summary": "Stream own private CV or supporting document",
                "security": _SESSION_ONLY,
                "responses": {
                    "200": {
                        "description": "Private PDF or DOCX file stream (Cache-Control: private, no-store)",
                        "content": {
                            "application/pdf": {"schema": {"type": "string", "format": "binary"}},
                            "application/vnd.openxmlformats-officedocument.wordprocessingml.document": {
                                "schema": {"type": "string", "format": "binary"}
                            },
                        },
                    },
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                    "503": {"description": "Document storage is unavailable."},
                },
            },
            "delete": {
                "tags": ["Candidate"],
                "summary": "Delete an unattached private document",
                "security": _SESSION_AND_CSRF,
                "responses": {
                    "204": {"description": "Deleted"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                    "409": {"description": "Document is attached to an application and cannot be removed."},
                    "503": {"description": "Document storage is unavailable."},
                },
            },
        },
        "/api/candidate/favorites/": {
            "get": {
                "tags": ["Candidate"],
                "summary": "List saved vacancies",
                "security": _SESSION_ONLY,
                "responses": {
                    "200": {"description": "Own saved public vacancies"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                },
            },
            "post": {
                "tags": ["Candidate"],
                "summary": "Save a public vacancy to favorites",
                "security": _SESSION_AND_CSRF,
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "schema": {
                                "type": "object",
                                "required": ["vacancy_id"],
                                "properties": {
                                    "vacancy_id": {"type": "integer", "minimum": 1}
                                },
                            },
                            "example": {"vacancy_id": 7},
                        }
                    },
                },
                "responses": {
                    "200": {"description": "Vacancy was already saved"},
                    "201": {"description": "Vacancy saved"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            },
        },
        "/api/candidate/favorites/{vacancy_id}/": {
            "delete": {
                "tags": ["Candidate"],
                "summary": "Remove a saved vacancy from favorites",
                "security": _SESSION_AND_CSRF,
                "parameters": [{"$ref": "#/components/parameters/VacancyId"}],
                "responses": {
                    "204": {"description": "Removed from favorites"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            }
        },
        "/api/candidate/saved-searches/": {
            "get": {
                "tags": ["Candidate"],
                "summary": "List own saved vacancy searches",
                "security": _SESSION_ONLY,
                "responses": {
                    "200": {"description": "Own named criteria and reapplicable public search URL"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                },
            },
            "post": {
                "tags": ["Candidate"],
                "summary": "Save public vacancy search criteria",
                "security": _SESSION_AND_CSRF,
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "example": {
                                "name": "Remote Python",
                                "criteria": {
                                    "q": "python",
                                    "work_format": "remote",
                                    "skills": ["Python"],
                                },
                            }
                        }
                    },
                },
                "responses": {
                    "201": {"description": "Saved search"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                },
            },
        },
        "/api/candidate/saved-searches/{saved_search_id}/": {
            "parameters": [{"$ref": "#/components/parameters/SavedSearchId"}],
            "patch": {
                "tags": ["Candidate"],
                "summary": "Rename or update own saved criteria",
                "security": _SESSION_AND_CSRF,
                "requestBody": {
                    "content": {
                        "application/json": {
                            "example": {
                                "name": "Junior remote",
                                "criteria": {"work_format": "remote"},
                            }
                        }
                    }
                },
                "responses": {
                    "200": {"description": "Updated saved search"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            },
            "delete": {
                "tags": ["Candidate"],
                "summary": "Delete own saved search",
                "security": _SESSION_AND_CSRF,
                "responses": {
                    "204": {"description": "Deleted"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            },
        },
        "/api/notifications/": {
            "get": {
                "tags": ["Notifications"],
                "summary": "List recipient-scoped notifications",
                "security": _SESSION_ONLY,
                "parameters": [
                    {"$ref": "#/components/parameters/Page"},
                    {"$ref": "#/components/parameters/PageSize"},
                    {
                        "name": "unread_only",
                        "in": "query",
                        "schema": {"type": "string", "enum": ["true", "false"]},
                    },
                ],
                "responses": {
                    "200": {
                        "description": "Paginated recipient-scoped notifications",
                        "content": {
                            "application/json": {
                                "schema": {
                                    "type": "object",
                                    "properties": {
                                        "results": {
                                            "type": "array",
                                            "items": {"$ref": "#/components/schemas/NotificationItem"},
                                        }
                                    },
                                }
                            }
                        },
                    },
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                },
            }
        },
        "/api/notifications/{notification_id}/": {
            "patch": {
                "tags": ["Notifications"],
                "summary": "Update read state of own notification",
                "security": _SESSION_AND_CSRF,
                "parameters": [{"$ref": "#/components/parameters/NotificationId"}],
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "schema": {
                                "type": "object",
                                "required": ["is_read"],
                                "properties": {"is_read": {"type": "boolean"}},
                            },
                            "example": {"is_read": True},
                        }
                    },
                },
                "responses": {
                    "200": {
                        "description": "Updated notification",
                        "content": {
                            "application/json": {
                                "schema": {"$ref": "#/components/schemas/NotificationItem"}
                            }
                        },
                    },
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            }
        },
        "/api/interviews/": {
            "get": {
                "tags": ["Interviews"],
                "summary": "List interviews visible to the signed-in candidate or employer",
                "security": _SESSION_ONLY,
                "parameters": [
                    {"$ref": "#/components/parameters/Page"},
                    {"$ref": "#/components/parameters/PageSize"},
                    {"name": "application_id", "in": "query", "schema": {"type": "integer", "minimum": 1}},
                    {"name": "start_after", "in": "query", "schema": {"type": "string", "format": "date-time"}},
                    {"name": "start_before", "in": "query", "schema": {"type": "string", "format": "date-time"}},
                ],
                "responses": {
                    "200": {"description": "Role-scoped interview list"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                },
            }
        },
        "/api/interviews/{interview_id}/": {
            "get": {
                "tags": ["Interviews"],
                "summary": "Read an interview visible to the signed-in candidate or employer",
                "security": _SESSION_ONLY,
                "parameters": [{"$ref": "#/components/parameters/InterviewId"}],
                "responses": {
                    "200": {"description": "Interview details"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            }
        },
        "/api/interviews/{interview_id}/respond/": {
            "post": {
                "tags": ["Interviews"],
                "summary": "Accept or decline a pending interview invitation",
                "security": _SESSION_AND_CSRF,
                "parameters": [{"$ref": "#/components/parameters/InterviewId"}],
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "schema": {
                                "type": "object",
                                "required": ["response_status"],
                                "properties": {
                                    "response_status": {
                                        "type": "string",
                                        "enum": ["accepted", "declined"],
                                    }
                                },
                            },
                            "example": {"response_status": "accepted"},
                        }
                    },
                },
                "responses": {
                    "200": {"description": "Updated interview response"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                    "409": {"description": "Interview is cancelled or already answered."},
                },
            }
        },
        "/api/employer/companies/": {
            "get": {
                "tags": ["Employer"],
                "summary": "List companies with an active employer membership",
                "security": _SESSION_ONLY,
                "responses": {
                    "200": {"description": "Employer company profiles with membership and verification status"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                },
            },
            "post": {
                "tags": ["Employer"],
                "summary": "Create a new employer company profile",
                "security": _SESSION_AND_CSRF,
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "example": {
                                "name": "Example Co",
                                "headquarters_city": "Almaty",
                                "headquarters_country": "Kazakhstan",
                                "website": "https://example.test",
                                "size": "11-50",
                            }
                        }
                    },
                },
                "responses": {
                    "201": {"description": "Created company profile with OWNER membership"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                },
            },
        },
        "/api/employer/companies/{company_id}/": {
            "parameters": _COMPANY_PARAM,
            "get": {
                "tags": ["Employer"],
                "summary": "Read an employer company profile",
                "security": _SESSION_ONLY,
                "responses": {
                    "200": {"description": "Company profile and membership state"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            },
            "patch": {
                "tags": ["Employer"],
                "summary": "Update an employer company profile (OWNER or ADMIN)",
                "security": _SESSION_AND_CSRF,
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "example": {"description": "Updated engineering team overview"}
                        }
                    },
                },
                "responses": {
                    "200": {"description": "Updated company profile"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            },
        },
        "/api/employer/companies/{company_id}/memberships/": {
            "parameters": _COMPANY_PARAM,
            "get": {
                "tags": ["Employer"],
                "summary": "List company team memberships (OWNER or ADMIN)",
                "security": _SESSION_ONLY,
                "responses": {
                    "200": {"description": "Company memberships"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            },
            "post": {
                "tags": ["Employer"],
                "summary": "Add or update a company team membership (OWNER or ADMIN)",
                "security": _SESSION_AND_CSRF,
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "example": {"email": "recruiter@example.test", "role": "recruiter"}
                        }
                    },
                },
                "responses": {
                    "200": {"description": "Updated existing membership"},
                    "201": {"description": "Created membership"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                    "409": {"description": "A company must keep at least one active OWNER."},
                },
            },
        },
        "/api/employer/companies/{company_id}/memberships/{membership_id}/": {
            "delete": {
                "tags": ["Employer"],
                "summary": "Deactivate a company team membership (OWNER or ADMIN)",
                "security": _SESSION_AND_CSRF,
                "parameters": [
                    {"$ref": "#/components/parameters/CompanyId"},
                    {"$ref": "#/components/parameters/MembershipId"},
                ],
                "responses": {
                    "204": {"description": "Membership deactivated"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                    "409": {"description": "A company must keep at least one active OWNER."},
                },
            }
        },
        "/api/employer/companies/{company_id}/verification/": {
            "post": {
                "tags": ["Employer"],
                "summary": "Submit company domain or work-email verification evidence (OWNER or ADMIN)",
                "security": _SESSION_AND_CSRF,
                "parameters": _COMPANY_PARAM,
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "example": {"domain": "example.test"}
                        }
                    },
                },
                "responses": {
                    "201": {"description": "Verification evidence submitted"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                    "409": {"description": "Verification is already pending or company state disallows submission."},
                },
            }
        },
        "/api/employer/companies/{company_id}/vacancies/": {
            "parameters": _COMPANY_PARAM,
            "get": {
                "tags": ["Employer"],
                "summary": "List vacancies for an authorized company",
                "security": _SESSION_ONLY,
                "responses": {
                    "200": {"description": "Company vacancies ordered by most recently updated"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            },
            "post": {
                "tags": ["Employer"],
                "summary": "Create a draft vacancy for a verified, approved company",
                "security": _SESSION_AND_CSRF,
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "example": {
                                "title": "Junior developer",
                                "description": "Build REST APIs with senior mentors.",
                                "opportunity_type": "internship",
                                "work_format": "hybrid",
                                "employment_type": "full_time",
                                "required_skills": ["Python", "Django"],
                            }
                        }
                    },
                },
                "responses": {
                    "201": {"description": "Draft vacancy created"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            },
        },
        "/api/employer/companies/{company_id}/vacancies/{vacancy_id}/": {
            "parameters": _VACANCY_IDS,
            "get": {
                "tags": ["Employer"],
                "summary": "Read a company vacancy",
                "security": _SESSION_ONLY,
                "responses": {
                    "200": {"description": "Company vacancy"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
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
        "/api/employer/companies/{company_id}/applications/": {
            "get": {
                "tags": ["Employer"],
                "summary": "List applications for an authorized company",
                "security": _SESSION_ONLY,
                "parameters": [
                    {"$ref": "#/components/parameters/CompanyId"},
                    {"$ref": "#/components/parameters/Page"},
                    {"$ref": "#/components/parameters/PageSize"},
                    {
                        "name": "status",
                        "in": "query",
                        "schema": {"$ref": "#/components/schemas/ApplicationStatus"},
                    },
                    {
                        "name": "vacancy_id",
                        "in": "query",
                        "schema": {"type": "integer", "minimum": 1},
                    },
                ],
                "responses": {
                    "200": {"description": "Candidate application data visible to the company"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            }
        },
        "/api/employer/companies/{company_id}/applications/{application_id}/cv/": {
            "get": {
                "tags": ["Employer"],
                "summary": "Stream the private CV attached to a company application",
                "security": _SESSION_ONLY,
                "parameters": _COMPANY_APP_IDS,
                "responses": {
                    "200": {
                        "description": "Authorized CV file stream (Cache-Control: private, no-store)",
                        "content": {
                            "application/pdf": {"schema": {"type": "string", "format": "binary"}},
                            "application/vnd.openxmlformats-officedocument.wordprocessingml.document": {
                                "schema": {"type": "string", "format": "binary"}
                            },
                        },
                    },
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                    "503": {"description": "Document storage is unavailable."},
                },
            }
        },
        "/api/employer/companies/{company_id}/applications/{application_id}/status/": {
            "post": {
                "tags": ["Employer"],
                "summary": "Transition a company application to the next review status",
                "security": _SESSION_AND_CSRF,
                "parameters": _COMPANY_APP_IDS,
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "schema": {
                                "type": "object",
                                "required": ["status"],
                                "properties": {
                                    "status": {"$ref": "#/components/schemas/ApplicationStatus"}
                                },
                            },
                            "example": {"status": "under_review"},
                        }
                    },
                },
                "responses": {
                    "200": {"description": "Updated application status and recorded status event"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            }
        },
        "/api/employer/companies/{company_id}/applications/{application_id}/interviews/": {
            "post": {
                "tags": ["Interviews", "Employer"],
                "summary": "Schedule an interview invitation for a company application",
                "security": _SESSION_AND_CSRF,
                "parameters": _COMPANY_APP_IDS,
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "example": {
                                "start_at": "2027-01-10T21:00:00Z",
                                "end_at": "2027-01-10T21:45:00Z",
                                "timezone_name": "Asia/Almaty",
                                "meeting_url": "https://meet.example.test/room-1",
                            }
                        }
                    },
                },
                "responses": {
                    "201": {"description": "Interview invitation created"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                    "409": {"description": "Closed applications cannot receive interview invitations."},
                },
            }
        },
        "/api/employer/companies/{company_id}/interviews/{interview_id}/": {
            "patch": {
                "tags": ["Interviews", "Employer"],
                "summary": "Reschedule or update a company interview invitation",
                "security": _SESSION_AND_CSRF,
                "parameters": _COMPANY_INTERVIEW_IDS,
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "example": {"notes": "Updated technical panel details"}
                        }
                    },
                },
                "responses": {
                    "200": {"description": "Updated interview"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                    "409": {"description": "Cancelled interviews cannot be changed."},
                },
            }
        },
        "/api/employer/companies/{company_id}/interviews/{interview_id}/cancel/": {
            "post": {
                "tags": ["Interviews", "Employer"],
                "summary": "Cancel a company interview invitation",
                "security": _SESSION_AND_CSRF,
                "parameters": _COMPANY_INTERVIEW_IDS,
                "requestBody": {
                    "required": False,
                    "content": {"application/json": {"example": {}}},
                },
                "responses": {
                    "200": {"description": "Cancelled interview"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            }
        },
        "/api/employer/companies/{company_id}/candidates/{user_id}/profile/": {
            "get": {
                "tags": ["Employer"],
                "summary": "Read employer-visible sections of an opted-in candidate profile",
                "security": _SESSION_ONLY,
                "parameters": [
                    {"$ref": "#/components/parameters/CompanyId"},
                    {"$ref": "#/components/parameters/UserId"},
                ],
                "responses": {
                    "200": {"description": "Opt-in candidate profile sections allowed for employers"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            }
        },
        "/api/admin/employer-verifications/": {
            "get": {
                "tags": ["Admin"],
                "summary": "List pending employer verification submissions",
                "security": _SESSION_ONLY,
                "responses": {
                    "200": {"description": "Pending employer verification queue"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                },
            }
        },
        "/api/admin/employer-verifications/{company_id}/approve/": {
            "post": {
                "tags": ["Admin"],
                "summary": "Approve a pending employer verification submission",
                "security": _SESSION_AND_CSRF,
                "parameters": _COMPANY_PARAM,
                "requestBody": {
                    "required": False,
                    "content": {"application/json": {"example": {}}},
                },
                "responses": {
                    "200": {"description": "Employer verified and approved"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                    "409": {"description": "Only pending company verification requests can be decided."},
                },
            }
        },
        "/api/admin/employer-verifications/{company_id}/reject/": {
            "post": {
                "tags": ["Admin"],
                "summary": "Reject a pending employer verification submission with a required reason",
                "security": _SESSION_AND_CSRF,
                "parameters": _COMPANY_PARAM,
                "requestBody": {
                    "required": True,
                    "content": {
                        "application/json": {
                            "schema": {
                                "type": "object",
                                "required": ["reason"],
                                "properties": {"reason": {"type": "string", "minLength": 1}},
                            },
                            "example": {"reason": "Domain ownership could not be verified."},
                        }
                    },
                },
                "responses": {
                    "200": {"description": "Employer verification rejected"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                    "409": {"description": "Only pending company verification requests can be decided."},
                },
            }
        },
        "/api/admin/vacancies/pending/": {
            "get": {
                "tags": ["Admin"],
                "summary": "List pending vacancies for administrators",
                "security": _SESSION_ONLY,
                "responses": {
                    "200": {"description": "Pending vacancy moderation queue"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                },
            }
        },
        "/api/admin/vacancies/{vacancy_id}/": {
            "get": {
                "tags": ["Admin"],
                "summary": "Inspect a vacancy and its moderation history",
                "security": _SESSION_ONLY,
                "parameters": [{"$ref": "#/components/parameters/VacancyId"}],
                "responses": {
                    "200": {"description": "Vacancy details and moderation history"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                },
            }
        },
        "/api/admin/vacancies/{vacancy_id}/approve/": {
            "post": {
                "tags": ["Admin"],
                "summary": "Approve and publish a pending vacancy",
                "security": _SESSION_AND_CSRF,
                "parameters": [{"$ref": "#/components/parameters/VacancyId"}],
                "requestBody": {
                    "required": False,
                    "content": {"application/json": {"example": {}}},
                },
                "responses": {
                    "200": {"description": "Vacancy approved"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                    "409": {"description": "Only pending vacancies can be moderated."},
                },
            }
        },
        "/api/admin/vacancies/{vacancy_id}/reject/": {
            "post": {
                "tags": ["Admin"],
                "summary": "Reject a pending vacancy with optional moderation feedback",
                "security": _SESSION_AND_CSRF,
                "parameters": [{"$ref": "#/components/parameters/VacancyId"}],
                "requestBody": {
                    "required": False,
                    "content": {
                        "application/json": {
                            "schema": {
                                "type": "object",
                                "properties": {"reason": {"type": "string"}},
                            },
                            "example": {"reason": "Clarify internship duration and mentoring plan."},
                        }
                    },
                },
                "responses": {
                    "200": {"description": "Vacancy rejected"},
                    "400": {"$ref": "#/components/responses/ValidationError"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                    "404": {"$ref": "#/components/responses/NotFound"},
                    "409": {"description": "Only pending vacancies can be moderated."},
                },
            }
        },
        "/api/admin/dashboard/summary/": {
            "get": {
                "tags": ["Admin"],
                "summary": "Read administrator dashboard counts",
                "security": _SESSION_ONLY,
                "responses": {
                    "200": {"description": "Persisted user, employer, vacancy-state, and application-state counts"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                },
            }
        },
        "/api/admin/dashboard/users/": {
            "get": {
                "tags": ["Admin"],
                "summary": "List users for administrators",
                "security": _SESSION_ONLY,
                "parameters": [
                    {"$ref": "#/components/parameters/Page"},
                    {"$ref": "#/components/parameters/PageSize"},
                ],
                "responses": {
                    "200": {"description": "Paginated minimal user records; candidate profile fields are excluded"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                },
            }
        },
        "/api/admin/dashboard/employers/": {
            "get": {
                "tags": ["Admin"],
                "summary": "List employer companies for administrators",
                "security": _SESSION_ONLY,
                "parameters": [
                    {"$ref": "#/components/parameters/Page"},
                    {"$ref": "#/components/parameters/PageSize"},
                ],
                "responses": {
                    "200": {"description": "Paginated company and verification states"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                },
            }
        },
        "/api/admin/dashboard/vacancies/": {
            "get": {
                "tags": ["Admin"],
                "summary": "List vacancies and moderation states for administrators",
                "security": _SESSION_ONLY,
                "parameters": [
                    {"$ref": "#/components/parameters/Page"},
                    {"$ref": "#/components/parameters/PageSize"},
                ],
                "responses": {
                    "200": {"description": "Paginated minimal vacancy and company summaries"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                },
            }
        },
        "/api/calendar/connections/": {
            "get": {
                "tags": ["Calendar"],
                "summary": "List external calendar sync connections (Post-MVP deferred)",
                "security": _SESSION_ONLY,
                "responses": {
                    "200": {"description": "Calendar connection sync status summaries"},
                    "401": {"$ref": "#/components/responses/Unauthenticated"},
                    "403": {"$ref": "#/components/responses/Forbidden"},
                },
            }
        },
        "/api/calendar/google/connect/": {"get": _calendar_oauth_connect("Google Calendar")},
        "/api/calendar/google/callback/": {"get": _calendar_oauth_callback("Google Calendar")},
        "/api/calendar/google/disconnect/": {"delete": _calendar_disconnect("Google Calendar")},
        "/api/calendar/google/retry/": {"post": _calendar_retry("Google Calendar")},
        "/api/calendar/microsoft/connect/": {"get": _calendar_oauth_connect("Microsoft Outlook Calendar")},
        "/api/calendar/microsoft/callback/": {"get": _calendar_oauth_callback("Microsoft Outlook Calendar")},
        "/api/calendar/microsoft/disconnect/": {"delete": _calendar_disconnect("Microsoft Outlook Calendar")},
        "/api/calendar/microsoft/retry/": {"post": _calendar_retry("Microsoft Outlook Calendar")},
    },
    "components": {
        "schemas": {
            "SkillGapResponse": {
                "type": "object",
                "required": ["assessment_status", "uncertainty", "missing_skills"],
                "properties": {
                    "assessment_status": {"enum": ["complete", "insufficient_evidence"]},
                    "uncertainty": {"type": "string"},
                    "cv_notes": {"type": "array", "items": {"type": "string"}},
                    "active_vacancy_count": {"type": "integer"},
                    "missing_skills": {"type": "array", "items": {
                        "type": "object",
                        "required": ["skill", "active_vacancies_unlocked", "resources"],
                        "properties": {
                            "skill": {"type": "string"},
                            "active_vacancies_unlocked": {"type": "integer"},
                            "resources": {"type": "array", "items": {
                                "type": "object", "required": ["title", "url", "free"],
                                "properties": {
                                    "title": {"type": "string"}, "url": {"type": "string", "format": "uri"},
                                    "free": {"const": True},
                                },
                            }},
                        },
                    }},
                    "ranked_vacancies": {"type": "array", "maxItems": 10, "items": {
                        "type": "object", "required": ["id", "title", "match_percent", "requirements"],
                        "properties": {
                            "id": {"type": "integer"},
                            "title": {"type": "string"},
                            "match_percent": {"type": "integer", "minimum": 0, "maximum": 100},
                            "requirements": {"type": "array", "items": {
                                "type": "object", "required": ["skill", "status", "cv_quote"],
                                "properties": {
                                    "skill": {"type": "string"},
                                    "status": {"enum": ["matched", "gap", "uncertain"]},
                                    "cv_quote": {"type": ["string", "null"]},
                                },
                            }},
                        },
                    }},
                },
            },
            "UserRole": {
                "type": "string",
                "enum": ["candidate", "employer", "administrator"],
            },
            "CompanySize": {
                "type": "string",
                "enum": ["1-10", "11-50", "51-200", "201-500", "501-1000", "1001+"],
            },
            "CompanyVerificationStatus": {
                "type": "string",
                "enum": ["unverified", "pending", "verified", "rejected"],
            },
            "CompanyApprovalStatus": {
                "type": "string",
                "enum": ["pending", "approved", "rejected"],
            },
            "EmployerMembershipRole": {
                "type": "string",
                "enum": ["owner", "admin", "recruiter"],
            },
            "VacancyStatus": {
                "type": "string",
                "enum": ["draft", "pending_review", "approved", "rejected", "closed", "expired"],
            },
            "ApplicationStatus": {
                "type": "string",
                "enum": ["applied", "under_review", "interview", "rejected", "accepted"],
            },
            "InterviewResponseStatus": {
                "type": "string",
                "enum": ["pending", "accepted", "declined"],
            },
            "NotificationEventType": {
                "type": "string",
                "enum": [
                    "application_submitted",
                    "application_status_changed",
                    "interview_invitation",
                    "interview_updated",
                    "interview_cancelled",
                ],
            },
            "NotificationItem": {
                "type": "object",
                "required": [
                    "id",
                    "event_type",
                    "application_id",
                    "interview_id",
                    "created_at",
                    "is_read",
                    "read_at",
                    "href",
                ],
                "properties": {
                    "id": {"type": "integer"},
                    "event_type": {"$ref": "#/components/schemas/NotificationEventType"},
                    "application_id": {"type": ["integer", "null"]},
                    "interview_id": {"type": ["integer", "null"]},
                    "created_at": {"type": "string", "format": "date-time"},
                    "is_read": {"type": "boolean"},
                    "read_at": {"type": ["string", "null"], "format": "date-time"},
                    "href": {"type": ["string", "null"]},
                },
            },
            "JoobleVacancy": {
                "type": "object",
                "required": ["id", "title", "company", "location", "opportunity_type", "source", "source_url"],
                "properties": {
                    "id": {"type": "string"},
                    "title": {"type": "string"},
                    "company": {"type": "string"},
                    "location": {"type": "string"},
                    "opportunity_type": {"type": "string", "enum": ["internship", "trainee", "graduate", "junior"]},
                    "source": {"const": "Jooble"},
                    "source_url": {"type": "string", "format": "uri"},
                },
            },
            "VacancySourceAttribution": {
                "type": "object",
                "description": "Additional fields for discovery-only ATS listings and synthetic demo vacancies. Direct production vacancies omit them.",
                "properties": {
                    "source_type": {"type": "string", "enum": ["ats", "employer", "curated"]},
                    "source_name": {"type": "string"},
                    "source_url": {"type": "string", "format": "uri"},
                    "last_fetched_at": {"type": "string", "format": "date-time"},
                    "application_delivery_verified": {"type": "boolean", "description": "False for all imported listings."},
                    "is_demo": {"type": "boolean", "description": "Present and true only for synthetic demo vacancies; omitted for real listings."},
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
            "ApplicationId": {"name": "application_id", "in": "path", "required": True, "schema": {"type": "integer", "minimum": 1}},
            "DocumentId": {"name": "document_id", "in": "path", "required": True, "schema": {"type": "integer", "minimum": 1}},
            "InterviewId": {"name": "interview_id", "in": "path", "required": True, "schema": {"type": "integer", "minimum": 1}},
            "NotificationId": {"name": "notification_id", "in": "path", "required": True, "schema": {"type": "integer", "minimum": 1}},
            "MembershipId": {"name": "membership_id", "in": "path", "required": True, "schema": {"type": "integer", "minimum": 1}},
            "SavedSearchId": {"name": "saved_search_id", "in": "path", "required": True, "schema": {"type": "integer", "minimum": 1}},
            "UserId": {"name": "user_id", "in": "path", "required": True, "schema": {"type": "integer", "minimum": 1}},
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
