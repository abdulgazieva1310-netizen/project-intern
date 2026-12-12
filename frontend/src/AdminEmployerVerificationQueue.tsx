import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  approveEmployerVerification,
  formatVerificationError,
  loadEmployerVerificationQueue,
  rejectEmployerVerification,
} from "./employerVerificationApi.js";
import type { VerificationSubmission } from "./employerVerificationApi.js";
import AdminVacancyModerationQueue from "./AdminVacancyModerationQueue.js";

interface Props {
  onSignOut: () => void;
  busy: boolean;
}

export function AdminEmployerVerificationQueueView({
  submissions,
  reasons,
  error,
  message,
  loading,
  busyId,
  busy,
  onReasonChange,
  onApprove,
  onReject,
  onSignOut,
}: {
  submissions: VerificationSubmission[];
  reasons: Record<number, string>;
  error: string;
  message: string;
  loading: boolean;
  busyId: number | null;
  busy: boolean;
  onReasonChange: (id: number, value: string) => void;
  onApprove: (id: number) => void;
  onReject: (event: FormEvent<HTMLFormElement>, id: number) => void;
  onSignOut: () => void;
}) {
  return (
    <div className="signed-in verification-panel">
      <div className="profile-heading">
        <div>
          <span className="eyebrow">Administrator</span>
          <h1 id="account-title">Employer verification</h1>
        </div>
        <button type="button" onClick={onSignOut} disabled={busy}>Sign out</button>
      </div>
      <p className="intro">Review company evidence before employers can submit vacancies.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {loading ? <p role="status">Loading review queue…</p> : submissions.length === 0 ? (
        <p role="status">No companies are waiting for verification.</p>
      ) : (
        <ul className="verification-queue">
          {submissions.map((submission) => (
            <li key={submission.id} className="verification-card">
              <h2>{submission.company_name}</h2>
              <dl>
                <dt>Company ID</dt><dd>{submission.company_id}</dd>
                {submission.email && <><dt>Company email</dt><dd>{submission.email}</dd></>}
                {submission.domain && <><dt>Company domain</dt><dd>{submission.domain}</dd></>}
                <dt>Submitted by</dt><dd>{submission.submitted_by}</dd>
                <dt>Submitted at</dt><dd><time dateTime={submission.submitted_at}>{new Date(submission.submitted_at).toLocaleString()}</time></dd>
              </dl>
              <div className="verification-actions">
                <button type="button" disabled={busyId !== null || busy} onClick={() => onApprove(submission.company_id)}>
                  {busyId === submission.company_id ? "Saving…" : "Approve company"}
                </button>
                <form onSubmit={(event) => onReject(event, submission.company_id)}>
                  <label htmlFor={`rejection-reason-${submission.company_id}`}>Rejection reason</label>
                  <textarea
                    id={`rejection-reason-${submission.company_id}`}
                    value={reasons[submission.company_id] ?? ""}
                    onChange={(event) => onReasonChange(submission.company_id, event.target.value)}
                    maxLength={2000}
                    required
                  />
                  <button type="submit" disabled={busyId !== null || busy}>
                    {busyId === submission.company_id ? "Saving…" : "Reject company"}
                  </button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}
      <AdminVacancyModerationQueue />
    </div>
  );
}

export default function AdminEmployerVerificationQueue({ onSignOut, busy }: Props) {
  const [submissions, setSubmissions] = useState<VerificationSubmission[]>([]);
  const [reasons, setReasons] = useState<Record<number, string>>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);

  async function refresh() {
    setLoading(true);
    try {
      setSubmissions(await loadEmployerVerificationQueue());
      setError("");
    } catch (reason) {
      setError(formatVerificationError(reason));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { refresh(); }, []);

  async function decide(companyId: number, action: () => Promise<unknown>, success: string) {
    setBusyId(companyId);
    setError("");
    setMessage("");
    try {
      await action();
      setMessage(success);
      setReasons((current) => { const next = { ...current }; delete next[companyId]; return next; });
      setSubmissions(await loadEmployerVerificationQueue());
    } catch (reason) {
      setError(formatVerificationError(reason));
    } finally {
      setBusyId(null);
    }
  }

  function reject(event: FormEvent<HTMLFormElement>, companyId: number) {
    event.preventDefault();
    const reason = (reasons[companyId] ?? "").trim();
    if (!reason) {
      setError("Enter a rejection reason.");
      return;
    }
    void decide(companyId, () => rejectEmployerVerification(companyId, reason), "Company verification rejected.");
  }

  return (
    <AdminEmployerVerificationQueueView
      submissions={submissions}
      reasons={reasons}
      error={error}
      message={message}
      loading={loading}
      busyId={busyId}
      busy={busy}
      onReasonChange={(id, value) => setReasons((current) => ({ ...current, [id]: value }))}
      onApprove={(id) => void decide(id, () => approveEmployerVerification(id), "Company approved for vacancy submissions.")}
      onReject={reject}
      onSignOut={onSignOut}
    />
  );
}
