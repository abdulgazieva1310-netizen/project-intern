import { LoadMore, usePagedList } from "../components/LoadMore.tsx";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarIcon, ExternalLinkIcon, MapPinIcon } from "../components/Icons.tsx";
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
import type { PublicVacancyDetail } from "../services/apiTypes.ts";
import {
  applicationStatusTone,
  formatApplicationStatus,
  formatDateTimeLocal,
  formatFileSize,
  loadCandidateApplicationDetail,
  loadCandidateApplications,
  loadCandidateDocuments,
  loadInterviews,
  respondToInterview,
  submitCandidateApplication,
  uploadCandidateDocument,
} from "../services/candidateService.ts";
import type {
  CandidateApplication,
  CandidateDocument,
  InterviewItem,
} from "../services/candidateService.ts";
import { formatApiError } from "../services/httpClient.ts";
import { loadPublicVacancy, requiresExternalApplication } from "../services/vacancyService.ts";

type CandidateTab = "applications" | "interviews";

function CandidateApplicationsContent() {
  const [searchParams, setSearchParams] = useSearchParams();
  const applyParam = Number(searchParams.get("apply"));
  const applyVacancyId = Number.isInteger(applyParam) && applyParam > 0 ? applyParam : null;
  const requestedTab = searchParams.get("tab") === "interviews" ? "interviews" : null;

  const [tab, setTab] = useState<CandidateTab>(requestedTab ?? "applications");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const applicationList = usePagedList<CandidateApplication>();
  const interviewList = usePagedList<InterviewItem>();
  const { results: applications, replace: setApplications } = applicationList;
  const { results: interviews, replace: setInterviews } = interviewList;
  const [documents, setDocuments] = useState<readonly CandidateDocument[]>([]);

  // Apply panel state when ?apply=<id>
  const [applyVacancy, setApplyVacancy] = useState<PublicVacancyDetail | null>(null);
  const [selectedCvId, setSelectedCvId] = useState<string>("");
  const [portfolioText, setPortfolioText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [failedCv, setFailedCv] = useState<File | null>(null);
  const [uploadingCv, setUploadingCv] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [submittedConfirmation, setSubmittedConfirmation] = useState<CandidateApplication | null>(
    null,
  );
  const quickUploadRef = useRef<HTMLInputElement | null>(null);

  // Expanded application status history
  const [expandedAppId, setExpandedAppId] = useState<number | null>(null);
  const [historyMap, setHistoryMap] = useState<Record<number, CandidateApplication>>({});
  const [historyLoadingId, setHistoryLoadingId] = useState<number | null>(null);

  // Interview response busy/error
  const [respondingId, setRespondingId] = useState<number | null>(null);
  const [interviewError, setInterviewError] = useState<string | null>(null);

  const fetchWorkspace = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setLoadError(null);
      try {
        const [appsPage, interviewsPage, docs] = await Promise.all([
          loadCandidateApplications(1, signal),
          loadInterviews(1, signal),
          loadCandidateDocuments(signal),
        ]);
        if (signal?.aborted) return;
        setApplications(appsPage);
        setInterviews(interviewsPage);
        setDocuments(docs);
        setSelectedCvId((prev) => prev || (docs.length > 0 ? String(docs[0].id) : ""));
      } catch (reason) {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setLoadError(formatApiError(reason, "Could not load your applications and interviews."));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [setApplications, setInterviews],
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchWorkspace(controller.signal);
    return () => controller.abort();
  }, [fetchWorkspace]);

  const selectTab = useCallback(
    (nextTab: CandidateTab) => {
      setTab(nextTab);
      if (searchParams.has("tab")) {
        const nextParams = new URLSearchParams(searchParams);
        if (nextTab === "interviews") {
          nextParams.set("tab", "interviews");
        } else {
          nextParams.delete("tab");
        }
        setSearchParams(nextParams, { replace: true });
      }
    },
    [searchParams, setSearchParams],
  );

  useEffect(() => {
    if (requestedTab === "interviews") {
      setTab("interviews");
    } else if (searchParams.get("tab") === "applications") {
      setTab("applications");
    }
  }, [requestedTab, searchParams]);

  useEffect(() => {
    setApplyVacancy(null);
    setFailedCv(null);
    setApplyError(null);
    if (!applyVacancyId) return;
    const controller = new AbortController();
    loadPublicVacancy(applyVacancyId, controller.signal)
      .then((vacancy) => {
        if (controller.signal.aborted) return;
        if (vacancy.is_demo) {
          setApplyError(
            "Demo vacancies are for CV ranking and AI assessment only and do not accept applications.",
          );
          return;
        }
        if (requiresExternalApplication(vacancy)) {
          setApplyError("Direct applications are unavailable for this external listing.");
          return;
        }
        setApplyVacancy(vacancy);
      })
      .catch((reason) => {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setApplyError(formatApiError(reason, "Could not load the selected vacancy."));
        }
      });
    return () => controller.abort();
  }, [applyVacancyId]);

  const handleQuickUploadCv = async (file: File | undefined) => {
    if (!file) return;
    setFailedCv(null);
    setUploadingCv(true);
    setApplyError(null);
    try {
      const uploaded = await uploadCandidateDocument(file);
      setDocuments((prev) => [uploaded, ...prev]);
      setSelectedCvId(String(uploaded.id));
      if (quickUploadRef.current) quickUploadRef.current.value = "";
    } catch (reason) {
      setFailedCv(file);
      setApplyError(
        formatApiError(reason, "CV upload failed. Upload a valid PDF or DOCX up to 10 MB."),
      );
    } finally {
      setUploadingCv(false);
    }
  };

  const handleApplySubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!applyVacancy || submitting) return;
    const cvId = Number(selectedCvId);
    if (!Number.isInteger(cvId) || cvId <= 0) {
      setApplyError("Select or upload a CV before submitting your application.");
      return;
    }

    const links = portfolioText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    setSubmitting(true);
    setApplyError(null);
    try {
      const created = await submitCandidateApplication({
        vacancy_id: applyVacancy.id,
        cv_document_id: cvId,
        portfolio_links: links,
      });
      setSubmittedConfirmation(created);
      applicationList.prepend(created);
      setPortfolioText("");
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("apply");
      setSearchParams(nextParams, { replace: true });
      setApplyVacancy(null);
    } catch (reason) {
      setApplyError(
        formatApiError(
          reason,
          "Could not submit your application. Your selections and links are preserved.",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const toggleHistory = async (applicationId: number) => {
    if (expandedAppId === applicationId) {
      setExpandedAppId(null);
      return;
    }
    setExpandedAppId(applicationId);
    if (historyMap[applicationId]) return;
    setHistoryLoadingId(applicationId);
    try {
      const detail = await loadCandidateApplicationDetail(applicationId);
      setHistoryMap((prev) => ({ ...prev, [applicationId]: detail }));
    } catch {
      // Keep base row visible even if detail fetch fails
    } finally {
      setHistoryLoadingId(null);
    }
  };

  const handleInterviewRespond = async (
    interviewId: number,
    decision: "accepted" | "declined",
  ) => {
    if (respondingId !== null) return;
    setRespondingId(interviewId);
    setInterviewError(null);
    try {
      const updated = await respondToInterview(interviewId, decision);
      interviewList.update(interviewId, updated);
    } catch (reason) {
      setInterviewError(formatApiError(reason, "Could not update interview response."));
    } finally {
      setRespondingId(null);
    }
  };

  if (loading) {
    return <LoadingState label="Loading your applications and interviews..." />;
  }

  if (loadError) {
    return (
      <ErrorBanner
        title="Could not load applications"
        message={loadError}
        onRetry={() => fetchWorkspace()}
      />
    );
  }

  const pendingInterviews = interviews.filter(
    (item) => !item.is_cancelled && item.response_status === "pending",
  ).length;

  return (
    <div className="form-stack" style={{ gap: "var(--space-6)" }}>
      <header className="workspace-header">
        <div>
          <h1 id="main-content" tabIndex={-1} className="page-title">
            My applications &amp; interviews
          </h1>
          <p className="muted text-sm" style={{ margin: "6px 0 0" }}>
            Track every submitted application, inspect immutable status history, and respond to
            interview invitations in your local timezone.
          </p>
        </div>
        <div className="notice-actions" style={{ marginTop: 0 }}>
          <Link to="/notifications" className="btn btn-secondary btn-sm">
            Notifications
          </Link>
          <Link to="/candidate/profile" className="btn btn-secondary btn-sm">
            Profile &amp; CVs
          </Link>
          <Link to="/vacancies" className="btn btn-primary btn-sm">
            Search vacancies
          </Link>
        </div>
      </header>

      {submittedConfirmation && (
        <InlineNotice tone="success" title="Application submitted" role="status">
          <p className="text-sm" style={{ margin: "0 0 8px" }}>
            Your application for <strong>{submittedConfirmation.vacancy.title}</strong> at{" "}
            <strong>{submittedConfirmation.vacancy.company.name}</strong> has been sent with{" "}
            <strong>{submittedConfirmation.cv_document.filename}</strong>.
          </p>
          <div className="notice-actions">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                selectTab("applications");
                toggleHistory(submittedConfirmation.id);
              }}
            >
              View application status
            </Button>
          </div>
        </InlineNotice>
      )}

      {/* Direct Application Submission Panel (triggered by Apply with CV on Vacancy Detail) */}
      {applyVacancyId && !applyVacancy && applyError && (
        <div>
          <ErrorBanner title="Cannot open application" message={applyError} />
          <Link to={`/vacancies/${applyVacancyId}`}>Back to vacancy</Link>
        </div>
      )}
      {applyVacancy && (
        <section className="surface-card auth-card form-stack" aria-labelledby="apply-heading">
          <div className="section-header-row">
            <div>
              <StatusBadge tone="accent">Direct application</StatusBadge>
              <h2 id="apply-heading" className="section-title" style={{ marginTop: 8 }}>
                Apply to {applyVacancy.title}
              </h2>
              <p className="text-sm muted" style={{ margin: "4px 0 0" }}>
                {applyVacancy.company.name} · {applyVacancy.city}, {applyVacancy.country}
              </p>
            </div>
            <Link to={`/vacancies/${applyVacancy.id}`} className="btn btn-ghost btn-sm">
              Back to vacancy
            </Link>
          </div>

          {applyError && <ErrorBanner title="Application submission issue" message={applyError} onRetry={failedCv ? () => handleQuickUploadCv(failedCv) : undefined} />}

          <form className="form-stack" onSubmit={handleApplySubmit}>
            <FormField
              id="apply-cv-select"
              label="Select private CV"
              hint="Only this employer's authorized team can access the CV you attach."
              required
            >
              {documents.length > 0 ? (
                <select
                  id="apply-cv-select"
                  className="select"
                  value={selectedCvId}
                  onChange={(e) => setSelectedCvId(e.target.value)}
                  required
                >
                  {documents.map((doc) => (
                    <option key={doc.id} value={String(doc.id)}>
                      {doc.filename} ({formatFileSize(doc.size)})
                    </option>
                  ))}
                </select>
              ) : (
                <InlineNotice tone="info">
                  <span className="text-sm">
                    You have not uploaded a CV yet. Upload a PDF or DOCX below to continue.
                  </span>
                </InlineNotice>
              )}
            </FormField>

            <div>
              <input
                ref={quickUploadRef}
                type="file"
                aria-label="Upload PDF or DOCX CV"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="visually-hidden"
                onChange={(e) => {
                  void handleQuickUploadCv(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={uploadingCv}
                onClick={() => quickUploadRef.current?.click()}
              >
                {documents.length > 0 ? "Upload a different PDF/DOCX" : "Upload PDF or DOCX CV"}
              </Button>
            </div>

            <FormField
              id="apply-links"
              label="Portfolio or GitHub links (optional)"
              hint="One absolute https:// URL per line (up to 10 links)."
            >
              <textarea
                id="apply-links"
                rows={3}
                className="textarea"
                value={portfolioText}
                onChange={(e) => setPortfolioText(e.target.value)}
                placeholder={"https://github.com/username\nhttps://portfolio.example.com"}
              />
            </FormField>

            <div className="notice-actions">
              <Button
                type="submit"
                variant="primary"
                loading={submitting}
                disabled={uploadingCv || documents.length === 0}
              >
                Submit application
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  const nextParams = new URLSearchParams(searchParams);
                  nextParams.delete("apply");
                  setSearchParams(nextParams, { replace: true });
                  setApplyVacancy(null);
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        </section>
      )}

      <WorkspaceTabList<CandidateTab>
        idPrefix="candidate-apps"
        ariaLabel="Applications and interviews"
        activeTab={tab}
        onSelect={selectTab}
        tabs={[
          { id: "applications", label: `Applications (${applicationList.count})` },
          {
            id: "interviews",
            label: (
              <>
                <span>Interviews ({interviewList.count})</span>
                {pendingInterviews > 0 && (
                  <span className="tab-pill-count tabular-nums">
                    {pendingInterviews}
                    {interviewList.next ? "+" : ""} pending
                  </span>
                )}
              </>
            ),
          },
        ]}
      />

      {tab === "applications" && (
        <section
          role="tabpanel"
          aria-labelledby={workspaceTabId("candidate-apps", "applications")}
          className="form-stack"
        >
          <h2 className="visually-hidden">Submitted applications</h2>
          {applications.length === 0 ? (
            <EmptyState
              title="No applications submitted yet"
              description="Explore verified IT internships and junior roles, inspect your skill fit, and apply directly with your CV."
              action={
                <Link to="/vacancies" className="btn btn-primary btn-sm">
                  Browse open roles
                </Link>
              }
            />
          ) : (
            <ul className="vacancy-feed" role="list">
              {applications.map((app) => {
                const isExpanded = expandedAppId === app.id;
                const detail = historyMap[app.id];
                return (
                  <li key={app.id} className="surface-card form-stack">
                    <div className="entity-row">
                      <div className="entity-row-main">
                        <div className="meta-row">
                          <StatusBadge tone={applicationStatusTone(app.status)}>
                            {formatApplicationStatus(app.status)}
                          </StatusBadge>
                          <span className="text-sm muted tabular-nums">
                            Submitted {formatDateTimeLocal(app.submitted_at)}
                          </span>
                        </div>
                        <h3 className="card-title" style={{ marginTop: 4 }}>
                          <Link
                            to={`/vacancies/${app.vacancy.id}`}
                            className="vacancy-title-link"
                          >
                            {app.vacancy.title}
                          </Link>
                        </h3>
                        <span className="text-sm muted">
                          {app.vacancy.company.name} · CV: {app.cv_document.filename}
                        </span>
                      </div>

                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        aria-expanded={isExpanded}
                        aria-label={
                          isExpanded
                            ? `Hide timeline for ${app.vacancy.title}`
                            : `Status history for ${app.vacancy.title}`
                        }
                        onClick={() => toggleHistory(app.id)}
                      >
                        {isExpanded ? "Hide timeline" : "Status history"}
                      </Button>
                    </div>

                    {isExpanded && (
                      <div className="timeline-box">
                        {historyLoadingId === app.id ? (
                          <span className="text-sm muted">Loading status history...</span>
                        ) : detail?.status_history && detail.status_history.length > 0 ? (
                          <ol className="status-timeline">
                            {detail.status_history.map((event, idx) => (
                              <li key={`${event.created_at}-${idx}`} className="status-timeline-item">
                                <span className="timeline-dot" aria-hidden="true" />
                                <div>
                                  <strong className="text-sm">
                                    {formatApplicationStatus(event.new_status)}
                                  </strong>
                                  <span className="text-sm muted" style={{ marginInlineStart: 8 }}>
                                    {formatDateTimeLocal(event.created_at)}
                                  </span>
                                </div>
                              </li>
                            ))}
                          </ol>
                        ) : (
                          <span className="text-sm muted">
                            Status: {formatApplicationStatus(app.status)}
                          </span>
                        )}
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
            load={loadCandidateApplications}
            append={applicationList.append}
          />
        </section>
      )}

      {tab === "interviews" && (
        <section
          role="tabpanel"
          aria-labelledby={workspaceTabId("candidate-apps", "interviews")}
          className="form-stack"
        >
          <h2 className="visually-hidden">Interview schedule</h2>
          {interviewError && <ErrorBanner title="Interview update failed" message={interviewError} />}

          {interviews.length === 0 ? (
            <EmptyState
              title="No interviews scheduled yet"
              description="When an employer proposes an interview for one of your applications, you can confirm or decline it here."
            />
          ) : (
            <ul className="vacancy-feed" role="list">
              {interviews.map((iv) => (
                <li key={iv.id} className="surface-card form-stack">
                  <div className="entity-row">
                    <div className="entity-row-main">
                      <div className="meta-row">
                        {iv.is_cancelled ? (
                          <StatusBadge tone="danger">Cancelled</StatusBadge>
                        ) : (
                          <StatusBadge
                            tone={
                              iv.response_status === "accepted"
                                ? "success"
                                : iv.response_status === "declined"
                                  ? "danger"
                                  : "warning"
                            }
                          >
                            {iv.response_status === "accepted"
                              ? "Accepted"
                              : iv.response_status === "declined"
                                ? "Declined"
                                : "Awaiting your response"}
                          </StatusBadge>
                        )}
                        <span className="text-sm muted">Scheduled timezone: {iv.timezone_name}</span>
                      </div>
                      <h3 className="card-title" style={{ marginTop: 4 }}>
                        {iv.vacancy.title}
                      </h3>
                      <div className="vacancy-card-subline">
                        <span className="inline-meta tabular-nums">
                          <CalendarIcon size={14} />
                          <span>
                            {formatDateTimeLocal(iv.start_at, undefined, true)} –{" "}
                            {formatDateTimeLocal(iv.end_at, undefined, true)}
                          </span>
                        </span>
                        {iv.location && (
                          <span className="inline-meta">
                            <MapPinIcon size={14} />
                            <span>{iv.location}</span>
                          </span>
                        )}
                        {iv.meeting_url && (
                          <a
                            href={iv.meeting_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-ext-link text-sm"
                          >
                            <span>Join meeting</span>
                            <ExternalLinkIcon size={13} />
                          </a>
                        )}
                      </div>
                      {iv.notes && (
                        <p className="text-sm muted" style={{ margin: "6px 0 0" }}>
                          {iv.notes}
                        </p>
                      )}
                    </div>

                    {!iv.is_cancelled && iv.response_status === "pending" && (
                      <div className="notice-actions" style={{ marginTop: 0 }}>
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          loading={respondingId === iv.id}
                          onClick={() => handleInterviewRespond(iv.id, "accepted")}
                        >
                          Accept
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          loading={respondingId === iv.id}
                          onClick={() => handleInterviewRespond(iv.id, "declined")}
                        >
                          Decline
                        </Button>
                      </div>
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
    </div>
  );
}

export function CandidateApplicationsPage() {
  useDocumentTitle("My Applications & Interviews");
  return (
    <RoleGate
      requiredRole="candidate"
      title="My applications & interviews"
      description="Sign in with a candidate account to submit applications with your private CV, track status updates, and confirm interview times."
    >
      <CandidateApplicationsContent />
    </RoleGate>
  );
}
