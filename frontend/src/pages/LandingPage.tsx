import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { HeroFitPreview } from "../components/HeroFitPreview.tsx";
import {
  BriefcaseIcon,
  BuildingIcon,
  ChevronRightIcon,
  GlobeIcon,
  GraduationCapIcon,
  SearchIcon,
} from "../components/Icons.tsx";
import { VacancyCard } from "../components/VacancyCard.tsx";
import {
  Button,
  EmptyState,
  ErrorBanner,
  VacancySkeletonList,
  useDocumentTitle,
} from "../components/ui.tsx";
import type { OpportunityType, PublicVacancySummary, WorkFormat } from "../services/apiTypes.ts";
import { formatApiError } from "../services/httpClient.ts";
import { buildPublicVacancySearchParams, loadPublicVacancies } from "../services/vacancyService.ts";

const POPULAR_CATEGORIES = [
  { label: "Backend & Python", query: "Python", hint: "Django, FastAPI, PostgreSQL" },
  { label: "Frontend & TypeScript", query: "React", hint: "React, TypeScript, CSS" },
  { label: "QA & Testing", query: "QA", hint: "Automation, API checks, manual QA" },
  { label: "Data & SQL", query: "SQL", hint: "SQL, Python, analytics tooling" },
];

const QUICK_SEARCHES = [
  { label: "Python", to: "/vacancies?q=Python" },
  { label: "React", to: "/vacancies?q=React" },
  { label: "Remote", to: "/vacancies?work_format=remote" },
  { label: "On-site", to: "/vacancies?work_format=on_site" },
  { label: "No experience", to: "/vacancies?experience_required=false" },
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
      setError(
        formatApiError(reason, "Could not load published vacancies. Check your connection and try again."),
      );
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
      {/* Asymmetric hero with architectural radar arcs and custom AI Fit Assessment preview */}
      <section className="hero-canvas" aria-labelledby="main-content">
        <svg className="hero-radar-backdrop" viewBox="0 0 640 640" fill="none" aria-hidden="true">
          <circle cx="380" cy="270" r="105" stroke="currentColor" strokeWidth="1" />
          <circle cx="380" cy="270" r="185" stroke="currentColor" strokeWidth="1" strokeDasharray="4 6" />
          <circle cx="380" cy="270" r="265" stroke="currentColor" strokeWidth="1" />
          <line x1="380" y1="0" x2="380" y2="540" stroke="currentColor" strokeWidth="1" strokeOpacity="0.4" />
          <line x1="100" y1="270" x2="640" y2="270" stroke="currentColor" strokeWidth="1" strokeOpacity="0.4" />
        </svg>

        <div className="hero-grid">
          <div className="hero-left">
            <div>
              <h1 id="main-content" tabIndex={-1} className="hero-title">
                Find your first IT opportunity with clarity.
              </h1>
              <p className="hero-subtitle">
                Discover verified internships, trainee programs, and junior roles across Kazakhstan
                and see how your skills line up before you apply.
              </p>
            </div>

            {/* Two-tier modern job-search dock: full-width input row + spacious inline filter bar (zero truncation) */}
            <form
              role="search"
              aria-label="Search vacancies"
              className="search-dock"
              onSubmit={handleHeroSearch}
              action="/vacancies"
              method="GET"
            >
                <div className="search-dock-field search-dock-query">
                  <SearchIcon size={18} className="search-dock-icon" />
                  <label className="visually-hidden" htmlFor="hero-q">
                    Role, skill, or company
                  </label>
                  <input
                    id="hero-q"
                    name="q"
                    type="search"
                    className="search-dock-input"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search by role, skill, or company"
                    enterKeyHint="search"
                    spellCheck={false}
                  />
                </div>

                <div className="search-dock-submit-wrap">
                  <Button type="submit" variant="primary" className="search-dock-submit">
                    Search vacancies
                  </Button>
                </div>

                <div className="search-dock-filters">
                  <div className="search-dock-filter-cell">
                    <BriefcaseIcon size={15} className="search-dock-icon" />
                    <label className="visually-hidden" htmlFor="hero-opportunity">
                      Opportunity type
                    </label>
                    <select
                      id="hero-opportunity"
                      name="opportunity_type"
                      className="search-dock-select"
                      value={opportunityType}
                      onChange={(event) =>
                        setOpportunityType(event.target.value as OpportunityType | "")
                      }
                    >
                      <option value="">All levels</option>
                      <option value="internship">Internship</option>
                      <option value="trainee">Trainee</option>
                      <option value="junior">Junior</option>
                    </select>
                  </div>

                  <div className="search-dock-filter-cell">
                    <GlobeIcon size={15} className="search-dock-icon" />
                    <label className="visually-hidden" htmlFor="hero-work-format">
                      Work format
                    </label>
                    <select
                      id="hero-work-format"
                      name="work_format"
                      className="search-dock-select"
                      value={workFormat}
                      onChange={(event) => setWorkFormat(event.target.value as WorkFormat | "")}
                    >
                      <option value="">Any format</option>
                      <option value="remote">Remote</option>
                      <option value="hybrid">Hybrid</option>
                      <option value="on_site">On-site</option>
                    </select>
                  </div>
                </div>
              </form>

            <div className="quick-chips" aria-label="Quick search filters">
              <span className="quick-chip-label">Popular:</span>
              {QUICK_SEARCHES.map((chip) => (
                <Link key={chip.label} to={chip.to} className="quick-chip">
                  {chip.label}
                </Link>
              ))}
            </div>

            <div className="hero-meta-strip">
              {totalCount !== null && (
                <span className="hero-live-indicator tabular-nums">
                  <span className="live-dot" aria-hidden="true" />
                  <span>
                    {totalCount} approved {totalCount === 1 ? "opening" : "openings"} live
                  </span>
                </span>
              )}
              <span>Free for students and graduates</span>
              <Link to="/employer" className="hero-employer-link">
                For employers
              </Link>
            </div>
          </div>

          <HeroFitPreview />
        </div>
      </section>

      {/* Live Featured Vacancies */}
      <section className="section-block" aria-labelledby="featured-heading">
        <div className="section-header-row">
          <div>
            <h2 id="featured-heading" className="section-title">
              Recent IT opportunities
            </h2>
            <p className="muted text-sm" style={{ margin: "4px 0 0" }}>
              Moderated openings published by verified employers.
            </p>
          </div>
          <Link to="/vacancies" className="section-link">
            <span>Browse all vacancies</span>
            <ChevronRightIcon size={16} />
          </Link>
        </div>

        {loading && <VacancySkeletonList count={3} label="Loading published vacancies..." />}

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
          <ul className="vacancy-feed" role="list">
            {featured.map((vacancy) => (
              <li key={vacancy.id}>
                <VacancyCard vacancy={vacancy} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* IT Tracks */}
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
              <span className="track-link-text">
                <strong className="card-title">{category.label}</strong>
                <span className="muted text-sm">{category.hint}</span>
              </span>
              <ChevronRightIcon size={18} className="track-link-chevron" />
            </Link>
          ))}
        </div>
      </section>

      {/* 3-step Candidate Process */}
      <section className="section-block section-ruled" aria-labelledby="how-heading">
        <h2 id="how-heading" className="section-title">
          How InternRadar works
        </h2>
        <ol className="steps-grid">
          <li className="step-item">
            <span className="step-number tabular-nums">01</span>
            <h3 className="card-title">Search verified openings</h3>
            <p className="muted text-sm step-copy">
              Filter moderated internships, trainee programs, and junior roles by city, work
              format, and experience requirement.
            </p>
          </li>
          <li className="step-item">
            <span className="step-number tabular-nums">02</span>
            <h3 className="card-title">Inspect fit before applying</h3>
            <p className="muted text-sm step-copy">
              Review matched skills, missing requirements, and clear advisory notices before
              spending time on an application.
            </p>
          </li>
          <li className="step-item">
            <span className="step-number tabular-nums">03</span>
            <h3 className="card-title">Apply and track every stage</h3>
            <p className="muted text-sm step-copy">
              Send your private CV directly, follow employer status updates, and confirm interview
              times in your local timezone.
            </p>
          </li>
        </ol>
      </section>

      {/* Dual-sided paths */}
      <section className="section-block section-ruled" aria-labelledby="benefits-heading">
        <h2 id="benefits-heading" className="section-title">
          Built for candidates and hiring teams
        </h2>
        <div className="audience-split">
          <div className="audience-col form-stack">
            <span className="audience-icon-badge" aria-hidden="true">
              <GraduationCapIcon size={20} />
            </span>
            <h3 className="card-title">Students and recent graduates</h3>
            <p className="muted text-sm step-copy" style={{ maxWidth: "52ch" }}>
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
            <span className="audience-icon-badge" aria-hidden="true">
              <BuildingIcon size={20} />
            </span>
            <h3 className="card-title">IT employers and recruiters</h3>
            <p className="muted text-sm step-copy" style={{ maxWidth: "52ch" }}>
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
