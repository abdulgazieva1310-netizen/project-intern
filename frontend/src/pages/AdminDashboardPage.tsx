import { useCallback, useEffect, useState } from "react";
import { RoleGate } from "../components/RoleGate.tsx";
import {
  Button,
  EmptyState,
  ErrorBanner,
  FormField,
  InlineNotice,
  LoadingState,
  StatusBadge,
  useDocumentTitle,
} from "../components/ui.tsx";
import {
  approveAdminEmployer,
  approveAdminVacancy,
  loadAdminDashboardSummary,
  loadAdminEmployers,
  loadAdminPendingVacancies,
  loadAdminUsers,
  loadAdminVacancies,
  loadAdminVacancyDetail,
  loadAdminVerificationQueue,
  rejectAdminEmployer,
  rejectAdminVacancy,
} from "../services/adminService.ts";
import type {
  AdminDashboardEmployer,
  AdminDashboardSummary,
  AdminDashboardUser,
  AdminDashboardVacancyRow,
  AdminPendingVacancyRow,
  AdminVacancyDetail,
} from "../services/adminService.ts";
import { formatDateTimeLocal } from "../services/candidateService.ts";
import {
  formatVacancyStatus,
  vacancyStatusTone,
} from "../services/employerService.ts";
import type { VerificationSubmissionResponse } from "../services/employerService.ts";
import { formatApiError } from "../services/httpClient.ts";

type AdminTab = "vacancies" | "verifications" | "directory";

function AdminDashboardContent() {
  const [tab, setTab] = useState<AdminTab>("vacancies");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [summary, setSummary] = useState<AdminDashboardSummary | null>(null);
  const [pendingVacancies, setPendingVacancies] = useState<readonly AdminPendingVacancyRow[]>([]);
  const [verifications, setVerifications] = useState<readonly VerificationSubmissionResponse[]>([]);
  const [employers, setEmployers] = useState<readonly AdminDashboardEmployer[]>([]);
  const [allVacancies, setAllVacancies] = useState<readonly AdminDashboardVacancyRow[]>([]);
  const [users, setUsers] = useState<readonly AdminDashboardUser[]>([]);

  // Inspection & moderation action state
  const [inspectedVacancy, setInspectedVacancy] = useState<AdminVacancyDetail | null>(null);
  const [inspectBusyId, setInspectBusyId] = useState<number | null>(null);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [actionBusyKey, setActionBusyKey] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchAll = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError(null);
    try {
      const [sum, pending, verQueue, empPage, vacPage, userPage] = await Promise.all([
        loadAdminDashboardSummary(signal),
        loadAdminPendingVacancies(signal),
        loadAdminVerificationQueue(signal),
        loadAdminEmployers(1, signal),
        loadAdminVacancies(1, signal),
        loadAdminUsers(1, signal),
      ]);
      setSummary(sum);
      setPendingVacancies(pending);
      setVerifications(verQueue);
      setEmployers(empPage.results);
      setAllVacancies(vacPage.results);
      setUsers(userPage.results);
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      setLoadError(formatApiError(reason, "Could not load administrator moderation dashboard."));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchAll(controller.signal);
    return () => controller.abort();
  }, [fetchAll]);

  const handleInspectVacancy = async (vacancyId: number) => {
    setInspectBusyId(vacancyId);
    setActionError(null);
    try {
      setInspectedVacancy(await loadAdminVacancyDetail(vacancyId));
    } catch (reason) {
      setActionError(formatApiError(reason, "Could not load vacancy details."));
    } finally {
      setInspectBusyId(null);
    }
  };

  const handleVacancyDecision = async (vacancyId: number, approve: boolean) => {
    const key = `vac-${vacancyId}`;
    setActionBusyKey(key);
    setActionError(null);
    setActionMessage(null);
    try {
      if (approve) {
        await approveAdminVacancy(vacancyId);
        setActionMessage(`Vacancy #${vacancyId} approved and published.`);
      } else {
        await rejectAdminVacancy(vacancyId, (rejectReasons[key] ?? "").trim());
        setActionMessage(`Vacancy #${vacancyId} rejected with moderation feedback.`);
      }
      if (inspectedVacancy?.id === vacancyId) setInspectedVacancy(null);
      await fetchAll();
    } catch (reason) {
      setActionError(formatApiError(reason, "Could not record vacancy moderation decision."));
    } finally {
      setActionBusyKey(null);
    }
  };

  const handleEmployerDecision = async (companyId: number, approve: boolean) => {
    const key = `emp-${companyId}`;
    setActionBusyKey(key);
    setActionError(null);
    setActionMessage(null);
    try {
      if (approve) {
        await approveAdminEmployer(companyId);
        setActionMessage(`Company #${companyId} verified and approved.`);
      } else {
        const reason = (rejectReasons[key] ?? "").trim();
        if (!reason) {
          setActionError("A rejection reason is required when rejecting employer verification.");
          return;
        }
        await rejectAdminEmployer(companyId, reason);
        setActionMessage(`Company #${companyId} verification rejected.`);
      }
      await fetchAll();
    } catch (reason) {
      setActionError(formatApiError(reason, "Could not record employer verification decision."));
    } finally {
      setActionBusyKey(null);
    }
  };

  if (loading) {
    return <LoadingState label="Loading administrator moderation dashboard..." />;
  }

  if (loadError) {
    return (
      <ErrorBanner
        title="Could not load admin dashboard"
        message={loadError}
        onRetry={() => fetchAll()}
      />
    );
  }

  const totalApplications = summary
    ? Object.values(summary.applications).reduce((sum, n) => sum + n, 0)
    : 0;

  return (
    <div className="form-stack" style={{ gap: "var(--space-6)" }}>
      <header className="workspace-header">
        <div>
          <StatusBadge tone="accent">Administrator moderation</StatusBadge>
          <h1 id="main-content" tabIndex={-1} className="page-title" style={{ marginTop: 8 }}>
            Moderation &amp; platform overview
          </h1>
          <p className="muted text-sm" style={{ margin: "6px 0 0" }}>
            Review pending vacancies, verify employer domains, and monitor platform counts without
            exposing private candidate profiles or CVs.
          </p>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={() => fetchAll()}>
          Refresh queues
        </Button>
      </header>

      {summary && (
        <dl className="kpi-grid">
          <div className="kpi-card">
            <dt>Pending vacancies</dt>
            <dd className="tabular-nums">{summary.vacancies.pending_review ?? 0}</dd>
          </div>
          <div className="kpi-card">
            <dt>Approved vacancies</dt>
            <dd className="tabular-nums">{summary.vacancies.approved ?? 0}</dd>
          </div>
          <div className="kpi-card">
            <dt>Employers</dt>
            <dd className="tabular-nums">{summary.employers}</dd>
          </div>
          <div className="kpi-card">
            <dt>Users</dt>
            <dd className="tabular-nums">{summary.users}</dd>
          </div>
          <div className="kpi-card">
            <dt>Applications</dt>
            <dd className="tabular-nums">{totalApplications}</dd>
          </div>
        </dl>
      )}

      {actionMessage && (
        <InlineNotice tone="success" role="status">
          {actionMessage}
        </InlineNotice>
      )}
      {actionError && <ErrorBanner title="Moderation action failed" message={actionError} />}

      <div className="workspace-tabs" role="tablist" aria-label="Administrator views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "vacancies"}
          className={`workspace-tab${tab === "vacancies" ? " is-active" : ""}`}
          onClick={() => setTab("vacancies")}
        >
          Pending vacancies ({pendingVacancies.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "verifications"}
          className={`workspace-tab${tab === "verifications" ? " is-active" : ""}`}
          onClick={() => setTab("verifications")}
        >
          Employer verifications ({verifications.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "directory"}
          className={`workspace-tab${tab === "directory" ? " is-active" : ""}`}
          onClick={() => setTab("directory")}
        >
          Platform directory
        </button>
      </div>

      {/* VACANCY MODERATION QUEUE */}
      {tab === "vacancies" && (
        <section className="form-stack">
          {inspectedVacancy && (
            <article className="surface-card auth-card form-stack">
              <div className="section-header-row">
                <div>
                  <StatusBadge tone="accent">Inspecting vacancy #{inspectedVacancy.id}</StatusBadge>
                  <h2 className="section-title" style={{ marginTop: 6 }}>
                    {inspectedVacancy.title}
                  </h2>
                  <p className="text-sm muted" style={{ margin: "4px 0 0" }}>
                    {inspectedVacancy.company_name} · {inspectedVacancy.city},{" "}
                    {inspectedVacancy.country}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setInspectedVacancy(null)}
                >
                  Close
                </Button>
              </div>
              <p className="detail-description">{inspectedVacancy.description}</p>
              {inspectedVacancy.required_skills.length > 0 && (
                <ul className="skill-tags" role="list">
                  {inspectedVacancy.required_skills.map((skill) => (
                    <li key={skill}>
                      <span className="skill-pill">{skill}</span>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          )}

          {pendingVacancies.length === 0 ? (
            <EmptyState
              title="No pending vacancies"
              description="All submitted employer vacancies have been reviewed."
            />
          ) : (
            <ul className="vacancy-feed" role="list">
              {pendingVacancies.map((vac) => {
                const key = `vac-${vac.id}`;
                return (
                  <li key={vac.id} className="surface-card form-stack">
                    <div className="entity-row">
                      <div className="entity-row-main">
                        <strong>{vac.title}</strong>
                        <span className="text-sm muted">
                          {vac.company_name} · Submitted {formatDateTimeLocal(vac.updated_at)}
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={inspectBusyId === vac.id}
                        onClick={() => handleInspectVacancy(vac.id)}
                      >
                        Inspect details
                      </Button>
                    </div>

                    <FormField id={`reason-${key}`} label="Rejection reason (optional for reject)">
                      <input
                        id={`reason-${key}`}
                        className="input"
                        value={rejectReasons[key] ?? ""}
                        onChange={(e) =>
                          setRejectReasons((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        placeholder="Explain requested changes if rejecting"
                      />
                    </FormField>

                    <div className="notice-actions">
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        loading={actionBusyKey === key}
                        onClick={() => handleVacancyDecision(vac.id, true)}
                      >
                        Approve &amp; publish
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={actionBusyKey === key}
                        onClick={() => handleVacancyDecision(vac.id, false)}
                      >
                        Reject
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* EMPLOYER VERIFICATION QUEUE */}
      {tab === "verifications" && (
        <section className="form-stack">
          {verifications.length === 0 ? (
            <EmptyState
              title="No pending employer verifications"
              description="All submitted company domain and email verification requests have been reviewed."
            />
          ) : (
            <ul className="vacancy-feed" role="list">
              {verifications.map((sub) => {
                const key = `emp-${sub.company_id}`;
                return (
                  <li key={sub.id} className="surface-card form-stack">
                    <div className="entity-row">
                      <div className="entity-row-main">
                        <strong>{sub.company_name}</strong>
                        <span className="text-sm muted">
                          Evidence: {sub.domain || sub.email} · Submitted by {sub.submitted_by} on{" "}
                          {formatDateTimeLocal(sub.submitted_at)}
                        </span>
                      </div>
                      <StatusBadge tone="warning">Pending review</StatusBadge>
                    </div>

                    <FormField id={`reason-${key}`} label="Rejection reason (required if rejecting)">
                      <input
                        id={`reason-${key}`}
                        className="input"
                        value={rejectReasons[key] ?? ""}
                        onChange={(e) =>
                          setRejectReasons((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        placeholder="Explain why verification evidence could not be accepted"
                      />
                    </FormField>

                    <div className="notice-actions">
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        loading={actionBusyKey === key}
                        onClick={() => handleEmployerDecision(sub.company_id, true)}
                      >
                        Verify &amp; approve
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={actionBusyKey === key}
                        onClick={() => handleEmployerDecision(sub.company_id, false)}
                      >
                        Reject
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* PLATFORM DIRECTORY */}
      {tab === "directory" && (
        <div className="form-stack" style={{ gap: "var(--space-6)" }}>
          <section className="surface-card form-stack">
            <h2 className="card-title">Employers ({employers.length})</h2>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Company</th>
                    <th>Verification</th>
                    <th>Approval</th>
                    <th>Members</th>
                  </tr>
                </thead>
                <tbody>
                  {employers.map((emp) => (
                    <tr key={emp.id}>
                      <td><strong>{emp.name}</strong></td>
                      <td><StatusBadge>{emp.verification_status}</StatusBadge></td>
                      <td>
                        <StatusBadge tone={emp.approval_status === "approved" ? "success" : "neutral"}>
                          {emp.approval_status}
                        </StatusBadge>
                      </td>
                      <td className="tabular-nums">{emp.active_member_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="surface-card form-stack">
            <h2 className="card-title">Vacancies ({allVacancies.length})</h2>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Vacancy</th>
                    <th>Company</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {allVacancies.map((vac) => (
                    <tr key={vac.id}>
                      <td><strong>{vac.title || "Untitled draft"}</strong></td>
                      <td>{vac.company.name}</td>
                      <td>
                        <StatusBadge tone={vacancyStatusTone(vac.status)}>
                          {formatVacancyStatus(vac.status)}
                        </StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="surface-card form-stack">
            <h2 className="card-title">Users ({users.length})</h2>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Verified</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td>{u.email}</td>
                      <td><StatusBadge>{u.role}</StatusBadge></td>
                      <td>{u.email_verified ? "Yes" : "No"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export function AdminDashboardPage() {
  useDocumentTitle("Administrator Moderation");
  return (
    <RoleGate
      requiredRole="administrator"
      title="Administrator moderation"
      description="Sign in with an administrator account to moderate submitted vacancies, verify employer companies, and inspect platform summaries."
    >
      <AdminDashboardContent />
    </RoleGate>
  );
}
