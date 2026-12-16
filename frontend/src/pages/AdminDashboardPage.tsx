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
  WorkspaceTabList,
  useDocumentTitle,
  workspaceTabId,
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
type AdminDirectory = "employers" | "vacancies" | "users";

function formatDashboardStatus(status: string): string {
  return status
    .split("_")
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(" ");
}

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
  const [directoryPagination, setDirectoryPagination] = useState({
    employers: { count: 0, next: null as number | null, loading: false },
    vacancies: { count: 0, next: null as number | null, loading: false },
    users: { count: 0, next: null as number | null, loading: false },
  });
  const [directoryError, setDirectoryError] = useState<{
    directory: AdminDirectory;
    message: string;
  } | null>(null);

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
      setDirectoryPagination({
        employers: { count: empPage.count, next: empPage.next, loading: false },
        vacancies: { count: vacPage.count, next: vacPage.next, loading: false },
        users: { count: userPage.count, next: userPage.next, loading: false },
      });
      setDirectoryError(null);
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      setLoadError(formatApiError(reason, "Could not load administrator moderation dashboard."));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  const loadNextDirectoryPage = async (directory: AdminDirectory) => {
    const currentPage = directoryPagination[directory];
    if (currentPage.next === null || currentPage.loading) return;

    setDirectoryPagination((previous) => ({
      ...previous,
      [directory]: { ...previous[directory], loading: true },
    }));
    setDirectoryError(null);

    try {
      if (directory === "employers") {
        const page = await loadAdminEmployers(currentPage.next);
        setEmployers((previous) => [...previous, ...page.results]);
        setDirectoryPagination((previous) => ({
          ...previous,
          employers: { count: page.count, next: page.next, loading: true },
        }));
      } else if (directory === "vacancies") {
        const page = await loadAdminVacancies(currentPage.next);
        setAllVacancies((previous) => [...previous, ...page.results]);
        setDirectoryPagination((previous) => ({
          ...previous,
          vacancies: { count: page.count, next: page.next, loading: true },
        }));
      } else {
        const page = await loadAdminUsers(currentPage.next);
        setUsers((previous) => [...previous, ...page.results]);
        setDirectoryPagination((previous) => ({
          ...previous,
          users: { count: page.count, next: page.next, loading: true },
        }));
      }
    } catch (reason) {
      setDirectoryError({
        directory,
        message: formatApiError(reason, "Could not load the next directory page."),
      });
    } finally {
      setDirectoryPagination((previous) => ({
        ...previous,
        [directory]: { ...previous[directory], loading: false },
      }));
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    fetchAll(controller.signal);
    return () => controller.abort();
  }, [fetchAll]);

  const handleInspectVacancy = async (vacancyId: number) => {
    if (inspectBusyId !== null) return;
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
    if (actionBusyKey !== null) return;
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
    if (actionBusyKey !== null) return;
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
            <dt>Employers</dt>
            <dd className="tabular-nums">{summary.employers}</dd>
          </div>
          <div className="kpi-card">
            <dt>Users</dt>
            <dd className="tabular-nums">{summary.users}</dd>
          </div>
          {Object.entries(summary.vacancies).map(([status, count]) => (
            <div className="kpi-card" key={`vacancy-${status}`}>
              <dt>Vacancies · {formatDashboardStatus(status)}</dt>
              <dd className="tabular-nums">{count ?? 0}</dd>
            </div>
          ))}
          {Object.entries(summary.applications).map(([status, count]) => (
            <div className="kpi-card" key={`application-${status}`}>
              <dt>Applications · {formatDashboardStatus(status)}</dt>
              <dd className="tabular-nums">{count}</dd>
            </div>
          ))}
        </dl>
      )}

      {actionMessage && (
        <InlineNotice tone="success" role="status">
          {actionMessage}
        </InlineNotice>
      )}
      {actionError && <ErrorBanner title="Moderation action failed" message={actionError} />}

      <WorkspaceTabList<AdminTab>
        idPrefix="admin"
        ariaLabel="Administrator views"
        activeTab={tab}
        onSelect={setTab}
        tabs={[
          { id: "vacancies", label: `Pending vacancies (${pendingVacancies.length})` },
          { id: "verifications", label: `Employer verifications (${verifications.length})` },
          { id: "directory", label: "Platform directory" },
        ]}
      />

      {/* VACANCY MODERATION QUEUE */}
      {tab === "vacancies" && (
        <section
          role="tabpanel"
          aria-labelledby={workspaceTabId("admin", "vacancies")}
          className="form-stack"
        >
          <h2 className="visually-hidden">Pending vacancy moderation queue</h2>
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
                        aria-label={`Inspect details: ${vac.title}`}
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
                        disabled={actionBusyKey !== null && actionBusyKey !== key}
                        aria-label={`Approve & publish: ${vac.title}`}
                        onClick={() => handleVacancyDecision(vac.id, true)}
                      >
                        Approve &amp; publish
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={actionBusyKey === key}
                        disabled={actionBusyKey !== null && actionBusyKey !== key}
                        aria-label={`Reject: ${vac.title}`}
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
        <section
          role="tabpanel"
          aria-labelledby={workspaceTabId("admin", "verifications")}
          className="form-stack"
        >
          <h2 className="visually-hidden">Pending employer verification queue</h2>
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
                        disabled={actionBusyKey !== null && actionBusyKey !== key}
                        aria-label={`Verify & approve: ${sub.company_name}`}
                        onClick={() => handleEmployerDecision(sub.company_id, true)}
                      >
                        Verify &amp; approve
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={actionBusyKey === key}
                        disabled={actionBusyKey !== null && actionBusyKey !== key}
                        aria-label={`Reject: ${sub.company_name}`}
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
        <div
          role="tabpanel"
          aria-labelledby={workspaceTabId("admin", "directory")}
          className="form-stack"
          style={{ gap: "var(--space-6)" }}
        >
          <section className="surface-card form-stack">
            <h2 className="card-title">Employers ({directoryPagination.employers.count})</h2>
            <p className="text-sm muted" role="status">
              Showing {employers.length} of {directoryPagination.employers.count} employers
            </p>
            <div className="table-wrap">
              <table className="data-table">
                <caption className="visually-hidden">Platform employer directory</caption>
                <thead>
                  <tr>
                    <th scope="col">Company</th>
                    <th scope="col">Verification</th>
                    <th scope="col">Approval</th>
                    <th scope="col">Members</th>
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
            {directoryError?.directory === "employers" && (
              <ErrorBanner
                title="Could not load employers"
                message={directoryError.message}
                onRetry={() => loadNextDirectoryPage("employers")}
              />
            )}
            {directoryPagination.employers.next !== null && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={directoryPagination.employers.loading}
                onClick={() => loadNextDirectoryPage("employers")}
              >
                Load more employers
              </Button>
            )}
          </section>

          <section className="surface-card form-stack">
            <h2 className="card-title">Vacancies ({directoryPagination.vacancies.count})</h2>
            <p className="text-sm muted" role="status">
              Showing {allVacancies.length} of {directoryPagination.vacancies.count} vacancies
            </p>
            <div className="table-wrap">
              <table className="data-table">
                <caption className="visually-hidden">Platform vacancy directory</caption>
                <thead>
                  <tr>
                    <th scope="col">Vacancy</th>
                    <th scope="col">Company</th>
                    <th scope="col">Status</th>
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
            {directoryError?.directory === "vacancies" && (
              <ErrorBanner
                title="Could not load vacancies"
                message={directoryError.message}
                onRetry={() => loadNextDirectoryPage("vacancies")}
              />
            )}
            {directoryPagination.vacancies.next !== null && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={directoryPagination.vacancies.loading}
                onClick={() => loadNextDirectoryPage("vacancies")}
              >
                Load more vacancies
              </Button>
            )}
          </section>

          <section className="surface-card form-stack">
            <h2 className="card-title">Users ({directoryPagination.users.count})</h2>
            <p className="text-sm muted" role="status">
              Showing {users.length} of {directoryPagination.users.count} users
            </p>
            <div className="table-wrap">
              <table className="data-table">
                <caption className="visually-hidden">Platform user directory</caption>
                <thead>
                  <tr>
                    <th scope="col">Email</th>
                    <th scope="col">Role</th>
                    <th scope="col">Verified</th>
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
            {directoryError?.directory === "users" && (
              <ErrorBanner
                title="Could not load users"
                message={directoryError.message}
                onRetry={() => loadNextDirectoryPage("users")}
              />
            )}
            {directoryPagination.users.next !== null && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={directoryPagination.users.loading}
                onClick={() => loadNextDirectoryPage("users")}
              >
                Load more users
              </Button>
            )}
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
