import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext.tsx";
import { loadCandidateDocuments, uploadCandidateDocument } from "../services/candidateService.ts";
import type { CandidateDocument } from "../services/candidateService.ts";
import { apiRequest, formatApiError } from "../services/httpClient.ts";
import type { SkillGapResponse } from "../services/openapi.generated.ts";
import { Button, ErrorBanner, useDocumentTitle } from "./ui.tsx";

export function CvVacancyMap() {
  useDocumentTitle("Match vacancies to my CV");
  const { session, loading } = useAuth();
  return (
    <section className="section-block form-stack">
      <Link className="section-link" to="/">Back to vacancy search</Link>
      <h1 id="main-content" tabIndex={-1} className="page-title">Match vacancies to my CV</h1>
      <p>Compare your CV with the listed skills for active vacancies and find free learning resources.</p>
      {loading ? <p role="status">Checking your session…</p>
        : session.user?.role === "candidate" ? <CandidateMapForm key={session.user.id} />
        : session.authenticated ? <p>This comparison is available to candidate accounts.</p>
        : <Link className="section-link" to="/auth/sign-in?cv-map=1">Sign in to match your CV</Link>}
    </section>
  );
}

function CandidateMapForm() {
  const [documents, setDocuments] = useState<readonly CandidateDocument[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<SkillGapResponse | null>(null);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    loadCandidateDocuments(controller.signal)
      .then((saved) => {
        if (controller.signal.aborted) return;
        setDocuments((current) => {
          const uploadedIds = new Set(current.map((doc) => doc.id));
          return [...current, ...saved.filter((doc) => !uploadedIds.has(doc.id))];
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Could not list saved CVs. You can still upload a file.");
      });
    return () => {
      controller.abort();
      pending.current?.abort();
    };
  }, []);

  function clearAnalysis() {
    setConsent(false);
    setResult(null);
    setError("");
  }

  async function rank(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!consent || (!selectedId && !file) || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    clearAnalysis();
    try {
      let id = Number(selectedId);
      if (!id && file) {
        const uploaded = await uploadCandidateDocument(file, controller.signal);
        setDocuments((current) => [uploaded, ...current]);
        setSelectedId(String(uploaded.id));
        setFile(null);
        id = uploaded.id;
      }
      const data = await apiRequest<SkillGapResponse>("/api/candidate/skill-gaps/", {
        method: "POST",
        signal: controller.signal,
        body: { cv_document_id: id, consent: true, include_vacancies: true },
      });
      setResult(data);
    } catch (reason) {
      if (!controller.signal.aborted) setError(formatApiError(reason, "Could not compare your CV."));
    } finally {
      pending.current = null;
      setBusy(false);
    }
  }

  return (
    <>
      <form onSubmit={rank} className="surface-card form-stack">
        <label htmlFor="map-document">CV to compare</label>
        <select id="map-document" className="input" value={selectedId} disabled={busy} onChange={(event) => {
          setSelectedId(event.target.value);
          setFile(null);
          clearAnalysis();
        }}>
          <option value="">Upload a new CV</option>
          {documents.map((doc) => <option key={doc.id} value={doc.id}>{doc.filename}</option>)}
        </select>
        {!selectedId && <>
          <label htmlFor="map-file">Upload a PDF or DOCX to your private CV vault</label>
          <input id="map-file" className="input" type="file" accept=".pdf,.docx" required disabled={busy} onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            clearAnalysis();
          }} />
        </>}
        <p className="muted text-sm" id="map-privacy">
          InternRadar compares redacted text on its own servers. Your file stays in your private
          vault. The server discards extracted text and rankings after the request.
        </p>
        <label>
          <input type="checkbox" checked={consent} aria-describedby="map-privacy" disabled={busy || (!selectedId && !file)}
            onChange={(event) => setConsent(event.target.checked)} /> Read this CV for this comparison
        </label>
        <Button type="submit" loading={busy} disabled={!consent}>{busy ? "Comparing…" : "Rank vacancies"}</Button>
        {error && <ErrorBanner title="CV comparison" message={error} />}
      </form>
      {result && <MapResults result={result} />}
    </>
  );
}

const statusLabel = { matched: "Matched", gap: "No CV excerpt", uncertain: "Uncertain" };

function MapResults({ result }: { result: SkillGapResponse }) {
  const vacancies = result.ranked_vacancies ?? [];
  return (
    <section className="surface-card form-stack" aria-labelledby="map-results">
      <h2 id="map-results" className="section-title">Vacancy matches</h2>
      <p role="status">{result.uncertainty}</p>
      {result.cv_notes?.map((note) => <p key={note}>{note}</p>)}
      {result.assessment_status === "complete" && <>
        {vacancies.length ? <>
          <p>
            Showing {vacancies.length} of {result.active_vacancy_count} active vacancies.
            Match is the percentage of distinct listed skills found in your CV.
            Ambiguous mentions receive no credit.
          </p>
          <ol className="form-stack">
            {vacancies.map((vacancy) => <li key={vacancy.id}>
              <Link to={`/vacancies/${vacancy.id}`}>{vacancy.title}</Link> · <strong>{vacancy.match_percent}% match</strong>
              <details>
                <summary>Requirements and CV quotes</summary>
                <ul>
                  {vacancy.requirements.map((item) => (
                    <li key={item.skill}>
                      {item.skill} — {statusLabel[item.status]}
                      {item.cv_quote && <> · <q>{item.cv_quote}</q></>}
                    </li>
                  ))}
                </ul>
              </details>
            </li>)}
          </ol>
        </> : <p>No active vacancies have listed skills to compare.</p>}
        <h3>Skills to learn</h3>
        {result.missing_skills.length ? <ul>{result.missing_skills.map((gap) => <li key={gap.skill}>
          {gap.skill} · {gap.active_vacancies_unlocked} {gap.active_vacancies_unlocked === 1 ? "vacancy" : "vacancies"}
          {gap.resources.map((resource) => <span key={resource.url}> · <a href={resource.url} rel="noreferrer">{resource.title}</a></span>)}
        </li>)}</ul> : <p>No missing skill phrases found.</p>}
      </>}
    </section>
  );
}
