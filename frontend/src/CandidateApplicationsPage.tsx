import { useEffect, useState } from "react";
import { formatApplicationError, loadCandidateApplications } from "./applicationApi.js";
import type { CandidateApplication } from "./applicationApi.js";

export default function CandidateApplicationsPage() {
  const [items, setItems] = useState<CandidateApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pageNumber, setPageNumber] = useState(1);
  const [pageData, setPageData] = useState({ count: 0, page: 1, next: null as number | null, previous: null as number | null });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    loadCandidateApplications(pageNumber)
      .then((result) => {
        if (active) {
          setItems(result.results);
          setPageData({ count: result.count, page: result.page, next: result.next, previous: result.previous });
        }
      })
      .catch((reason: unknown) => { if (active) setError(formatApplicationError(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [pageNumber]);

  return <section className="public-browser" aria-labelledby="candidate-applications-title">
    <header className="public-heading"><div><span className="eyebrow">Candidate account</span><h1 id="candidate-applications-title">My applications</h1></div></header>
    {loading ? <p className="public-state" role="status">Loading your applications…</p> : error ? <p className="form-error" role="alert">{error}</p> : items.length === 0 ? <div className="public-empty"><p>You have not applied to any vacancies yet.</p><a href="/vacancies/">Browse vacancies</a></div> : <ul className="public-vacancy-list">
      {items.map((application) => <li key={application.id}>
        <article className="public-vacancy-card">
          <h2><a href={`/vacancies/${application.vacancy.id}/`}>{application.vacancy.title}</a></h2>
          <p className="public-company-name">{application.vacancy.company.name}</p>
          <p>Status: <strong>{application.status.replaceAll("_", " ")}</strong></p>
          <p>Submitted {new Date(application.submitted_at).toLocaleString()}</p>
          <p>CV: {application.cv_document.filename}</p>
          <a href={`/applications/${application.id}/`}>View status history</a>
        </article>
      </li>)}
    </ul>}
    {!loading && !error && pageData.count > 0 && <nav className="public-pagination" aria-label="Application result pages">
      <button type="button" disabled={pageData.previous == null} onClick={() => pageData.previous && setPageNumber(pageData.previous)}>Previous</button>
      <span>Page {pageData.page}</span>
      <button type="button" disabled={pageData.next == null} onClick={() => pageData.next && setPageNumber(pageData.next)}>Next</button>
    </nav>}
  </section>;
}
