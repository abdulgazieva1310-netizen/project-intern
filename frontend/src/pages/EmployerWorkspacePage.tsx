import { LoadMore, usePagedList } from "../components/LoadMore.tsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { CompanyAvatar } from "../components/CompanyAvatar.tsx";
import { CalendarIcon, ExternalLinkIcon, ShieldCheckIcon } from "../components/Icons.tsx";
import { RoleGate } from "../components/RoleGate.tsx";
import {
  Button,
  EmptyState,
  ErrorBanner,
  FormField,
  InlineNotice,
  LoadingState,
  StatusBadge,
  WorkspaceTabList,
  useDocumentTitle,
  workspaceTabId,
} from "../components/ui.tsx";
import type {
  EmploymentType,
  EnglishRequirement,
  OpportunityType,
  WorkFormat,
} from "../services/apiTypes.ts";
import { ENGLISH_REQUIREMENT_VALUES } from "../services/openapi.generated.ts";
import {
  applicationStatusTone,
  formatApplicationStatus,
  formatDateTimeLocal,
  loadInterviews,
} from "../services/candidateService.ts";
import type { ApplicationStatus, InterviewItem } from "../services/candidateService.ts";
import {
  COMPANY_SIZE_OPTIONS,
  EMPLOYER_STATUS_TRANSITIONS,
  cancelEmployerInterview,
  createEmployerCompany,
  createEmployerInterview,
  createEmployerVacancy,
  formatVacancyStatus,
  getEmployerApplicationCvUrl,
  loadEmployerApplications,
  loadEmployerCompanies,
  loadEmployerVacancies,
  submitCompanyVerification,
  submitEmployerVacancy,
  updateEmployerApplicationStatus,
  updateEmployerCompany,
  updateEmployerVacancy,
  vacancyStatusTone,
} from "../services/employerService.ts";
import type {
  EmployerApplicationReview,
  EmployerCompany,
  EmployerVacancy,
  EmployerVacancyInput,
} from "../services/employerService.ts";
import { ApiError, formatApiError } from "../services/httpClient.ts";
import type { FieldErrors } from "../services/httpClient.ts";
import { formatDeadlineDate, formatEnglishRequirement } from "../services/vacancyService.ts";

type EmployerTab = "applicants" | "vacancies" | "post" | "interviews" | "company";

const EMPTY_VACANCY_FORM: EmployerVacancyInput = {
  title: "",
  description: "",
  required_skills: [],
  opportunity_type: "internship",
  experience_required: false,
  salary_min: null,
  salary_max: null,
  salary_currency: "KZT",
  city: "",
  country: "Kazakhstan",
  work_format: "hybrid",
  employment_type: "full_time",
  application_deadline: null,
  english_requirement: "intermediate",
  position_count: 1,
};

function firstError(errors: FieldErrors, key: string): string | undefined {
  return errors[key]?.[0];
}

function defaultTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Almaty";
  } catch {
    return "Asia/Almaty";
  }
}

function EmployerWorkspaceContent() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [companies, setCompanies] = useState<readonly EmployerCompany[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState<number | null>(null);
  const [requestedCompanyId, setRequestedCompanyId] = useState<number | null>(null);
  const [vacancies, setVacancies] = useState<readonly EmployerVacancy[]>([]);
  const applicationList = usePagedList<EmployerApplicationReview>();
  const interviewList = usePagedList<InterviewItem>();
  const { results: applications, replace: setApplications } = applicationList;
  const { results: interviews, replace: setInterviews } = interviewList;
  const [vacancyFilter, setVacancyFilter] = useState<number>();
  const [statusFilter, setStatusFilter] = useState<ApplicationStatus | "">("");

  const [tab, setTab] = useState<EmployerTab>("vacancies");
  const didSetContextualTabRef = useRef(false);

  // Create company onboarding state
  const [newCompanyName, setNewCompanyName] = useState("");
  const [newCompanyCity, setNewCompanyCity] = useState("");
  const [newCompanyCountry, setNewCompanyCountry] = useState("Kazakhstan");
  const [newCompanyWebsite, setNewCompanyWebsite] = useState("");
  const [newCompanySize, setNewCompanySize] = useState("11-50");
  const [newCompanyDesc, setNewCompanyDesc] = useState("");
  const [companyBusy, setCompanyBusy] = useState(false);
  const [companyMessage, setCompanyMessage] = useState<string | null>(null);
  const [companyError, setCompanyError] = useState<string | null>(null);
  const [companyFieldErrors, setCompanyFieldErrors] = useState<FieldErrors>({});

  // Verification submission state
  const [verifyType, setVerifyType] = useState<"domain" | "email">("domain");
  const [verifyValue, setVerifyValue] = useState("");
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  // Vacancy authoring / edit form state
  const [editingVacancyId, setEditingVacancyId] = useState<number | null>(null);
  const [vacForm, setVacForm] = useState<EmployerVacancyInput>(EMPTY_VACANCY_FORM);
  const [skillsText, setSkillsText] = useState("");
  const [vacBusy, setVacBusy] = useState(false);
  const [vacMessage, setVacMessage] = useState<string | null>(null);
  const [vacError, setVacError] = useState<string | null>(null);
  const [vacFieldErrors, setVacFieldErrors] = useState<FieldErrors>({});
  const [submittingVacId, setSubmittingVacId] = useState<number | null>(null);

  // Applicant review & interview scheduling state
  const [updatingAppId, setUpdatingAppId] = useState<number | null>(null);
  const [appMessage, setAppMessage] = useState<string | null>(null);
  const [appError, setAppError] = useState<string | null>(null);
  const [scheduleApp, setScheduleApp] = useState<EmployerApplicationReview | null>(null);
  const [ivStart, setIvStart] = useState("");
  const [ivEnd, setIvEnd] = useState("");
  const [ivTz, setIvTz] = useState(defaultTimezone);
  const [ivMeetingUrl, setIvMeetingUrl] = useState("");
  const [ivLocation, setIvLocation] = useState("");
  const [ivNotes, setIvNotes] = useState("");
  const [ivBusy, setIvBusy] = useState(false);
  const [ivError, setIvError] = useState<string | null>(null);
  const [cancellingIvId, setCancellingIvId] = useState<number | null>(null);

  const activeCompany = useMemo(
    () => companies.find((item) => item.id === selectedCompanyId) ?? companies[0] ?? null,
    [companies, selectedCompanyId],
  );

  const hydrateCompanyEditor = (company: EmployerCompany) => {
    setNewCompanyName(company.name);
    setNewCompanyCity(company.headquarters_city);
    setNewCompanyCountry(company.headquarters_country);
    setNewCompanyWebsite(company.website);
    setNewCompanySize(company.size);
    setNewCompanyDesc(company.description);
  };

  const fetchCompanyWorkspace = useCallback(
    async (company: EmployerCompany, filterStatus: ApplicationStatus | "", signal?: AbortSignal) => {
      const [vacList, appsPage, ivPage] = await Promise.all([
        loadEmployerVacancies(company.id, signal),
        loadEmployerApplications(company.id, { status: filterStatus, vacancyId: vacancyFilter }, signal),
        loadInterviews(1, signal),
      ]);
      if (signal?.aborted) return { vacList, appsCount: 0 };
      setVacancies(vacList);
      setApplications(appsPage);
      setInterviews(ivPage);
      return { vacList, appsCount: appsPage.count };
    },
    [vacancyFilter, setApplications, setInterviews],
  );

  const fetchInitial = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setLoadError(null);
      try {
        const list = await loadEmployerCompanies(signal);
        if (signal?.aborted) return;
        setCompanies(list);
        if (list.length > 0) {
          const primary = list.find((c) => c.id === requestedCompanyId) ?? list[0];
          setSelectedCompanyId(primary.id);
          hydrateCompanyEditor(primary);
          const { vacList, appsCount } = await fetchCompanyWorkspace(primary, statusFilter, signal);
          if (signal?.aborted) return;
          // Approved Design Review contextual employer entry hierarchy:
          if (!didSetContextualTabRef.current) {
            if (appsCount > 0) {
              setTab("applicants");
            } else if (vacList.length > 0) {
              setTab("vacancies");
            } else {
              setTab("post");
            }
            didSetContextualTabRef.current = true;
          }
        } else {
          setSelectedCompanyId(null);
        }
      } catch (reason) {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setLoadError(formatApiError(reason, "Could not load your employer workspace."));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [fetchCompanyWorkspace, requestedCompanyId, statusFilter],
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchInitial(controller.signal);
    return () => controller.abort();
  }, [fetchInitial]);

  // Vacancy writes require active membership. can_manage governs company edits and verification.
  const isCompanyEligible =
    activeCompany?.verification_status === "verified" &&
    activeCompany?.approval_status === "approved";

  const handleCreateOrUpdateCompany = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (companyBusy) return;
    setCompanyBusy(true);
    setCompanyError(null);
    setCompanyMessage(null);
    setCompanyFieldErrors({});
    try {
      const payload = {
        name: newCompanyName.trim(),
        headquarters_city: newCompanyCity.trim(),
        headquarters_country: newCompanyCountry.trim(),
        website: newCompanyWebsite.trim(),
        size: newCompanySize,
        description: newCompanyDesc.trim(),
      };
      if (activeCompany) {
        const updated = await updateEmployerCompany(activeCompany.id, payload);
        setCompanies((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        setCompanyMessage("Company profile updated.");
      } else {
        const created = await createEmployerCompany(payload);
        setCompanies([created]);
        setSelectedCompanyId(created.id);
        didSetContextualTabRef.current = true;
        hydrateCompanyEditor(created);
        setCompanyMessage(
          "Company profile created. Submit verification evidence below before publishing vacancies.",
        );
        setTab("company");
      }
    } catch (reason) {
      if (reason instanceof ApiError) setCompanyFieldErrors(reason.fieldErrors);
      setCompanyError(formatApiError(reason, "Could not save company profile."));
    } finally {
      setCompanyBusy(false);
    }
  };

  const handleSubmitVerification = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeCompany || verifyBusy) return;
    setVerifyBusy(true);
    setVerifyError(null);
    setVerifyMessage(null);
    try {
      const payload =
        verifyType === "domain"
          ? { domain: verifyValue.trim() }
          : { email: verifyValue.trim() };
      await submitCompanyVerification(activeCompany.id, payload);
      setVerifyMessage("Verification evidence submitted for administrator review.");
      setVerifyValue("");
      const refreshed = await loadEmployerCompanies();
      setCompanies(refreshed);
    } catch (reason) {
      setVerifyError(formatApiError(reason, "Could not submit verification evidence."));
    } finally {
      setVerifyBusy(false);
    }
  };

  const startEditVacancy = (vacancy: EmployerVacancy) => {
    setEditingVacancyId(vacancy.id);
    setVacForm({
      title: vacancy.title,
      description: vacancy.description,
      required_skills: [...vacancy.required_skills],
      opportunity_type: vacancy.opportunity_type,
      experience_required: vacancy.experience_required,
      salary_min: vacancy.salary_min != null ? String(vacancy.salary_min) : null,
      salary_max: vacancy.salary_max != null ? String(vacancy.salary_max) : null,
      salary_currency: vacancy.salary_currency || "KZT",
      city: vacancy.city,
      country: vacancy.country,
      work_format: vacancy.work_format,
      employment_type: vacancy.employment_type,
      application_deadline: vacancy.application_deadline,
      english_requirement: vacancy.english_requirement,
      position_count: vacancy.position_count,
    });
    setSkillsText(vacancy.required_skills.join(", "));
    setVacError(null);
    setVacMessage(null);
    setVacFieldErrors({});
    setTab("post");
  };

  const resetVacancyForm = () => {
    setEditingVacancyId(null);
    setVacForm(EMPTY_VACANCY_FORM);
    setSkillsText("");
    setVacError(null);
    setVacFieldErrors({});
  };

  const handleSaveVacancy = async (event: FormEvent<HTMLFormElement>, submitAfterSave: boolean) => {
    event.preventDefault();
    if (!activeCompany || vacBusy) return;
    setVacBusy(true);
    setVacError(null);
    setVacMessage(null);
    setVacFieldErrors({});

    const parsedSkills = skillsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const payload: Partial<EmployerVacancyInput> = {
      title: vacForm.title.trim(),
      description: vacForm.description.trim(),
      required_skills: parsedSkills,
      opportunity_type: vacForm.opportunity_type,
      experience_required: vacForm.experience_required,
      salary_min: vacForm.salary_min?.trim() ? vacForm.salary_min.trim() : null,
      salary_max: vacForm.salary_max?.trim() ? vacForm.salary_max.trim() : null,
      salary_currency:
        vacForm.salary_min?.trim() || vacForm.salary_max?.trim()
          ? (vacForm.salary_currency || "KZT").trim().toUpperCase()
          : "",
      city: vacForm.city.trim(),
      country: vacForm.country.trim(),
      work_format: vacForm.work_format,
      employment_type: vacForm.employment_type,
      application_deadline: vacForm.application_deadline?.trim() || null,
      english_requirement: vacForm.english_requirement,
      position_count: Math.max(1, Number(vacForm.position_count) || 1),
    };

    try {
      let saved = editingVacancyId
        ? await updateEmployerVacancy(activeCompany.id, editingVacancyId, payload)
        : await createEmployerVacancy(activeCompany.id, payload);

      // A failed moderation request must retry against the existing draft.
      setEditingVacancyId(saved.id);
      const draft = saved;
      setVacancies((items) => [draft, ...items.filter((item) => item.id !== draft.id)]);
      if (submitAfterSave && saved.status !== "pending_review") {
        saved = await submitEmployerVacancy(activeCompany.id, saved.id);
        setVacMessage(`"${saved.title}" submitted for administrator moderation.`);
      } else {
        setVacMessage(`Saved draft "${saved.title || "Untitled vacancy"}".`);
      }

      setVacancies((items) => items.map((item) => item.id === saved.id ? saved : item));
      resetVacancyForm();
      setTab("vacancies");
    } catch (reason) {
      if (reason instanceof ApiError) setVacFieldErrors(reason.fieldErrors);
      setVacError(
        formatApiError(reason, "Could not save vacancy. All entered fields have been preserved."),
      );
    } finally {
      setVacBusy(false);
    }
  };

  const handleSubmitDraftVacancy = async (vacancy: EmployerVacancy) => {
    if (!activeCompany || submittingVacId !== null) return;
    setSubmittingVacId(vacancy.id);
    setVacError(null);
    setVacMessage(null);
    try {
      const updated = await submitEmployerVacancy(activeCompany.id, vacancy.id);
      setVacancies((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setVacMessage(`"${updated.title}" submitted for moderation.`);
    } catch (reason) {
      setVacError(formatApiError(reason, "Could not submit vacancy for review."));
    } finally {
      setSubmittingVacId(null);
    }
  };

  const handleStatusChange = async (app: EmployerApplicationReview, nextStatus: ApplicationStatus) => {
    if (!activeCompany || updatingAppId !== null) return;
    setUpdatingAppId(app.id);
    setAppError(null);
    setAppMessage(null);
    try {
      const updated = await updateEmployerApplicationStatus(activeCompany.id, app.id, nextStatus);
      if (statusFilter) {
        await fetchInitial();
      } else {
        applicationList.update(app.id, { status: updated.status });
      }
      setAppMessage(
        `Application #${app.id} updated to "${formatApplicationStatus(updated.status)}".`,
      );
    } catch (reason) {
      setAppError(formatApiError(reason, "Could not update application status."));
    } finally {
      setUpdatingAppId(null);
    }
  };

  const handleScheduleInterview = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeCompany || !scheduleApp || ivBusy) return;
    setIvBusy(true);
    setIvError(null);
    try {
      const startIso = new Date(ivStart).toISOString();
      const endIso = new Date(ivEnd).toISOString();
      const created = await createEmployerInterview(activeCompany.id, scheduleApp.id, {
        start_at: startIso,
        end_at: endIso,
        timezone_name: ivTz.trim() || defaultTimezone(),
        meeting_url: ivMeetingUrl.trim() || undefined,
        location: ivLocation.trim() || undefined,
        notes: ivNotes.trim() || undefined,
      });
      interviewList.prepend(created);
      setScheduleApp(null);
      setIvStart("");
      setIvEnd("");
      setIvMeetingUrl("");
      setIvLocation("");
      setIvNotes("");
      setAppMessage("Interview invitation sent to candidate.");
    } catch (reason) {
      setIvError(formatApiError(reason, "Could not schedule interview. Check start/end times and link or location."));
    } finally {
      setIvBusy(false);
    }
  };

  const handleCancelInterview = async (interviewId: number) => {
    if (!activeCompany || cancellingIvId !== null) return;
    setCancellingIvId(interviewId);
    setIvError(null);
    try {
      const updated = await cancelEmployerInterview(activeCompany.id, interviewId);
      interviewList.update(interviewId, updated);
    } catch (reason) {
      setIvError(formatApiError(reason, "Could not cancel interview."));
    } finally {
      setCancellingIvId(null);
    }
  };

  if (loading) {
    return <LoadingState label="Loading employer workspace..." />;
  }

  if (loadError) {
    return (
      <ErrorBanner
        title="Could not load employer workspace"
        message={loadError}
        onRetry={() => fetchInitial()}
      />
    );
  }

  // First-time onboarding when employer has no company yet
  if (!activeCompany) {
    return (
      <div className="form-stack" style={{ gap: "var(--space-6)" }}>
        <header>
          <StatusBadge tone="accent">Employer onboarding</StatusBadge>
          <h1 id="main-content" tabIndex={-1} className="page-title" style={{ marginTop: 8 }}>
            Create your company profile
          </h1>
          <p className="muted text-sm" style={{ margin: "6px 0 0", maxWidth: "60ch" }}>
            Set up your company profile, verify your domain or work email, and start publishing
            early-career IT opportunities.
          </p>
        </header>

        <section className="surface-card auth-card form-stack">
          {companyError && <ErrorBanner title="Could not create company" message={companyError} />}
          <form className="form-stack" onSubmit={handleCreateOrUpdateCompany}>
            <FormField id="co-name" label="Company name" required error={firstError(companyFieldErrors, "name")}>
              <input
                id="co-name"
                className="input"
                value={newCompanyName}
                onChange={(e) => setNewCompanyName(e.target.value)}
                required
              />
            </FormField>
            <div className="form-grid-2">
              <FormField id="co-city" label="Headquarters city">
                <input
                  id="co-city"
                  className="input"
                  value={newCompanyCity}
                  onChange={(e) => setNewCompanyCity(e.target.value)}
                  placeholder="Almaty"
                />
              </FormField>
              <FormField id="co-country" label="Headquarters country">
                <input
                  id="co-country"
                  className="input"
                  value={newCompanyCountry}
                  onChange={(e) => setNewCompanyCountry(e.target.value)}
                />
              </FormField>
            </div>
            <div className="form-grid-2">
              <FormField id="co-web" label="Website" error={firstError(companyFieldErrors, "website")}>
                <input
                  id="co-web"
                  type="url"
                  className="input"
                  value={newCompanyWebsite}
                  onChange={(e) => setNewCompanyWebsite(e.target.value)}
                  placeholder="https://company.kz"
                />
              </FormField>
              <FormField id="co-size" label="Company size">
                <select
                  id="co-size"
                  className="select"
                  value={newCompanySize}
                  onChange={(e) => setNewCompanySize(e.target.value)}
                >
                  {COMPANY_SIZE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>
            <FormField id="co-desc" label="Company description">
              <textarea
                id="co-desc"
                rows={4}
                className="textarea"
                value={newCompanyDesc}
                onChange={(e) => setNewCompanyDesc(e.target.value)}
                placeholder="Tell IT students about your engineering team and internship mentorship."
              />
            </FormField>
            <div>
              <Button type="submit" variant="primary" loading={companyBusy}>
                Create company profile
              </Button>
            </div>
          </form>
        </section>
      </div>
    );
  }

  return (
    <div className="form-stack" style={{ gap: "var(--space-6)" }}>
      <header className="workspace-header">
        <div className="detail-hero-lead">
          <CompanyAvatar name={activeCompany.name} size="lg" />
          <div>
            <div className="meta-row" style={{ marginBottom: 6 }}>
              <StatusBadge tone={isCompanyEligible ? "success" : "warning"}>
                {isCompanyEligible
                  ? "Verified & approved"
                  : `Verification: ${activeCompany.verification_status}`}
              </StatusBadge>
              <StatusBadge>{activeCompany.membership_role}</StatusBadge>
            </div>
            <h1 id="main-content" tabIndex={-1} className="page-title">
              {activeCompany.name}
            </h1>
            <p className="muted text-sm" style={{ margin: "4px 0 0" }}>
              {vacancies.length} {vacancies.length === 1 ? "vacancy" : "vacancies"} ·{" "}
              {applicationList.count} {applicationList.count === 1 ? "application" : "applications"}
            </p>
          </div>
        </div>

        <div className="notice-actions" style={{ marginTop: 0 }}>
          {companies.length > 1 && (
            <select
              aria-label="Switch company"
              className="select"
              style={{ width: "auto", minWidth: 0, maxWidth: "100%" }}
              value={String(activeCompany.id)}
              onChange={(e) => {
                const next = companies.find((c) => c.id === Number(e.target.value));
                if (next) {
                  setVacancyFilter(undefined);
                  setStatusFilter("");
                  setScheduleApp(null);
                  resetVacancyForm();
                  didSetContextualTabRef.current = false;
                  setRequestedCompanyId(next.id);
                  setSelectedCompanyId(next.id);
                  hydrateCompanyEditor(next);
                }
              }}
            >
              {companies.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              resetVacancyForm();
              setTab("post");
            }}
          >
            Post vacancy
          </Button>
        </div>
      </header>

      {!isCompanyEligible && (
        <InlineNotice tone="warning" title="Company verification required to publish vacancies">
          <p className="text-sm" style={{ margin: "0 0 8px" }}>
            Only verified and administrator-approved companies can create and submit vacancies.
            An owner or admin can submit a company domain or work email in the <strong>Company &amp; verification</strong>{" "}
            tab.
          </p>
          <Button type="button" variant="secondary" size="sm" onClick={() => setTab("company")}>
            Go to verification
          </Button>
        </InlineNotice>
      )}

      <WorkspaceTabList<EmployerTab>
        idPrefix="employer"
        ariaLabel="Employer workspace sections"
        activeTab={tab}
        onSelect={setTab}
        tabs={[
          { id: "applicants", label: `Applicants (${applicationList.count})` },
          { id: "vacancies", label: `Vacancies (${vacancies.length})` },
          { id: "post", label: editingVacancyId ? "Edit vacancy" : "Post vacancy" },
          { id: "interviews", label: `Interviews (${interviewList.count})` },
          { id: "company", label: "Company & verification" },
        ]}
      />

      {/* APPLICANTS TAB */}
      {tab === "applicants" && (
        <section
          role="tabpanel"
          aria-labelledby={workspaceTabId("employer", "applicants")}
          className="form-stack"
        >
          <div className="section-header-row">
            <h2 className="section-title">Applicant review</h2>
            <div className="meta-row">
              <label htmlFor="emp-vacancy-filter" className="text-sm muted">Vacancy</label>
              <select
                id="emp-vacancy-filter"
                className="select"
                style={{ width: "auto", minWidth: 0, maxWidth: "100%" }}
                value={vacancyFilter ?? ""}
                onChange={(event) => setVacancyFilter(Number(event.target.value) || undefined)}
              >
                <option value="">All vacancies</option>
                {vacancies.map((vacancy) => (
                  <option key={vacancy.id} value={vacancy.id}>{vacancy.title}</option>
                ))}
              </select>
              <label htmlFor="emp-status-filter" className="text-sm muted">
                Status:
              </label>
              <select
                id="emp-status-filter"
                className="select"
                style={{ width: "auto", minWidth: 0, maxWidth: "100%" }}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as ApplicationStatus | "")}
              >
                <option value="">All statuses</option>
                <option value="applied">Applied</option>
                <option value="under_review">Under review</option>
                <option value="interview">Interview</option>
                <option value="accepted">Accepted</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
          </div>

          {appMessage && (
            <InlineNotice tone="success" role="status">
              {appMessage}
            </InlineNotice>
          )}
          {appError && <ErrorBanner title="Application action failed" message={appError} />}

          {/* Inline Interview Scheduler */}
          {scheduleApp && (
            <section className="surface-card auth-card form-stack" aria-labelledby="sched-heading">
              <div className="section-header-row">
                <div>
                  <StatusBadge tone="accent">Schedule interview</StatusBadge>
                  <h3 id="sched-heading" className="card-title" style={{ marginTop: 6 }}>
                    Application #{scheduleApp.id} · {scheduleApp.vacancy.title}
                  </h3>
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={() => setScheduleApp(null)}>
                  Close
                </Button>
              </div>
              {ivError && <ErrorBanner title="Could not schedule interview" message={ivError} />}
              <form className="form-stack" onSubmit={handleScheduleInterview}>
                <div className="form-grid-2">
                  <FormField id="iv-start" label="Start date & time" required>
                    <input
                      id="iv-start"
                      type="datetime-local"
                      className="input"
                      value={ivStart}
                      onChange={(e) => setIvStart(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField id="iv-end" label="End date & time" required>
                    <input
                      id="iv-end"
                      type="datetime-local"
                      className="input"
                      value={ivEnd}
                      onChange={(e) => setIvEnd(e.target.value)}
                      required
                    />
                  </FormField>
                </div>
                <div className="form-grid-2">
                  <FormField id="iv-tz" label="IANA timezone" required>
                    <input
                      id="iv-tz"
                      className="input"
                      value={ivTz}
                      onChange={(e) => setIvTz(e.target.value)}
                      placeholder="Asia/Almaty"
                      required
                    />
                  </FormField>
                  <FormField id="iv-url" label="Meeting URL (or provide location)">
                    <input
                      id="iv-url"
                      type="url"
                      className="input"
                      value={ivMeetingUrl}
                      onChange={(e) => setIvMeetingUrl(e.target.value)}
                      placeholder="https://meet.google.com/..."
                    />
                  </FormField>
                </div>
                <FormField id="iv-loc" label="In-person location (optional)">
                  <input
                    id="iv-loc"
                    className="input"
                    value={ivLocation}
                    onChange={(e) => setIvLocation(e.target.value)}
                    placeholder="Almaty office, Room 302"
                  />
                </FormField>
                <FormField id="iv-notes" label="Notes for candidate (optional)">
                  <textarea
                    id="iv-notes"
                    rows={2}
                    className="textarea"
                    value={ivNotes}
                    onChange={(e) => setIvNotes(e.target.value)}
                    placeholder="30-minute technical conversation with backend mentor."
                  />
                </FormField>
                <div className="notice-actions">
                  <Button type="submit" variant="primary" size="sm" loading={ivBusy}>
                    Send interview invitation
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setScheduleApp(null)}>
                    Cancel
                  </Button>
                </div>
              </form>
            </section>
          )}

          {applications.length === 0 && (statusFilter || vacancyFilter) ? (
            <EmptyState
              title="No matching applications"
              description="Try another vacancy or status."
              action={<Button variant="secondary" onClick={() => {
                setStatusFilter("");
                setVacancyFilter(undefined);
              }}>Clear filters</Button>}
            />
          ) : applications.length === 0 ? (
            <EmptyState
              title="No applications received yet"
              description={
                vacancies.length > 0
                  ? "Once candidates apply to your approved vacancies, their CVs and opt-in profile details will appear here for review."
                  : "Publish your first vacancy to start receiving applications from IT students and graduates."
              }
              action={
                vacancies.length === 0 ? (
                  <Button type="button" variant="primary" size="sm" onClick={() => setTab("post")}>
                    Post your first vacancy
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <ul className="vacancy-feed" role="list">
              {applications.map((app) => {
                const allowedNext = EMPLOYER_STATUS_TRANSITIONS[app.status];
                const profileEntries = Object.entries(app.candidate_profile).filter(
                  ([, v]) => v !== "" && !(Array.isArray(v) && v.length === 0),
                );
                return (
                  <li key={app.id} className="surface-card form-stack">
                    <div className="entity-row">
                      <div className="entity-row-main">
                        <div className="meta-row">
                          <StatusBadge tone={applicationStatusTone(app.status)}>
                            {formatApplicationStatus(app.status)}
                          </StatusBadge>
                          <span className="text-sm muted tabular-nums">
                            Application #{app.id} · {formatDateTimeLocal(app.submitted_at)}
                          </span>
                        </div>
                        <h3 className="card-title" style={{ marginTop: 4 }}>
                          {app.vacancy.title}
                        </h3>
                        <span className="text-sm muted">CV: {app.cv_document.filename}</span>
                      </div>

                      <div className="notice-actions" style={{ marginTop: 0 }}>
                        <a
                          href={getEmployerApplicationCvUrl(activeCompany.id, app.id)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-secondary btn-sm"
                          aria-label={`Download CV for application #${app.id}`}
                        >
                          <span>Download CV</span>
                          <ExternalLinkIcon size={13} />
                        </a>
                        {app.status !== "accepted" && app.status !== "rejected" && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            aria-label={`Schedule interview for application #${app.id}`}
                            onClick={() => {
                              setScheduleApp(app);
                              setIvError(null);
                            }}
                          >
                            Schedule interview
                          </Button>
                        )}
                      </div>
                    </div>

                    {profileEntries.length > 0 && (
                      <dl className="detail-facts">
                        {profileEntries.map(([key, value]) => (
                          <div key={key}>
                            <dt>{key.replace(/_/g, " ")}</dt>
                            <dd>
                              {Array.isArray(value)
                                ? value.map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join(", ")
                                : String(value)}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    )}

                    {app.portfolio_links.length > 0 && (
                      <div className="meta-row text-sm">
                        <span className="muted">Portfolio:</span>
                        {app.portfolio_links.map((url) => (
                          <a
                            key={url}
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-ext-link"
                          >
                            <span>{url.replace(/^https?:\/\//, "")}</span>
                            <ExternalLinkIcon size={12} />
                          </a>
                        ))}
                      </div>
                    )}

                    {allowedNext.length > 0 && (
                      <div className="notice-actions">
                        {allowedNext.map((nextStatus) => (
                          <Button
                            key={nextStatus}
                            type="button"
                            variant={nextStatus === "rejected" ? "ghost" : "secondary"}
                            size="sm"
                            loading={updatingAppId === app.id}
                            disabled={updatingAppId !== null && updatingAppId !== app.id}
                            aria-label={`Move to ${formatApplicationStatus(nextStatus)} for application #${app.id}`}
                            onClick={() => handleStatusChange(app, nextStatus)}
                          >
                            Move to {formatApplicationStatus(nextStatus)}
                          </Button>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <LoadMore
            label="applications"
            next={applicationList.next}
            load={(page, signal) => loadEmployerApplications(activeCompany.id, { status: statusFilter, vacancyId: vacancyFilter, page }, signal)}
            append={applicationList.append}
          />
        </section>
      )}

      {/* VACANCIES TAB */}
      {tab === "vacancies" && (
        <section
          role="tabpanel"
          aria-labelledby={workspaceTabId("employer", "vacancies")}
          className="form-stack"
        >
          <h2 className="visually-hidden">Company vacancies</h2>
          {vacMessage && (
            <InlineNotice tone="success" role="status">
              {vacMessage}
            </InlineNotice>
          )}
          {vacError && <ErrorBanner title="Vacancy action failed" message={vacError} />}

          {vacancies.length > 0 && !statusFilter && !vacancyFilter && applications.length === 0 && (
            <InlineNotice tone="info" title="Waiting for candidate applications">
              <span className="text-sm">
                Once your vacancies are approved and published, incoming candidate applications and
                CVs will appear in the <strong>Applicants</strong> tab.
              </span>
            </InlineNotice>
          )}

          {vacancies.length === 0 ? (
            <EmptyState
              title="No vacancies posted yet"
              description="Draft your first internship, trainee, or junior IT vacancy and submit it for moderation."
              action={
                <Button type="button" variant="primary" size="sm" onClick={() => setTab("post")}>
                  Post your first vacancy
                </Button>
              }
            />
          ) : (
            <ul className="vacancy-feed" role="list">
              {vacancies.map((vac) => (
                <li key={vac.id} className="surface-card form-stack">
                  <div className="entity-row">
                    <div className="entity-row-main">
                      <div className="meta-row">
                        <StatusBadge tone={vacancyStatusTone(vac.status)}>
                          {formatVacancyStatus(vac.status)}
                        </StatusBadge>
                        {vac.application_deadline && (
                          <span className="text-sm muted">
                            Deadline: {formatDeadlineDate(vac.application_deadline)}
                          </span>
                        )}
                      </div>
                      <h3 className="card-title" style={{ marginTop: 4 }}>
                        {vac.title || "Untitled draft"}
                      </h3>
                      <span className="text-sm muted">
                        {[vac.city, vac.country].filter(Boolean).join(", ") || "Location not set"}
                        {vac.required_skills.length > 0
                          ? ` · Skills: ${vac.required_skills.join(", ")}`
                          : ""}
                      </span>
                    </div>

                    <div className="notice-actions" style={{ marginTop: 0 }}>
                      {vac.status !== "expired" && isCompanyEligible && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          aria-label={`Edit: ${vac.title || "Untitled draft"}`}
                          onClick={() => startEditVacancy(vac)}
                        >
                          Edit
                        </Button>
                      )}
                      {(vac.status === "draft" || vac.status === "rejected") &&
                        isCompanyEligible && (
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            loading={submittingVacId === vac.id}
                            disabled={submittingVacId !== null && submittingVacId !== vac.id}
                            aria-label={`Submit for review: ${vac.title || "Untitled draft"}`}
                            onClick={() => handleSubmitDraftVacancy(vac)}
                          >
                            Submit for review
                          </Button>
                        )}
                    </div>
                  </div>

                  {vac.moderation_reason && (
                    <InlineNotice tone="warning" title="Moderation feedback">
                      <span className="text-sm">{vac.moderation_reason}</span>
                    </InlineNotice>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* POST / EDIT VACANCY TAB */}
      {tab === "post" && (
        <section
          role="tabpanel"
          aria-labelledby={workspaceTabId("employer", "post")}
          className="surface-card form-stack"
        >
          <div className="section-header-row">
            <div>
              <h2 className="section-title">
                {editingVacancyId ? "Edit vacancy" : "Post a new IT vacancy"}
              </h2>
              <p className="text-sm muted" style={{ margin: "4px 0 0" }}>
                Save as a draft anytime, or submit directly for administrator moderation.
              </p>
            </div>
            {editingVacancyId && (
              <Button type="button" variant="ghost" size="sm" onClick={resetVacancyForm}>
                New draft
              </Button>
            )}
          </div>

          {vacError && <ErrorBanner title="Could not save vacancy" message={vacError} />}

          <form className="form-stack" onSubmit={(e) => handleSaveVacancy(e, false)}>
            <FormField id="vac-title" label="Vacancy title" required error={firstError(vacFieldErrors, "title")}>
              <input
                id="vac-title"
                className="input"
                value={vacForm.title}
                onChange={(e) => setVacForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="Junior Backend Python Intern"
                required
              />
            </FormField>

            <div className="form-grid-3">
              <FormField id="vac-opp" label="Opportunity type" required>
                <select
                  id="vac-opp"
                  className="select"
                  value={vacForm.opportunity_type}
                  onChange={(e) =>
                    setVacForm((p) => ({ ...p, opportunity_type: e.target.value as OpportunityType }))
                  }
                >
                  <option value="internship">Internship</option>
                  <option value="trainee">Trainee</option>
                  <option value="junior">Junior</option>
                </select>
              </FormField>

              <FormField id="vac-wf" label="Work format" required>
                <select
                  id="vac-wf"
                  className="select"
                  value={vacForm.work_format}
                  onChange={(e) =>
                    setVacForm((p) => ({ ...p, work_format: e.target.value as WorkFormat }))
                  }
                >
                  <option value="remote">Remote</option>
                  <option value="hybrid">Hybrid</option>
                  <option value="on_site">On-site</option>
                </select>
              </FormField>

              <FormField id="vac-emp" label="Employment type" required>
                <select
                  id="vac-emp"
                  className="select"
                  value={vacForm.employment_type}
                  onChange={(e) =>
                    setVacForm((p) => ({
                      ...p,
                      employment_type: e.target.value as EmploymentType,
                    }))
                  }
                >
                  <option value="full_time">Full-time</option>
                  <option value="part_time">Part-time</option>
                </select>
              </FormField>
            </div>

            <div className="form-grid-2">
              <FormField id="vac-city" label="City" error={firstError(vacFieldErrors, "city")}>
                <input
                  id="vac-city"
                  className="input"
                  value={vacForm.city}
                  onChange={(e) => setVacForm((p) => ({ ...p, city: e.target.value }))}
                  placeholder="Almaty"
                />
              </FormField>
              <FormField id="vac-country" label="Country" error={firstError(vacFieldErrors, "country")}>
                <input
                  id="vac-country"
                  className="input"
                  value={vacForm.country}
                  onChange={(e) => setVacForm((p) => ({ ...p, country: e.target.value }))}
                  placeholder="Kazakhstan"
                />
              </FormField>
            </div>

            <FormField
              id="vac-skills"
              label="Required skills"
              hint="Comma-separated skills (used in candidate Fit Assessment), e.g. Python, Django, SQL, Git"
              error={firstError(vacFieldErrors, "required_skills")}
            >
              <input
                id="vac-skills"
                className="input"
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
                placeholder="Python, Django, PostgreSQL, Git"
              />
            </FormField>

            <div className="form-grid-3">
              <FormField id="vac-smin" label="Salary min" error={firstError(vacFieldErrors, "salary_min")}>
                <input
                  id="vac-smin"
                  type="number"
                  min={0}
                  className="input"
                  value={vacForm.salary_min ?? ""}
                  onChange={(e) => setVacForm((p) => ({ ...p, salary_min: e.target.value || null }))}
                  placeholder="250000"
                />
              </FormField>
              <FormField id="vac-smax" label="Salary max" error={firstError(vacFieldErrors, "salary_max")}>
                <input
                  id="vac-smax"
                  type="number"
                  min={0}
                  className="input"
                  value={vacForm.salary_max ?? ""}
                  onChange={(e) => setVacForm((p) => ({ ...p, salary_max: e.target.value || null }))}
                  placeholder="350000"
                />
              </FormField>
              <FormField id="vac-curr" label="Currency" error={firstError(vacFieldErrors, "salary_currency")}>
                <input
                  id="vac-curr"
                  maxLength={3}
                  className="input"
                  value={vacForm.salary_currency}
                  onChange={(e) =>
                    setVacForm((p) => ({ ...p, salary_currency: e.target.value.toUpperCase() }))
                  }
                  placeholder="KZT"
                />
              </FormField>
            </div>

            <div className="form-grid-3">
              <FormField
                id="vac-deadline"
                label="Application deadline"
                error={firstError(vacFieldErrors, "application_deadline")}
              >
                <input
                  id="vac-deadline"
                  type="date"
                  className="input"
                  value={vacForm.application_deadline ?? ""}
                  onChange={(e) =>
                    setVacForm((p) => ({ ...p, application_deadline: e.target.value || null }))
                  }
                />
              </FormField>

              <FormField id="vac-eng" label="English requirement">
                <select
                  id="vac-eng"
                  className="select"
                  value={vacForm.english_requirement}
                  onChange={(e) =>
                    setVacForm((p) => ({
                      ...p,
                      english_requirement: e.target.value as EnglishRequirement,
                    }))
                  }
                >
                  {ENGLISH_REQUIREMENT_VALUES.map((level) => (
                    <option key={level} value={level}>
                      {formatEnglishRequirement(level)}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField id="vac-count" label="Open positions">
                <input
                  id="vac-count"
                  type="number"
                  min={1}
                  max={100}
                  className="input"
                  value={vacForm.position_count}
                  onChange={(e) =>
                    setVacForm((p) => ({ ...p, position_count: Number(e.target.value) || 1 }))
                  }
                />
              </FormField>
            </div>

            <label className="checkbox-item">
              <input
                type="checkbox"
                checked={vacForm.experience_required}
                onChange={(e) =>
                  setVacForm((p) => ({ ...p, experience_required: e.target.checked }))
                }
              />
              <span className="text-sm">Prior work experience required</span>
            </label>

            <FormField
              id="vac-desc"
              label="Role description & responsibilities"
              required
              error={firstError(vacFieldErrors, "description")}
            >
              <textarea
                id="vac-desc"
                rows={5}
                className="textarea"
                value={vacForm.description}
                onChange={(e) => setVacForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Describe day-to-day responsibilities, mentorship, and learning expectations."
                required
              />
            </FormField>

            <div className="notice-actions">
              <Button
                type="button"
                variant="primary"
                loading={vacBusy}
                disabled={!isCompanyEligible}
                onClick={(e) => handleSaveVacancy(e as unknown as FormEvent<HTMLFormElement>, true)}
              >
                Save &amp; submit for moderation
              </Button>
              <Button
                type="submit"
                variant="secondary"
                loading={vacBusy}
                disabled={!isCompanyEligible}
              >
                Save as draft
              </Button>
            </div>
          </form>
        </section>
      )}

      {/* INTERVIEWS TAB */}
      {tab === "interviews" && (
        <section
          role="tabpanel"
          aria-labelledby={workspaceTabId("employer", "interviews")}
          className="form-stack"
        >
          <h2 className="visually-hidden">Scheduled interviews</h2>
          {ivError && <ErrorBanner title="Interview error" message={ivError} />}
          {interviews.length === 0 ? (
            <EmptyState
              title="No interviews scheduled yet"
              description="Schedule interviews directly from any active candidate in the Applicants tab."
            />
          ) : (
            <ul className="vacancy-feed" role="list">
              {interviews.map((iv) => (
                <li key={iv.id} className="surface-card form-stack">
                  <div className="entity-row">
                    <div className="entity-row-main">
                      <div className="meta-row">
                        <StatusBadge
                          tone={
                            iv.is_cancelled
                              ? "danger"
                              : iv.response_status === "accepted"
                                ? "success"
                                : iv.response_status === "declined"
                                  ? "danger"
                                  : "warning"
                          }
                        >
                          {iv.is_cancelled ? "Cancelled" : `Candidate: ${iv.response_status}`}
                        </StatusBadge>
                        <span className="text-sm muted">Scheduled timezone: {iv.timezone_name}</span>
                      </div>
                      <h3 className="card-title" style={{ marginTop: 4 }}>
                        {iv.vacancy.title} · Application #{iv.application_id}
                      </h3>
                      <span className="inline-meta text-sm tabular-nums">
                        <CalendarIcon size={14} />
                        <span>
                          {formatDateTimeLocal(iv.start_at, undefined, true)} –{" "}
                          {formatDateTimeLocal(iv.end_at, undefined, true)}
                        </span>
                      </span>
                    </div>

                    {!iv.is_cancelled && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        loading={cancellingIvId === iv.id}
                        disabled={cancellingIvId !== null && cancellingIvId !== iv.id}
                        aria-label={`Cancel interview: ${iv.vacancy.title} (#${iv.application_id})`}
                        onClick={() => handleCancelInterview(iv.id)}
                      >
                        Cancel interview
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <LoadMore
            label="interviews"
            next={interviewList.next}
            load={loadInterviews}
            append={interviewList.append}
          />
        </section>
      )}

      {/* COMPANY & VERIFICATION TAB */}
      {tab === "company" && (
        <div
          role="tabpanel"
          aria-labelledby={workspaceTabId("employer", "company")}
          className="workspace-two-col"
        >
          <section className="surface-card form-stack">
            <h2 className="card-title">Company profile</h2>
            {companyMessage && (
              <InlineNotice tone="success" role="status">
                {companyMessage}
              </InlineNotice>
            )}
            {companyError && <ErrorBanner title="Could not save company" message={companyError} />}

            <form className="form-stack" onSubmit={handleCreateOrUpdateCompany}>
              <FormField id="edit-co-name" label="Company name" required>
                <input
                  id="edit-co-name"
                  className="input"
                  value={newCompanyName}
                  onChange={(e) => setNewCompanyName(e.target.value)}
                  disabled={!activeCompany.can_manage}
                  required
                />
              </FormField>
              <div className="form-grid-2">
                <FormField id="edit-co-city" label="Headquarters city">
                  <input
                    id="edit-co-city"
                    className="input"
                    value={newCompanyCity}
                    onChange={(e) => setNewCompanyCity(e.target.value)}
                    disabled={!activeCompany.can_manage}
                  />
                </FormField>
                <FormField id="edit-co-country" label="Headquarters country">
                  <input
                    id="edit-co-country"
                    className="input"
                    value={newCompanyCountry}
                    onChange={(e) => setNewCompanyCountry(e.target.value)}
                    disabled={!activeCompany.can_manage}
                  />
                </FormField>
              </div>
              <div className="form-grid-2">
                <FormField id="edit-co-web" label="Website">
                  <input
                    id="edit-co-web"
                    type="url"
                    className="input"
                    value={newCompanyWebsite}
                    onChange={(e) => setNewCompanyWebsite(e.target.value)}
                    disabled={!activeCompany.can_manage}
                  />
                </FormField>
                <FormField id="edit-co-size" label="Company size">
                  <select
                    id="edit-co-size"
                    className="select"
                    value={newCompanySize}
                    onChange={(e) => setNewCompanySize(e.target.value)}
                    disabled={!activeCompany.can_manage}
                  >
                    {COMPANY_SIZE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>
              <FormField id="edit-co-desc" label="Description">
                <textarea
                  id="edit-co-desc"
                  rows={4}
                  className="textarea"
                  value={newCompanyDesc}
                  onChange={(e) => setNewCompanyDesc(e.target.value)}
                  disabled={!activeCompany.can_manage}
                />
              </FormField>
              {activeCompany.can_manage && (
                <div>
                  <Button type="submit" variant="primary" size="sm" loading={companyBusy}>
                    Save company details
                  </Button>
                </div>
              )}
            </form>
          </section>

          <aside className="surface-card form-stack">
            <div className="meta-row">
              <ShieldCheckIcon size={18} style={{ color: "var(--accent)" }} />
              <h2 className="card-title">Employer verification</h2>
            </div>
            <p className="text-sm muted" style={{ margin: 0 }}>
              Status: <strong>{activeCompany.verification_status}</strong> · Approval:{" "}
              <strong>{activeCompany.approval_status}</strong>
            </p>

            {verifyMessage && (
              <InlineNotice tone="success" role="status">
                {verifyMessage}
              </InlineNotice>
            )}
            {verifyError && <ErrorBanner title="Verification failed" message={verifyError} />}

            {isCompanyEligible ? (
              <InlineNotice tone="success">
                <span className="text-sm">
                  Your company is verified and approved to publish IT openings publicly.
                </span>
              </InlineNotice>
            ) : activeCompany.can_manage ? (
              <form className="form-stack" onSubmit={handleSubmitVerification}>
                <FormField id="ver-method" label="Verification evidence type">
                  <select
                    id="ver-method"
                    className="select"
                    value={verifyType}
                    onChange={(e) => setVerifyType(e.target.value as "domain" | "email")}
                  >
                    <option value="domain">Company domain (e.g. steppetech.kz)</option>
                    <option value="email">Company work email (e.g. hr@steppetech.kz)</option>
                  </select>
                </FormField>
                <FormField
                  id="ver-value"
                  label={verifyType === "domain" ? "Company domain" : "Company email"}
                  required
                >
                  <input
                    id="ver-value"
                    type={verifyType === "email" ? "email" : "text"}
                    className="input"
                    value={verifyValue}
                    onChange={(e) => setVerifyValue(e.target.value)}
                    placeholder={verifyType === "domain" ? "steppetech.kz" : "hr@steppetech.kz"}
                    required
                  />
                </FormField>
                <Button type="submit" variant="primary" size="sm" loading={verifyBusy}>
                  Submit verification evidence
                </Button>
              </form>
            ) : (
              <p className="text-sm muted" style={{ margin: 0 }}>
                Only company owners and admins can submit verification evidence.
              </p>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

export function EmployerWorkspacePage() {
  useDocumentTitle("Employer Workspace");
  return (
    <RoleGate
      requiredRole="employer"
      title="Employer workspace"
      description="Sign in with an employer account to verify your company, publish moderated early-career IT vacancies, review applicants, and schedule interviews."
    >
      <EmployerWorkspaceContent />
    </RoleGate>
  );
}
