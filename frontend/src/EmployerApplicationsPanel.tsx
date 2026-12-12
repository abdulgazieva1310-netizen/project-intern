import { useEffect, useState } from "react";
import {
  downloadEmployerApplicationCv,
  formatEmployerApplicationError,
  loadEmployerApplications,
} from "./employerApplicationApi.js";
import type { EmployerApplication, EmployerApplicationPage } from "./employerApplicationApi.js";

const EMPTY_PAGE: EmployerApplicationPage = { count: 0, page: 1, page_size: 20, next: null, previous: null, results: [] };

function visibleValue(value: unknown): string {
  if (Array.isArray(value)) return value.map((item) => (
    item && typeof item === "object" ? Object.values(item as Record<string, unknown>).map(String).join(" · ") : String(item)
  )).join(", ");
  if (value && typeof value === "object") return Object.values(value as Record<string, unknown>).map(String).join(" · ");
  return String(value ?? "");
}

export default function EmployerApplicationsPanel({ companyId }: { companyId: number }) {
  const [page, setPage] = useState(EMPTY_PAGE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [vacancyId, setVacancyId] = useState("");
  const [activePage, setActivePage] = useState(1);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    loadEmployerApplications(companyId, { status: statusFilter, vacancyId, page: activePage })
      .then((result) => { if (active) setPage(result); })
      .catch((reason: unknown) => { if (active) setError(formatEmployerApplicationError(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [companyId, statusFilter, vacancyId, activePage]);

  async function download(application: EmployerApplication) {
    setDownloadingId(application.id);
    setError("");
    try {
      const blob = await downloadEmployerApplicationCv(companyId, application.id);
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = application.cv_document.filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (reason) {
      setError(formatEmployerApplicationError(reason));
    } finally {
      setDownloadingId(null);
    }
  }

  function changeStatus(value: string) {
    setStatusFilter(value);
    setActivePage(1);
  }

  function changeVacancy(value: string) {
    setVacancyId(value);
    setActivePage(1);
  }

  return <section className="membership-panel employer-applications" aria-labelledby="employer-applications-title">
    <h2 id="employer-applications-title">Applicant review</h2>
    <div className="application-review-filters">
      <div><label htmlFor="employer-application-status">Application status</label><select id="employer-application-status" value={statusFilter} onChange={(event) => changeStatus(event.target.value)}>
        <option value="">All statuses</option><option value="applied">Applied</option><option value="under_review">Under review</option><option value="interview">Interview</option><option value="rejected">Rejected</option><option value="accepted">Accepted</option>
      </select></div>
      <div><label htmlFor="employer-application-vacancy">Vacancy ID</label><input id="employer-application-vacancy" type="number" min="1" value={vacancyId} onChange={(event) => changeVacancy(event.target.value)} /></div>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading ? <p role="status">Loading applicants…</p> : page.results.length === 0 ? <p>No applications match these filters.</p> : <ul className="employer-application-list">
      {page.results.map((application) => <li key={application.id}>
        <article className="employer-application-card">
          <h3>{application.vacancy.title}</h3>
          <p>Vacancy #{application.vacancy.id} · {application.status.replaceAll("_", " ")} · submitted {new Date(application.submitted_at).toLocaleString()}</p>
          {Object.keys(application.candidate_profile).length > 0 && <dl className="employer-candidate-profile">
            {Object.entries(application.candidate_profile).map(([field, value]) => <div key={field}><dt>{field.replaceAll("_", " ")}</dt><dd>{visibleValue(value)}</dd></div>)}
          </dl>}
          {application.portfolio_links.length > 0 && <p>Portfolio: {application.portfolio_links.map((link) => <a key={link} href={link} rel="noreferrer">{link}</a>)}</p>}
          <p>CV: {application.cv_document.filename} · {Math.ceil(application.cv_document.size / 1024)} KB</p>
          <button type="button" disabled={downloadingId === application.id} onClick={() => void download(application)}>{downloadingId === application.id ? "Downloading…" : "Download attached CV"}</button>
        </article>
      </li>)}
    </ul>}
    {!loading && page.count > 0 && <nav className="public-pagination" aria-label="Applicant pages">
      <button type="button" disabled={page.previous == null} onClick={() => page.previous && setActivePage(page.previous)}>Previous</button>
      <span>Page {page.page}</span>
      <button type="button" disabled={page.next == null} onClick={() => page.next && setActivePage(page.next)}>Next</button>
    </nav>}
  </section>;
}
