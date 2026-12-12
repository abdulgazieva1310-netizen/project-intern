import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  formatApplicationError,
  loadCandidateDocuments,
  submitCandidateApplication,
  uploadCandidateDocument,
} from "./applicationApi.js";
import type { CandidateDocument } from "./applicationApi.js";

export default function CandidateApplicationForm({ vacancyId, vacancyTitle }: { vacancyId: number; vacancyTitle: string }) {
  const [documents, setDocuments] = useState<CandidateDocument[]>([]);
  const [cvId, setCvId] = useState("");
  const [supportingIds, setSupportingIds] = useState<Set<number>>(() => new Set());
  const [portfolioText, setPortfolioText] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    loadCandidateDocuments()
      .then((items) => { if (active) setDocuments(items); })
      .catch((reason: unknown) => { if (active) setError(formatApplicationError(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function upload(file?: File) {
    if (!file) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const document = await uploadCandidateDocument(file);
      setDocuments((items) => [document, ...items]);
      setCvId(String(document.id));
      setMessage(`${document.filename} uploaded and selected as your CV.`);
    } catch (reason) {
      setError(formatApplicationError(reason));
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const portfolioLinks = portfolioText.split(/[\n,]/).map((url) => url.trim()).filter(Boolean);
      await submitCandidateApplication({
        vacancy_id: vacancyId,
        cv_document_id: Number(cvId),
        portfolio_links: portfolioLinks,
        supporting_document_ids: [...supportingIds].filter((id) => id !== Number(cvId)),
      });
      setMessage("Application submitted. Its current status is Applied.");
    } catch (reason) {
      setError(formatApplicationError(reason));
    } finally {
      setBusy(false);
    }
  }

  function toggleSupporting(id: number) {
    setSupportingIds((ids) => {
      const next = new Set(ids);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return <section className="application-form" aria-labelledby="candidate-application-title">
    <h2 id="candidate-application-title">Apply for {vacancyTitle}</h2>
    {loading ? <p role="status">Loading your documents…</p> : <form onSubmit={submit}>
      <label htmlFor="application-cv">CV</label>
      <select id="application-cv" value={cvId} onChange={(event) => setCvId(event.target.value)} required>
        <option value="">Choose an uploaded CV</option>
        {documents.map((document) => <option key={document.id} value={document.id}>{document.filename}</option>)}
      </select>
      <label htmlFor="application-upload">Upload a CV</label>
      <input id="application-upload" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" disabled={busy} onChange={(event) => { void upload(event.target.files?.[0]); event.currentTarget.value = ""; }} />
      {documents.length > 0 && <fieldset className="application-supporting-documents">
        <legend>Optional supporting documents</legend>
        {documents.filter((document) => String(document.id) !== cvId).map((document) => <label key={document.id}>
          <input type="checkbox" checked={supportingIds.has(document.id)} onChange={() => toggleSupporting(document.id)} />
          {document.filename}
        </label>)}
      </fieldset>}
      <label htmlFor="application-portfolios">Optional portfolio links</label>
      <textarea id="application-portfolios" rows={3} value={portfolioText} onChange={(event) => setPortfolioText(event.target.value)} placeholder="One HTTP(S) link per line" />
      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {documents.length === 0 && <p className="application-help">Upload a PDF or DOCX CV to continue.</p>}
      <button className="primary-button" type="submit" disabled={busy || loading || !cvId}>{busy ? "Please wait…" : "Submit application"}</button>
    </form>}
  </section>;
}
