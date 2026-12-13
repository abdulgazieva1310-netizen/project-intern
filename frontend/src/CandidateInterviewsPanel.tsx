import { useEffect, useState } from "react";
import { formatInterviewError, loadInterviews, respondToInterview } from "./interviewApi.js";
import type { Interview, InterviewPage } from "./interviewApi.js";

const EMPTY_PAGE: InterviewPage = { count: 0, page: 1, page_size: 20, next: null, previous: null, results: [] };

export default function CandidateInterviewsPanel({ applicationId }: { applicationId: number }) {
  const [page, setPage] = useState(EMPTY_PAGE);
  const [loading, setLoading] = useState(true);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [error, setError] = useState("");

  async function refresh() {
    setPage(await loadInterviews({ applicationId }));
  }

  useEffect(() => {
    let active = true;
    loadInterviews({ applicationId })
      .then((result) => { if (active) setPage(result); })
      .catch((reason: unknown) => { if (active) setError(formatInterviewError(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [applicationId]);

  async function respond(interview: Interview, responseStatus: "accepted" | "declined") {
    setPendingId(interview.id);
    setError("");
    try {
      await respondToInterview(interview.id, responseStatus);
      await refresh();
    } catch (reason) {
      setError(formatInterviewError(reason));
    } finally {
      setPendingId(null);
    }
  }

  return <section className="public-description candidate-interviews" aria-labelledby={`candidate-interviews-${applicationId}`}>
    <h2 id={`candidate-interviews-${applicationId}`}>Interviews</h2>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading ? <p role="status">Loading interviews…</p> : page.results.length === 0 ? <p>No interview invitations yet.</p> : <ul className="candidate-interview-list">
      {page.results.map((interview) => <li key={interview.id}>
        <strong>{new Date(interview.start_at).toLocaleString()} – {new Date(interview.end_at).toLocaleTimeString()}</strong>
        <span>Response: {interview.response_status}{interview.is_cancelled ? " · cancelled" : ""}</span>
        <span>{interview.meeting_url || interview.location}</span>
        {interview.notes && <span>{interview.notes}</span>}
        {!interview.is_cancelled && interview.response_status === "pending" && <div className="interview-actions">
          <button type="button" disabled={pendingId === interview.id} onClick={() => void respond(interview, "accepted")}>Accept</button>
          <button type="button" disabled={pendingId === interview.id} onClick={() => void respond(interview, "declined")}>Decline</button>
        </div>}
      </li>)}
    </ul>}
  </section>;
}
