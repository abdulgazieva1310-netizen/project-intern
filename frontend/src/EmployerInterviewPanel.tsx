import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  cancelInterview,
  formatInterviewError,
  loadInterviews,
  proposeInterview,
  updateInterview,
} from "./interviewApi.js";
import type { Interview, InterviewPage } from "./interviewApi.js";

const EMPTY_PAGE: InterviewPage = { count: 0, page: 1, page_size: 20, next: null, previous: null, results: [] };
const EMPTY_FORM = { start_at: "", end_at: "", timezone_name: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", meeting_url: "", location: "", notes: "" };

function localInputValue(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export default function EmployerInterviewPanel({ companyId, applicationId }: { companyId: number; applicationId: number }) {
  const [page, setPage] = useState(EMPTY_PAGE);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editing, setEditing] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    loadInterviews({ applicationId })
      .then((result) => { if (active) setPage(result); })
      .catch((reason: unknown) => { if (active) setError(formatInterviewError(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [applicationId, refresh]);

  function edit(interview: Interview) {
    setEditing(interview.id);
    setForm({
      start_at: localInputValue(interview.start_at),
      end_at: localInputValue(interview.end_at),
      timezone_name: interview.timezone_name,
      meeting_url: interview.meeting_url,
      location: interview.location,
      notes: interview.notes,
    });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    const payload = {
      ...form,
      start_at: new Date(form.start_at).toISOString(),
      end_at: new Date(form.end_at).toISOString(),
    };
    try {
      if (editing == null) await proposeInterview(companyId, applicationId, payload);
      else await updateInterview(companyId, editing, payload);
      setEditing(null);
      setForm(EMPTY_FORM);
      setRefresh((value) => value + 1);
    } catch (reason) {
      setError(formatInterviewError(reason));
    } finally {
      setPending(false);
    }
  }

  async function cancel(interview: Interview) {
    setPending(true);
    setError("");
    try {
      await cancelInterview(companyId, interview.id);
      setRefresh((value) => value + 1);
    } catch (reason) {
      setError(formatInterviewError(reason));
    } finally {
      setPending(false);
    }
  }

  return <details className="interview-panel">
    <summary>Interviews ({loading ? "…" : page.count})</summary>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading ? <p role="status">Loading interviews…</p> : page.results.map((interview) => <article className="interview-card" key={interview.id}>
      <p><strong>{new Date(interview.start_at).toLocaleString()}</strong> – {new Date(interview.end_at).toLocaleTimeString()} ({Intl.DateTimeFormat().resolvedOptions().timeZone})</p>
      <p>Candidate response: {interview.response_status}{interview.is_cancelled ? " · cancelled" : ""}</p>
      {interview.meeting_url && <p><a href={interview.meeting_url} rel="noreferrer">Join interview</a></p>}
      {interview.location && <p>Location: {interview.location}</p>}
      {interview.notes && <p>{interview.notes}</p>}
      {!interview.is_cancelled && <div className="interview-actions">
        <button type="button" disabled={pending} onClick={() => edit(interview)}>Update invitation</button>
        <button type="button" disabled={pending} onClick={() => void cancel(interview)}>Cancel interview</button>
      </div>}
    </article>)}
    {page.results.length === 0 && !loading && <p>No interviews have been proposed.</p>}
    <form className="interview-form" onSubmit={(event) => void save(event)}>
      <h4>{editing == null ? "Propose an interview" : "Update interview invitation"}</h4>
      <label htmlFor={`interview-start-${applicationId}`}>Start time (your local time)</label>
      <input id={`interview-start-${applicationId}`} type="datetime-local" required value={form.start_at} onChange={(event) => setForm({ ...form, start_at: event.target.value })} />
      <label htmlFor={`interview-end-${applicationId}`}>End time (your local time)</label>
      <input id={`interview-end-${applicationId}`} type="datetime-local" required value={form.end_at} onChange={(event) => setForm({ ...form, end_at: event.target.value })} />
      <label htmlFor={`interview-zone-${applicationId}`}>IANA timezone</label>
      <input id={`interview-zone-${applicationId}`} required value={form.timezone_name} onChange={(event) => setForm({ ...form, timezone_name: event.target.value })} />
      <label htmlFor={`interview-link-${applicationId}`}>Online meeting link</label>
      <input id={`interview-link-${applicationId}`} type="url" value={form.meeting_url} onChange={(event) => setForm({ ...form, meeting_url: event.target.value })} />
      <label htmlFor={`interview-location-${applicationId}`}>In-person location</label>
      <input id={`interview-location-${applicationId}`} value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} />
      <label htmlFor={`interview-notes-${applicationId}`}>Notes</label>
      <textarea id={`interview-notes-${applicationId}`} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
      <button type="submit" disabled={pending}>{pending ? "Saving…" : editing == null ? "Send interview invitation" : "Save interview update"}</button>
      {editing != null && <button type="button" disabled={pending} onClick={() => { setEditing(null); setForm(EMPTY_FORM); }}>Stop editing</button>}
    </form>
  </details>;
}
