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
  { label: "Frontend & TypeScript", query: "React", hint: "React, TypeScript, HTML/CSS" },
  { label: "QA & Testing", query: "QA", hint: "Manual, automation, API checks" },
  { label: "Data & Analytics", query: "SQL", hint: "SQL, Python, BI tools" },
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
      setError(formatApiError(reason, "We could not load published vacancies right now."));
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
      {/* Search-first public entry per approved Design Review */}
      <section className="hero-section" aria-labelledby="main-content">
        <div>
          <span className="hero-eyebrow">Kazakhstan IT Internships &amp; Junior Roles</span>
          <h1 id="main-content" tabIndex={-1} className="page-title" style={{ marginTop: 8 }}>
            Find your first IT opportunity with clear fit evidence
          </h1>
          <p className="hero-subtitle">
            Browse verified internships, trainee programs, and entry-level developer positions.
            Understand how your skills align with stated requirements before you apply.
          </p>
        </div>

        <search>
          <form className="hero-search-form" onSubmit={handleHeroSearch} action="/vacancies" method="GET">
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
                placeholder="e.g. Python, Frontend, QA"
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

        <div className="meta-row text-sm muted">
          {totalCount !== null && (
            <span>
              <strong style={{ color: "var(--text-primary)" }}>{totalCount}</strong> approved
              {totalCount === 1 ? " opportunity" : " opportunities"} live
            </span>
          )}
          <span>Free for students &amp; graduates</span>
          <span aria-hidden="true">·</span>
          <Link to="/employer">Hiring interns or juniors? Employer workspace →</Link>
        </div>
      </section>

      {/* Featured IT opportunities from live API */}
      <section className="section-block" aria-labelledby="featured-heading">
        <div className="section-header-row">
          <h2 id="featured-heading" className="section-title">
            Recent IT opportunities
          </h2>
          <Link to="/vacancies" className="text-sm">
            Browse all vacancies →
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
            description="Approved IT internships and junior listings will appear here once verified employers publish them."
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
          <ul className="vacancy-list" role="list">
            {featured.map((vacancy) => (
              <li key={vacancy.id}>
                <VacancyCard vacancy={vacancy} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Popular IT categories */}
      <section className="section-block" aria-labelledby="categories-heading">
        <h2 id="categories-heading" className="section-title">
          Explore IT tracks
        </h2>
        <div className="category-grid">
          {POPULAR_CATEGORIES.map((category) => (
            <Link
              key={category.label}
              to={`/vacancies?q=${encodeURIComponent(category.query)}`}
              className="category-card"
            >
              <strong className="card-title">{category.label}</strong>
              <span className="muted text-sm">{category.hint}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="section-block" aria-labelledby="how-heading">
        <h2 id="how-heading" className="section-title">
          How InternRadar works
        </h2>
        <ol className="steps-grid">
          <li className="surface-card surface-card-compact">
            <span className="step-number">1</span>
            <h3 className="card-title">Discover early-career roles</h3>
            <p className="muted text-sm" style={{ margin: "6px 0 0" }}>
              Filter verified internships, trainee programs, and junior IT positions by location,
              work format, and experience requirement.
            </p>
          </li>
          <li className="surface-card surface-card-compact">
            <span className="step-number">2</span>
            <h3 className="card-title">Review fit with transparent limits</h3>
            <p className="muted text-sm" style={{ margin: "6px 0 0" }}>
              See matched skills, missing requirements, and clear advisory notices before spending
              time on an application.
            </p>
          </li>
          <li className="surface-card surface-card-compact">
            <span className="step-number">3</span>
            <h3 className="card-title">Apply and track every step</h3>
            <p className="muted text-sm" style={{ margin: "6px 0 0" }}>
              Submit your CV securely, follow employer status updates, and confirm interview times
              in your local timezone.
            </p>
          </li>
        </ol>
      </section>

      {/* Candidate & Employer benefits */}
      <section className="section-block" aria-labelledby="benefits-heading">
        <h2 id="benefits-heading" className="section-title">
          Built for both sides of early-career hiring
        </h2>
        <div className="benefits-grid">
          <div className="surface-card form-stack">
            <h3 className="card-title">For students &amp; graduates</h3>
            <p className="muted text-sm" style={{ margin: 0 }}>
              Private-by-default profiles, secure PDF/DOCX CV storage, structured status tracking,
              and honest advisory skill comparisons. Always free for candidates.
            </p>
            <div className="notice-actions">
              <Link to="/auth/register?role=candidate" className="btn btn-primary btn-sm">
                Create candidate account
              </Link>
            </div>
          </div>

          <div className="surface-card form-stack">
            <h3 className="card-title">For IT employers</h3>
            <p className="muted text-sm" style={{ margin: 0 }}>
              Verify your company once, publish moderated junior and internship vacancies, review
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
