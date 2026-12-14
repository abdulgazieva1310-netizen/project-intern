import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { VacancyCard } from "../components/VacancyCard.tsx";
import {
  Button,
  EmptyState,
  ErrorBanner,
  LoadingState,
  useDocumentTitle,
} from "../components/ui.tsx";
import type { OpportunityType, PublicVacancySummary, WorkFormat } from "../services/apiTypes.ts";
import { formatApiError } from "../services/httpClient.ts";
import { buildPublicVacancySearchParams, loadPublicVacancies } from "../services/vacancyService.ts";

const POPULAR_CATEGORIES = [
  { label: "Backend & Python", query: "Python", hint: "Django, FastAPI, PostgreSQL" },
  { label: "Frontend & TypeScript", query: "React", hint: "React, TypeScript, HTML and CSS" },
  { label: "QA & Testing", query: "QA", hint: "Automation, API contracts, manual QA" },
  { label: "Data & SQL", query: "SQL", hint: "SQL, Python, analytics tooling" },
];

export function LandingPage() {
  useDocumentTitle("Find your first IT opportunity");
  const navigate = useNavigate();

  const [query, setQuery] = useState("");
  const [opportunityType, setOpportunityType] = useState<OpportunityType | "">("");
  const [workFormat, setWorkFormat] = useState<WorkFormat | "">("");

  const [featured, setFeatured] = useState<readonly PublicVacancySummary[]>([]);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchFeatured = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const page = await loadPublicVacancies({ page: 1, pageSize: 6, signal });
      setFeatured(page.results);
      setTotalCount(page.count);
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      setError(formatApiError(reason, "Could not load published vacancies. Check your connection and try again."));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchFeatured(controller.signal);
    return () => controller.abort();
  }, [fetchFeatured]);

  const handleHeroSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const params = buildPublicVacancySearchParams({
      q: query,
      opportunity_type: opportunityType,
      work_format: workFormat,
    });
    const qs = params.toString();
    navigate(qs ? `/vacancies?${qs}` : "/vacancies");
  };

  return (
    <div>
      {/* Calm, editorial search-first hero — single visual centerpiece without card-on-card clutter */}
      <section className="hero-band" aria-labelledby="main-content">
        <div className="hero-copy">
          <h1 id="main-content" tabIndex={-1} className="hero-title">
            Find your first IT opportunity in Kazakhstan
          </h1>
          <p className="hero-subtitle">
            Search verified internships, trainee programs, and junior roles. Check how your listed
            skills match stated requirements before you apply.
          </p>
        </div>

        <search>
          <form
            className="hero-search-bar"
            onSubmit={handleHeroSearch}
            action="/vacancies"
            method="GET"
          >
            <div className="form-field">
              <label className="form-label" htmlFor="hero-q">
                Role, skill, or company
              </label>
              <input
                id="hero-q"
                name="q"
                type="search"
                className="input"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Python, Frontend, QA, Almaty"
                enterKeyHint="search"
                spellCheck={false}
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="hero-opportunity">
                Opportunity type
              </label>
              <select
                id="hero-opportunity"
                name="opportunity_type"
                className="select"
                value={opportunityType}
                onChange={(event) => setOpportunityType(event.target.value as OpportunityType | "")}
              >
                <option value="">All levels</option>
                <option value="internship">Internship</option>
                <option value="trainee">Trainee</option>
                <option value="junior">Junior</option>
              </select>
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="hero-work-format">
                Work format
              </label>
              <select
                id="hero-work-format"
                name="work_format"
                className="select"
                value={workFormat}
                onChange={(event) => setWorkFormat(event.target.value as WorkFormat | "")}
              >
                <option value="">Any format</option>
                <option value="remote">Remote</option>
                <option value="hybrid">Hybrid</option>
                <option value="on_site">On-site</option>
              </select>
            </div>

            <Button type="submit" variant="primary">
              Search vacancies
            </Button>
          </form>
        </search>

        <div className="hero-footnote text-sm muted">
          {totalCount !== null && (
            <span className="tabular-nums">
              <strong style={{ color: "var(--text-primary)" }}>{totalCount}</strong> approved{" "}
              {totalCount === 1 ? "opening" : "openings"} live
            </span>
          )}
          <span>Free for students and graduates</span>
          <Link to="/employer">Hiring interns or juniors? Open employer workspace</Link>
        </div>
      </section>

      {/* Featured IT opportunities rendered as a crisp scannable row ledger */}
      <section className="section-block" aria-labelledby="featured-heading">
        <div className="section-header-row">
          <h2 id="featured-heading" className="section-title">
            Recent IT opportunities
          </h2>
          <Link to="/vacancies" className="text-sm">
            Browse all vacancies
          </Link>
        </div>

        {loading && <LoadingState label="Loading published vacancies..." />}

        {!loading && error && (
          <ErrorBanner
            title="Could not load opportunities"
            message={error}
            onRetry={() => fetchFeatured()}
          />
        )}

        {!loading && !error && featured.length === 0 && (
          <EmptyState
            title="No published vacancies yet"
            description="Approved IT internships and junior openings appear here once verified employers publish them."
            action={
              <>
                <Link to="/vacancies" className="btn btn-secondary btn-sm">
                  Open vacancy search
                </Link>
                <Link to="/auth/register?role=employer" className="btn btn-primary btn-sm">
                  Register as employer
                </Link>
              </>
            }
          />
        )}

        {!loading && !error && featured.length > 0 && (
          <ul className="vacancy-ledger" role="list">
            {featured.map((vacancy) => (
              <li key={vacancy.id} className="vacancy-ledger-item">
                <VacancyCard vacancy={vacancy} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Quiet track directory without identical card bloat */}
      <section className="section-block section-ruled" aria-labelledby="categories-heading">
        <h2 id="categories-heading" className="section-title">
          Explore IT tracks
        </h2>
        <div className="track-directory">
          {POPULAR_CATEGORIES.map((category) => (
            <Link
              key={category.label}
              to={`/vacancies?q=${encodeURIComponent(category.query)}`}
              className="track-link"
            >
              <strong className="card-title">{category.label}</strong>
              <span className="muted text-sm">{category.hint}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Genuine 3-step sequence rendered cleanly with typographic rhythm */}
      <section className="section-block section-ruled" aria-labelledby="how-heading">
        <h2 id="how-heading" className="section-title">
          How InternRadar works
        </h2>
        <ol className="steps-grid">
          <li className="step-item">
            <span className="step-number tabular-nums">1</span>
            <h3 className="card-title">Search verified openings</h3>
            <p className="muted text-sm step-copy">
              Filter moderated internships, trainee programs, and junior roles by city, work
              format, and experience requirement.
            </p>
          </li>
          <li className="step-item">
            <span className="step-number tabular-nums">2</span>
            <h3 className="card-title">Inspect fit before applying</h3>
            <p className="muted text-sm step-copy">
              Review matched skills, missing requirements, and clear advisory notices before
              submitting an application.
            </p>
          </li>
          <li className="step-item">
            <span className="step-number tabular-nums">3</span>
            <h3 className="card-title">Apply and track every stage</h3>
            <p className="muted text-sm step-copy">
              Send your private CV directly, follow employer status updates, and confirm interview
              times in your local timezone.
            </p>
          </li>
        </ol>
      </section>

      {/* Dual-sided paths separated cleanly by a hairline column divider */}
      <section className="section-block section-ruled" aria-labelledby="benefits-heading">
        <h2 id="benefits-heading" className="section-title">
          Built for candidates and hiring teams
        </h2>
        <div className="audience-split">
          <div className="audience-col form-stack">
            <h3 className="card-title">Students and recent graduates</h3>
            <p className="muted text-sm" style={{ margin: 0, maxWidth: "54ch" }}>
              Profiles stay private by default. Store PDF or DOCX CVs securely, compare your skills
              against stated requirements, and track every application in one place.
            </p>
            <div className="notice-actions">
              <Link to="/auth/register?role=candidate" className="btn btn-primary btn-sm">
                Create candidate account
              </Link>
            </div>
          </div>

          <div className="audience-col form-stack">
            <h3 className="card-title">IT employers and recruiters</h3>
            <p className="muted text-sm" style={{ margin: 0, maxWidth: "54ch" }}>
              Verify your company domain once, publish moderated early-career openings, review
              applicants with attached CVs, and schedule interviews internally.
            </p>
            <div className="notice-actions">
              <Link to="/auth/register?role=employer" className="btn btn-secondary btn-sm">
                Create employer account
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
