from django.urls import path

from config.views import (
    auth_csrf,
    auth_logout,
    auth_me,
    auth_request_password_reset,
    auth_request_verification,
    auth_register,
    auth_reset_password,
    auth_signin,
    auth_verify_email,
    health,
    openapi_schema,
)
from domain.profile_api import candidate_profile, employer_candidate_profile
from domain.document_api import candidate_document, candidate_documents
from domain.application_api import candidate_application_detail, candidate_applications
from domain.employer_application_api import employer_application_cv, employer_application_status, employer_applications
from domain.favorite_api import candidate_favorite, candidate_favorites
from domain.saved_search_api import candidate_saved_search, candidate_saved_searches
from domain.admin_dashboard_api import (
    admin_dashboard_employers,
    admin_dashboard_summary,
    admin_dashboard_users,
    admin_dashboard_vacancies,
)
from domain.notification_api import notification_read_state, notifications
from domain.matching_api import candidate_vacancy_match
from domain.skill_gap_api import candidate_skill_gaps
from domain.calendar_api import (
    microsoft_calendar_callback,
    microsoft_calendar_connect,
    microsoft_calendar_disconnect,
    microsoft_calendar_retry,
    google_calendar_callback,
    google_calendar_connect,
    google_calendar_connections,
    google_calendar_disconnect,
    google_calendar_retry,
)
from domain.interview_api import (
    candidate_respond_to_interview,
    employer_cancel_interview,
    employer_create_interview,
    employer_update_interview,
    interview_detail,
    interviews,
)
from domain.company_api import (
    employer_companies,
    employer_company,
    employer_company_membership,
    employer_company_memberships,
    public_companies,
    public_company,
)
from domain.company_verification_api import (
    admin_approve_employer,
    admin_reject_employer,
    admin_verification_queue,
    employer_verification_submission,
)
from domain.vacancy_api import (
    employer_vacancies,
    employer_vacancy,
    public_jooble_search,
    public_vacancies,
    public_vacancy_detail,
    submit_employer_vacancy,
)
from domain.vacancy_moderation_api import (
    admin_approve_vacancy,
    admin_reject_vacancy,
    admin_vacancy_detail,
    admin_vacancy_queue,
)


urlpatterns = [
    path("api/openapi.json", openapi_schema, name="openapi-schema"),
    path("api/health/", health, name="health"),
    path("api/auth/csrf/", auth_csrf, name="auth-csrf"),
    path("api/auth/register/", auth_register, name="auth-register"),
    path("api/auth/sign-in/", auth_signin, name="auth-sign-in"),
    path("api/auth/verification/request/", auth_request_verification, name="auth-verification-request"),
    path("api/auth/verification/confirm/", auth_verify_email, name="auth-verification-confirm"),
    path("api/auth/password-reset/request/", auth_request_password_reset, name="auth-password-reset-request"),
    path("api/auth/password-reset/confirm/", auth_reset_password, name="auth-password-reset-confirm"),
    path("api/auth/sign-out/", auth_logout, name="auth-sign-out"),
    path("api/auth/me/", auth_me, name="auth-me"),
    path("api/candidate/profile/", candidate_profile, name="candidate-profile"),
    path("api/candidate/vacancies/<int:vacancy_id>/match/", candidate_vacancy_match, name="candidate-vacancy-match"),
    path("api/candidate/skill-gaps/", candidate_skill_gaps, name="candidate-skill-gaps"),
    path("api/candidate/applications/", candidate_applications, name="candidate-applications"),
    path("api/candidate/applications/<int:application_id>/", candidate_application_detail, name="candidate-application-detail"),
    path("api/notifications/", notifications, name="notifications"),
    path("api/notifications/<int:notification_id>/", notification_read_state, name="notification-read-state"),
    path("api/interviews/", interviews, name="interviews"),
    path("api/calendar/connections/", google_calendar_connections, name="calendar-connections"),
    path("api/calendar/google/connect/", google_calendar_connect, name="google-calendar-connect"),
    path("api/calendar/google/callback/", google_calendar_callback, name="google-calendar-callback"),
    path("api/calendar/google/disconnect/", google_calendar_disconnect, name="google-calendar-disconnect"),
    path("api/calendar/google/retry/", google_calendar_retry, name="google-calendar-retry"),
    path("api/calendar/microsoft/connect/", microsoft_calendar_connect, name="microsoft-calendar-connect"),
    path("api/calendar/microsoft/callback/", microsoft_calendar_callback, name="microsoft-calendar-callback"),
    path("api/calendar/microsoft/disconnect/", microsoft_calendar_disconnect, name="microsoft-calendar-disconnect"),
    path("api/calendar/microsoft/retry/", microsoft_calendar_retry, name="microsoft-calendar-retry"),
    path("api/interviews/<int:interview_id>/", interview_detail, name="interview-detail"),
    path("api/interviews/<int:interview_id>/respond/", candidate_respond_to_interview, name="candidate-interview-response"),
    path("api/employer/companies/<int:company_id>/applications/<int:application_id>/interviews/", employer_create_interview, name="employer-create-interview"),
    path("api/employer/companies/<int:company_id>/interviews/<int:interview_id>/", employer_update_interview, name="employer-update-interview"),
    path("api/employer/companies/<int:company_id>/interviews/<int:interview_id>/cancel/", employer_cancel_interview, name="employer-cancel-interview"),
    path("api/employer/companies/<int:company_id>/candidates/<int:user_id>/profile/", employer_candidate_profile, name="employer-candidate-profile"),
    path("api/candidate/documents/", candidate_documents, name="candidate-documents"),
    path("api/candidate/documents/<int:document_id>/", candidate_document, name="candidate-document"),
    path("api/candidate/favorites/", candidate_favorites, name="candidate-favorites"),
    path("api/candidate/favorites/<int:vacancy_id>/", candidate_favorite, name="candidate-favorite"),
    path("api/candidate/saved-searches/", candidate_saved_searches, name="candidate-saved-searches"),
    path("api/candidate/saved-searches/<int:saved_search_id>/", candidate_saved_search, name="candidate-saved-search"),
    path("api/employer/companies/", employer_companies, name="employer-companies"),
    path("api/employer/companies/<int:company_id>/", employer_company, name="employer-company"),
    path("api/employer/companies/<int:company_id>/memberships/", employer_company_memberships, name="employer-company-memberships"),
    path("api/employer/companies/<int:company_id>/memberships/<int:membership_id>/", employer_company_membership, name="employer-company-membership"),
    path("api/employer/companies/<int:company_id>/applications/", employer_applications, name="employer-applications"),
    path("api/employer/companies/<int:company_id>/applications/<int:application_id>/cv/", employer_application_cv, name="employer-application-cv"),
    path("api/employer/companies/<int:company_id>/applications/<int:application_id>/status/", employer_application_status, name="employer-application-status"),
    path("api/companies/", public_companies, name="public-companies"),
    path("api/companies/<int:company_id>/", public_company, name="public-company"),
    path("api/employer/companies/<int:company_id>/verification/", employer_verification_submission, name="employer-company-verification"),
    path("api/admin/employer-verifications/", admin_verification_queue, name="admin-employer-verification-queue"),
    path("api/admin/dashboard/summary/", admin_dashboard_summary, name="admin-dashboard-summary"),
    path("api/admin/dashboard/users/", admin_dashboard_users, name="admin-dashboard-users"),
    path("api/admin/dashboard/employers/", admin_dashboard_employers, name="admin-dashboard-employers"),
    path("api/admin/dashboard/vacancies/", admin_dashboard_vacancies, name="admin-dashboard-vacancies"),
    path("api/admin/employer-verifications/<int:company_id>/approve/", admin_approve_employer, name="admin-approve-employer"),
    path("api/admin/employer-verifications/<int:company_id>/reject/", admin_reject_employer, name="admin-reject-employer"),
    path("api/employer/companies/<int:company_id>/vacancies/", employer_vacancies, name="employer-vacancies"),
    path("api/employer/companies/<int:company_id>/vacancies/<int:vacancy_id>/", employer_vacancy, name="employer-vacancy"),
    path("api/employer/companies/<int:company_id>/vacancies/<int:vacancy_id>/submit/", submit_employer_vacancy, name="submit-employer-vacancy"),
    path("api/vacancies/", public_vacancies, name="public-vacancies"),
    path("api/vacancies/jooble/", public_jooble_search, name="public-jooble-search"),
    path("api/vacancies/<int:vacancy_id>/", public_vacancy_detail, name="public-vacancy-detail"),
    path("api/admin/vacancies/pending/", admin_vacancy_queue, name="admin-vacancy-queue"),
    path("api/admin/vacancies/<int:vacancy_id>/", admin_vacancy_detail, name="admin-vacancy-detail"),
    path("api/admin/vacancies/<int:vacancy_id>/approve/", admin_approve_vacancy, name="admin-approve-vacancy"),
    path("api/admin/vacancies/<int:vacancy_id>/reject/", admin_reject_vacancy, name="admin-reject-vacancy"),
]
