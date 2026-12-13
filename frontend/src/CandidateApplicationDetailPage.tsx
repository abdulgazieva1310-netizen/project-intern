import { useEffect, useState } from "react";
import { formatApplicationError, loadCandidateApplication } from "./applicationApi.js";
import type { CandidateApplicationDetail } from "./applicationApi.js";
import CandidateInterviewsPanel from "./CandidateInterviewsPanel.js";

export default function CandidateApplicationDetailPage({ applicationId }: { applicationId: number }) {
  const [application, setApplication] = useState<CandidateApplicationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    loadCandidateApplication(applicationId)
      .then((result) => { if (active) setApplication(result); })
      .catch((reason: unknown) => { if (active) setError(formatApplicationError(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [applicationId]);

  return <section className="public-detail" aria-labelledby="candidate-application-detail-title">
    <a className="public-back" href="/applications/">← Back to applications</a>
    {loading ? <p className="public-state" role="status">Loading application…</p> : error ? <p className="form-error" role="alert">{error}</p> : application && <>
      <span className="eyebrow">Application status</span>
      <h1 id="candidate-application-detail-title">{application.vacancy.title}</h1>
      <p className="public-company-name">{application.vacancy.company.name}</p>
      <dl className="public-detail-facts">
        <dt>Current status</dt><dd>{application.status.replaceAll("_", " ")}</dd>
        <dt>Submitted</dt><dd>{new Date(application.submitted_at).toLocaleString()}</dd>
        <dt>CV</dt><dd>{application.cv_document.filename}</dd>
      </dl>
      <section className="public-description"><h2>Status history</h2>{application.status_history.length === 0 ? <p>No status history is available.</p> : <ol className="application-status-history">
        {application.status_history.map((event, index) => <li key={`${event.created_at}-${index}`}>
          <strong>{event.new_status.replaceAll("_", " ")}</strong>
          <time dateTime={event.created_at}>{new Date(event.created_at).toLocaleString()}</time>
        </li>)}
      </ol>}</section>
      <CandidateInterviewsPanel applicationId={application.id} />
    </>}
  </section>;
}
