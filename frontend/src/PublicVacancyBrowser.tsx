import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { ReactNode } from "react";
import { currentSession } from "./accountApi.js";
import CandidateApplicationForm from "./CandidateApplicationForm.js";
import CandidateApplicationDetailPage from "./CandidateApplicationDetailPage.js";
import CandidateApplicationsPage from "./CandidateApplicationsPage.js";
import {
  addCandidateFavorite,
  formatFavoriteError,
  loadCandidateFavorites,
  removeCandidateFavorite,
} from "./favoriteApi.js";
import {
  formatPublicVacancyError,
  loadPublicCompany,
  loadPublicVacancies,
  loadPublicVacancy,
} from "./publicVacancyApi.js";
import type {
  PublicCompanyProfile,
  PublicVacancyDetail,
  PublicVacancyPage,
} from "./publicVacancyApi.js";

type Filters = {
  q: string;
  country: string;
  city: string;
  work_format: string;
  opportunity_type: string;
  experience_required: string;
};

const EMPTY_FILTERS: Filters = {
  q: "", country: "", city: "", work_format: "",
  opportunity_type: "", experience_required: "",
};

function routeFromUrl(url: URL) {
  const vacancy = url.pathname.match(/^\/vacancies\/(\d+)\/?$/);
  if (vacancy) return { kind: "detail" as const, id: Number(vacancy[1]) };
  const application = url.pathname.match(/^\/applications\/(\d+)\/?$/);
  if (application) return { kind: "application-detail" as const, id: Number(application[1]) };
  if (url.pathname === "/applications" || url.pathname === "/applications/") return { kind: "applications" as const };
  const company = url.pathname.match(/^\/companies\/(\d+)\/?$/);
  if (company) return { kind: "company" as const, id: Number(company[1]) };
  if (url.pathname === "/vacancies" || url.pathname === "/vacancies/") return { kind: "list" as const };
  return { kind: "not-found" as const };
}

function filtersFromUrl(url: URL): Filters {
  return Object.fromEntries(
    Object.keys(EMPTY_FILTERS).map((key) => [key, url.searchParams.get(key) ?? ""]),
  ) as Filters;
}

function queryFrom(filters: Filters, page: number, pageSize?: string) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value.trim()) params.set(key, value.trim());
  }
  params.set("page", String(page));
  if (pageSize) params.set("page_size", pageSize);
  return params.toString();
}

function visibleError(error: unknown) {
  return formatPublicVacancyError(error);
}

function price(minimum: string | null, maximum: string | null, currency: string) {
  if (minimum == null && maximum == null) return "Salary not listed";
  const range = `${minimum ?? "—"} – ${maximum ?? "—"}`;
  return currency ? `${range} ${currency}` : range;
}

function PublicFrame({ children, candidateSignedIn = false }: { children: ReactNode; candidateSignedIn?: boolean }) {
  return <main className="public-shell">
    <div className="public-topbar">
      <a className="brand" href="/"> <span className="brand-mark">i</span> InternRadar</a>
      <div className="public-topbar-links">{candidateSignedIn && <a className="public-signin" href="/applications/">My applications</a>}<a className="public-signin" href="/">Sign in or create account</a></div>
    </div>
    {children}
  </main>;
}

export default function PublicVacancyBrowser() {
  const [urlKey, setUrlKey] = useState(() => window.location.href);
  const url = useMemo(() => new URL(urlKey), [urlKey]);
  const route = useMemo(() => routeFromUrl(url), [url]);
  const [filters, setFilters] = useState<Filters>(() => filtersFromUrl(new URL(window.location.href)));
  const [page, setPage] = useState<PublicVacancyPage | null>(null);
  const [detail, setDetail] = useState<PublicVacancyDetail | null>(null);
  const [company, setCompany] = useState<PublicCompanyProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [candidateSignedIn, setCandidateSignedIn] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<Set<number>>(() => new Set());
  const [favoriteBusyIds, setFavoriteBusyIds] = useState<Set<number>>(() => new Set());
  const [favoriteError, setFavoriteError] = useState("");

  useEffect(() => {
    let active = true;
    currentSession().then(async (session) => {
      if (!active) return;
      const isCandidate = session.authenticated && session.user?.role === "candidate";
      setCandidateSignedIn(isCandidate);
      setSessionReady(true);
      if (!isCandidate) return;
      const saved = await loadCandidateFavorites();
      if (active) setFavoriteIds(new Set(saved.results.map((item) => item.vacancy.id)));
    }).catch(() => {
      // Public browsing remains available if the optional session lookup fails.
      if (active) setSessionReady(true);
    });
    return () => { active = false; };
  }, []);

  async function toggleFavorite(vacancyId: number) {
    setFavoriteError("");
    setFavoriteBusyIds((ids) => new Set(ids).add(vacancyId));
    try {
      if (favoriteIds.has(vacancyId)) {
        await removeCandidateFavorite(vacancyId);
        setFavoriteIds((ids) => {
          const next = new Set(ids);
          next.delete(vacancyId);
          return next;
        });
      } else {
        await addCandidateFavorite(vacancyId);
        setFavoriteIds((ids) => new Set(ids).add(vacancyId));
      }
    } catch (reason) {
      setFavoriteError(formatFavoriteError(reason));
    } finally {
      setFavoriteBusyIds((ids) => {
        const next = new Set(ids);
        next.delete(vacancyId);
        return next;
      });
    }
  }

  function favoriteControl(vacancyId: number, title: string) {
    if (!candidateSignedIn) return <a className="public-favorite-signin" href="/">Sign in as a candidate to save this vacancy</a>;
    const isFavorite = favoriteIds.has(vacancyId);
    return <button
      className="public-favorite-button"
      type="button"
      disabled={favoriteBusyIds.has(vacancyId)}
      aria-pressed={isFavorite}
      aria-label={`${isFavorite ? "Remove" : "Save"} ${title} ${isFavorite ? "from" : "to"} favorites`}
      onClick={() => toggleFavorite(vacancyId)}
    >{favoriteBusyIds.has(vacancyId) ? "Saving…" : isFavorite ? "♥ Saved" : "♡ Save vacancy"}</button>;
  }

  function navigate(path: string, state: Record<string, unknown> = {}) {
    window.history.pushState(state, "", path);
    setUrlKey(window.location.href);
  }

  useEffect(() => {
    const onPopState = () => setUrlKey(window.location.href);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    setFilters(filtersFromUrl(url));
    setFieldErrors({});
  }, [url]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setNotFound(false);
    if (route.kind === "list") {
      setPage(null);
      setDetail(null);
      setCompany(null);
      loadPublicVacancies(url.searchParams)
        .then((result) => { if (active) setPage(result); })
        .catch((reason: unknown) => {
          if (!active) return;
          const body = (reason as { body?: Record<string, unknown> } | null)?.body;
          if (body && typeof body === "object") {
            const mapped: Record<string, string> = {};
            for (const [key, value] of Object.entries(body)) {
              const messages = Array.isArray(value) ? value : [value];
              mapped[key] = messages.map(String).join(" ");
            }
            setFieldErrors(mapped);
          }
          setError(visibleError(reason));
        })
        .finally(() => { if (active) setLoading(false); });
    } else if (route.kind === "detail") {
      setPage(null);
      setCompany(null);
      loadPublicVacancy(route.id)
        .then((result) => { if (active) setDetail(result); })
        .catch((reason: unknown) => {
          if (!active) return;
          setNotFound((reason as { status?: number } | null)?.status === 404);
          setError(visibleError(reason));
        })
        .finally(() => { if (active) setLoading(false); });
    } else if (route.kind === "company") {
      setPage(null);
      setDetail(null);
      loadPublicCompany(route.id)
        .then((result) => { if (active) setCompany(result); })
        .catch((reason: unknown) => {
          if (!active) return;
          setNotFound((reason as { status?: number } | null)?.status === 404);
          setError(visibleError(reason));
        })
        .finally(() => { if (active) setLoading(false); });
    } else if (route.kind === "applications") {
      setPage(null);
      setDetail(null);
      setCompany(null);
      setLoading(false);
    } else if (route.kind === "application-detail") {
      setPage(null);
      setDetail(null);
      setCompany(null);
      setLoading(false);
    } else {
      setPage(null);
      setDetail(null);
      setCompany(null);
      setNotFound(true);
      setError("This public page is not available.");
      setLoading(false);
    }
    return () => { active = false; };
  }, [urlKey]);

  function submitFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    const pageSize = url.searchParams.get("page_size") ?? undefined;
    const query = queryFrom(filters, 1, pageSize);
    navigate(`/vacancies/?${query}`);
  }

  function changePage(nextPage: number) {
    const pageSize = page?.page_size ?? 20;
    navigate(`/vacancies/?${queryFrom(filters, nextPage, String(pageSize))}`);
  }

  function clearFilters() {
    setFilters(EMPTY_FILTERS);
    setFieldErrors({});
    navigate("/vacancies/?page=1");
  }

  function openVacancy(id: number) {
    navigate(`/vacancies/${id}/${url.search}`, { fromList: `${url.pathname}${url.search}` });
  }

  function openCompany(id: number) {
    navigate(`/companies/${id}/`, { fromDetail: `${url.pathname}${url.search}` });
  }

  function backToList() {
    const currentState = window.history.state as { fromList?: string; fromDetail?: string } | null;
    if (route.kind === "company" && currentState?.fromDetail) {
      window.history.back();
      return;
    }
    if (route.kind === "detail" && currentState?.fromList) {
      window.history.back();
      return;
    }
    const query = new URLSearchParams(url.search);
    query.delete("from");
    navigate(`/vacancies/?${query.toString()}`);
  }

  const fieldError = (field: keyof Filters) => fieldErrors[field];

  if (route.kind === "list") return <PublicFrame candidateSignedIn={candidateSignedIn}>
    <section className="public-browser" aria-labelledby="public-vacancies-title">
      <header className="public-heading">
        <div><span className="eyebrow">Opportunities</span><h1 id="public-vacancies-title">Find your next IT role.</h1></div>
        <p>Browse internships, trainee programs, and junior roles.</p>
      </header>
      <form className="public-filters" onSubmit={submitFilters} noValidate aria-label="Filter vacancies">
        <div className="public-filter-grid">
          <div className="public-filter">
            <label htmlFor="public-q">Keyword</label>
            <input id="public-q" value={filters.q} maxLength={100} onChange={(event) => setFilters({ ...filters, q: event.target.value })} aria-invalid={Boolean(fieldError("q"))} aria-describedby={fieldError("q") ? "error-q" : undefined} />
            {fieldError("q") && <span className="public-field-error" id="error-q">{fieldError("q")}</span>}
          </div>
          <div className="public-filter">
            <label htmlFor="public-country">Country</label>
            <input id="public-country" value={filters.country} maxLength={120} onChange={(event) => setFilters({ ...filters, country: event.target.value })} aria-invalid={Boolean(fieldError("country"))} aria-describedby={fieldError("country") ? "error-country" : undefined} />
            {fieldError("country") && <span className="public-field-error" id="error-country">{fieldError("country")}</span>}
          </div>
          <div className="public-filter">
            <label htmlFor="public-city">City</label>
            <input id="public-city" value={filters.city} maxLength={120} onChange={(event) => setFilters({ ...filters, city: event.target.value })} aria-invalid={Boolean(fieldError("city"))} aria-describedby={fieldError("city") ? "error-city" : undefined} />
            {fieldError("city") && <span className="public-field-error" id="error-city">{fieldError("city")}</span>}
          </div>
          <div className="public-filter">
            <label htmlFor="public-work-format">Work format</label>
            <select id="public-work-format" value={filters.work_format} onChange={(event) => setFilters({ ...filters, work_format: event.target.value })} aria-invalid={Boolean(fieldError("work_format"))} aria-describedby={fieldError("work_format") ? "error-work-format" : undefined}>
              <option value="">Any format</option><option value="remote">Remote</option><option value="hybrid">Hybrid</option><option value="on_site">On-site</option>
            </select>
            {fieldError("work_format") && <span className="public-field-error" id="error-work-format">{fieldError("work_format")}</span>}
          </div>
          <div className="public-filter">
            <label htmlFor="public-opportunity">Opportunity type</label>
            <select id="public-opportunity" value={filters.opportunity_type} onChange={(event) => setFilters({ ...filters, opportunity_type: event.target.value })} aria-invalid={Boolean(fieldError("opportunity_type"))} aria-describedby={fieldError("opportunity_type") ? "error-opportunity" : undefined}>
              <option value="">Any type</option><option value="internship">Internship</option><option value="trainee">Trainee</option><option value="junior">Junior</option>
            </select>
            {fieldError("opportunity_type") && <span className="public-field-error" id="error-opportunity">{fieldError("opportunity_type")}</span>}
          </div>
          <div className="public-filter">
            <label htmlFor="public-experience">Experience required</label>
            <select id="public-experience" value={filters.experience_required} onChange={(event) => setFilters({ ...filters, experience_required: event.target.value })} aria-invalid={Boolean(fieldError("experience_required"))} aria-describedby={fieldError("experience_required") ? "error-experience" : undefined}>
              <option value="">Any</option><option value="true">Experience required</option><option value="false">No experience required</option>
            </select>
            {fieldError("experience_required") && <span className="public-field-error" id="error-experience">{fieldError("experience_required")}</span>}
          </div>
        </div>
        <div className="public-filter-actions"><button className="primary-button" type="submit">Search vacancies</button><button type="button" onClick={clearFilters}>Clear filters</button></div>
      </form>
      {favoriteError && <p className="form-error" role="alert">{favoriteError}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {loading ? <p className="public-state" role="status">Loading vacancies…</p> : page && (
        <>
          <p className="public-result-count" role="status">{page.count} {page.count === 1 ? "vacancy" : "vacancies"} found</p>
          {page.results.length === 0 ? <div className="public-empty"><p>No vacancies match these filters.</p><button type="button" onClick={clearFilters}>Clear filters</button></div> : <ul className="public-vacancy-list">
            {page.results.map((vacancy) => <li key={vacancy.id}>
              <article className="public-vacancy-card">
                <h2><a href={`/vacancies/${vacancy.id}/${url.search}`} onClick={(event) => { event.preventDefault(); openVacancy(vacancy.id); }}>{vacancy.title}</a></h2>
                <p className="public-company-name">{vacancy.company.name}</p>
                <p>{[vacancy.city, vacancy.country].filter(Boolean).join(", ") || "Location not specified"} · {vacancy.work_format.replaceAll("_", " ")}</p>
                <p>{vacancy.opportunity_type} · {vacancy.employment_type.replaceAll("_", " ")}{vacancy.experience_required ? " · Experience required" : " · Entry level"}</p>
                <p className="public-salary">{price(vacancy.salary_min, vacancy.salary_max, vacancy.salary_currency)}</p>
                {favoriteControl(vacancy.id, vacancy.title)}
              </article>
            </li>)}
          </ul>}
          <nav className="public-pagination" aria-label="Vacancy result pages">
            <button type="button" disabled={loading || page.previous == null} onClick={() => page.previous && changePage(page.previous)}>Previous</button>
            <span>Page {page.page}</span>
            <button type="button" disabled={loading || page.next == null} onClick={() => page.next && changePage(page.next)}>Next</button>
          </nav>
        </>
      )}
    </section>
  </PublicFrame>;

  if (route.kind === "detail") return <PublicFrame candidateSignedIn={candidateSignedIn}>
    <section className="public-detail" aria-labelledby="vacancy-detail-title">
      <button type="button" className="public-back" onClick={backToList}>← Back to vacancies</button>
      {favoriteError && <p className="form-error" role="alert">{favoriteError}</p>}
      {loading ? <p role="status">Loading vacancy…</p> : notFound ? <div className="public-empty"><h1 id="vacancy-detail-title">Vacancy not found</h1><p>{error}</p><button type="button" onClick={backToList}>Back to results</button></div> : error ? <p role="alert">{error}</p> : detail && <>
        <span className="eyebrow">{detail.opportunity_type}</span>
        <h1 id="vacancy-detail-title">{detail.title}</h1>
        <p className="public-company-name"><a href={`/companies/${detail.company.id}/`} onClick={(event) => { event.preventDefault(); openCompany(detail.company.id); }}>{detail.company.name}</a></p>
        {favoriteControl(detail.id, detail.title)}
        <div className="public-detail-meta"><span>{[detail.city, detail.country].filter(Boolean).join(", ") || "Location not specified"}</span><span>{detail.work_format.replaceAll("_", " ")}</span><span>{detail.employment_type.replaceAll("_", " ")}</span></div>
        <p className="public-salary">{price(detail.salary_min, detail.salary_max, detail.salary_currency)}</p>
        <dl className="public-detail-facts"><dt>Experience</dt><dd>{detail.experience_required ? "Required" : "Not required"}</dd><dt>English</dt><dd>{detail.english_requirement}</dd><dt>Positions</dt><dd>{detail.position_count}</dd><dt>Application deadline</dt><dd>{detail.application_deadline ?? "Not specified"}</dd></dl>
        <section className="public-description"><h2>About the role</h2><p>{detail.description}</p></section>
        <section className="public-description"><h2>Required skills</h2>{detail.required_skills.length ? <ul>{detail.required_skills.map((skill) => <li key={skill}>{skill}</li>)}</ul> : <p>No specific skills listed.</p>}</section>
        <section className="public-company-card"><h2>About {detail.company.name}</h2><p>{detail.company.description || "Company profile"}</p>{detail.company.website && <a href={detail.company.website} rel="noreferrer">Company website</a>}<button type="button" onClick={() => openCompany(detail.company.id)}>View company profile</button></section>
        {candidateSignedIn ? <CandidateApplicationForm vacancyId={detail.id} vacancyTitle={detail.title} /> : <p className="application-signin"><a href="/">Sign in as a candidate to apply</a></p>}
      </>}
    </section>
  </PublicFrame>;

  if (route.kind === "applications") return <PublicFrame candidateSignedIn={candidateSignedIn}>
    {!sessionReady ? <p className="public-state" role="status">Checking your account…</p> : candidateSignedIn ? <CandidateApplicationsPage /> : <section className="public-empty"><h1>Candidate sign-in required</h1><p>Sign in with a candidate account to view your applications.</p><a href="/">Sign in</a></section>}
  </PublicFrame>;

  if (route.kind === "application-detail") return <PublicFrame candidateSignedIn={candidateSignedIn}>
    {!sessionReady ? <p className="public-state" role="status">Checking your account…</p> : candidateSignedIn ? <CandidateApplicationDetailPage applicationId={route.id} /> : <section className="public-empty"><h1>Candidate sign-in required</h1><p>Sign in with a candidate account to view this application.</p><a href="/">Sign in</a></section>}
  </PublicFrame>;

  if (route.kind === "company") return <PublicFrame candidateSignedIn={candidateSignedIn}>
    <section className="public-detail" aria-labelledby="public-company-title">
      <button type="button" className="public-back" onClick={backToList}>← Back</button>
      {loading ? <p role="status">Loading company…</p> : notFound ? <div className="public-empty"><h1 id="public-company-title">Company not found</h1><p>{error}</p></div> : error ? <p role="alert">{error}</p> : company && <>
        <span className="eyebrow">Approved company</span>
        <h1 id="public-company-title">{company.name}</h1>
        <p>{company.description || "Company profile"}</p>
        {company.website && <p><a href={company.website} rel="noreferrer">{company.website}</a></p>}
        {company.size && <p>Company size: {company.size}</p>}
        <p>Headquarters: {[company.headquarters_city, company.headquarters_country].filter(Boolean).join(", ") || "Not specified"}</p>
        {company.locations.length > 0 && <><h2>Other locations</h2><ul>{company.locations.map((location, index) => <li key={`${location.city}-${location.country}-${index}`}>{location.city}, {location.country}</li>)}</ul></>}
      </>}
    </section>
  </PublicFrame>;

  return <PublicFrame><section className="public-empty"><h1>Page not found</h1><p>This public page is not available.</p><a href="/vacancies/">Browse vacancies</a></section></PublicFrame>;
}
