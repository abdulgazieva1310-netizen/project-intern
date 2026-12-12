import { useEffect, useState } from "react";
import {
  approveVacancy,
  formatModerationError,
  loadAdminVacancyDetail,
  loadPendingVacancies,
  rejectVacancy,
} from "./vacancyModerationApi.js";
import type { AdminVacancyDetail, PendingVacancy } from "./vacancyModerationApi.js";

export function AdminVacancyModerationQueueView({
  vacancies,
  selected,
  reason,
  error,
  message,
  loading,
  busy,
  onSelect,
  onReasonChange,
  onApprove,
  onReject,
}: {
  vacancies: PendingVacancy[];
  selected: AdminVacancyDetail | null;
  reason: string;
  error: string;
  message: string;
  loading: boolean;
  busy: boolean;
  onSelect: (id: number) => void;
  onReasonChange: (value: string) => void;
  onApprove: () => void;
  onReject: () => void;
}) {
  return <section className="moderation-panel" aria-labelledby="vacancy-moderation-title">
    <h2 id="vacancy-moderation-title">Vacancy moderation</h2>
    <p>Review employer submissions before they appear in public vacancy results.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {loading ? <p role="status">Loading pending vacancies…</p> : vacancies.length === 0 ? (
      <p role="status">No vacancies are waiting for review.</p>
    ) : <ul className="moderation-queue">
      {vacancies.map((vacancy) => <li key={vacancy.id}>
        <button type="button" className="moderation-select" onClick={() => onSelect(vacancy.id)}>
          {vacancy.title || "Untitled vacancy"} · {vacancy.company_name}
        </button>
      </li>)}
    </ul>}
    {selected && <article className="moderation-detail">
      <h3>{selected.title}</h3>
      <p>{selected.company_name}</p>
      <dl>
        <dt>Description</dt><dd>{selected.description}</dd>
        <dt>Required skills</dt><dd>{selected.required_skills.join(", ") || "None listed"}</dd>
        <dt>Opportunity type</dt><dd>{selected.opportunity_type}</dd>
        <dt>Experience required</dt><dd>{selected.experience_required ? "Yes" : "No"}</dd>
        <dt>Salary</dt><dd>{selected.salary_min ?? "—"} – {selected.salary_max ?? "—"} {selected.salary_currency}</dd>
        <dt>Location</dt><dd>{[selected.city, selected.country].filter(Boolean).join(", ") || "Not specified"}</dd>
        <dt>Work format</dt><dd>{selected.work_format}</dd>
        <dt>Employment type</dt><dd>{selected.employment_type}</dd>
        <dt>Application deadline</dt><dd>{selected.application_deadline ?? "None"}</dd>
        <dt>English requirement</dt><dd>{selected.english_requirement}</dd>
        <dt>Positions</dt><dd>{selected.position_count}</dd>
        <dt>Submitted</dt><dd><time dateTime={selected.created_at}>{new Date(selected.created_at).toLocaleString()}</time></dd>
      </dl>
      {selected.moderation_history.length > 0 && <div>
        <h4>Prior moderation decisions</h4>
        <ul>{selected.moderation_history.map((decision) => <li key={decision.id}>
          {decision.action} by {decision.actor} on {new Date(decision.decided_at).toLocaleString()}{decision.reason ? `: ${decision.reason}` : ""}
        </li>)}</ul>
      </div>}
      {selected.status === "pending_review" && <div className="moderation-actions">
        <button type="button" disabled={busy} onClick={onApprove}>{busy ? "Saving…" : "Approve vacancy"}</button>
        <label htmlFor="vacancy-rejection-reason">Rejection reason (optional)</label>
        <textarea id="vacancy-rejection-reason" value={reason} maxLength={2000} onChange={(event) => onReasonChange(event.target.value)} />
        <button type="button" disabled={busy} onClick={onReject}>Reject vacancy</button>
      </div>}
    </article>}
  </section>;
}

export default function AdminVacancyModerationQueue() {
  const [vacancies, setVacancies] = useState<PendingVacancy[]>([]);
  const [selected, setSelected] = useState<AdminVacancyDetail | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setLoading(true);
    try {
      setVacancies(await loadPendingVacancies());
      setError("");
    } catch (failure) {
      setError(formatModerationError(failure));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void refresh(); }, []);

  async function select(id: number) {
    setError(""); setMessage(""); setReason("");
    try { setSelected(await loadAdminVacancyDetail(id)); }
    catch (failure) { setError(formatModerationError(failure)); }
  }

  async function decide(action: "approve" | "reject") {
    if (!selected) return;
    setBusy(true); setError(""); setMessage("");
    try {
      if (action === "approve") await approveVacancy(selected.id);
      else await rejectVacancy(selected.id, reason);
      setMessage(action === "approve" ? "Vacancy approved." : "Vacancy rejected.");
      setSelected(null); setReason("");
      await refresh();
    } catch (failure) {
      setError(formatModerationError(failure));
    } finally { setBusy(false); }
  }

  return <AdminVacancyModerationQueueView
    vacancies={vacancies} selected={selected} reason={reason} error={error}
    message={message} loading={loading} busy={busy} onSelect={(id) => void select(id)}
    onReasonChange={setReason} onApprove={() => void decide("approve")}
    onReject={() => void decide("reject")}
  />;
}
