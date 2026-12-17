import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { CloseIcon, SlidersIcon } from "../components/Icons.tsx";
import { VacancyCard } from "../components/VacancyCard.tsx";
import { JoobleSearch } from "../components/JoobleSearch.tsx";
import {
  Button,
  EmptyState,
  ErrorBanner,
  VacancySkeletonList,
  useDocumentTitle,
} from "../components/ui.tsx";
import { EMPTY_BASIC_FILTERS } from "../services/apiTypes.ts";
import type {
  BasicVacancyFilters,
  OpportunityType,
  PaginatedResponse,
  PublicVacancySummary,
  WorkFormat,
} from "../services/apiTypes.ts";
import { formatApiError } from "../services/httpClient.ts";
import {
  buildPublicVacancySearchParams,
  formatOpportunityType,
  formatWorkFormat,
  loadPublicVacancies,
} from "../services/vacancyService.ts";

const VALID_WORK_FORMATS = new Set<WorkFormat>(["remote", "hybrid", "on_site"]);
const VALID_OPPORTUNITY_TYPES = new Set<OpportunityType>(["internship", "trainee", "junior"]);

function parseFiltersFromParams(searchParams: URLSearchParams): BasicVacancyFilters {
  const wf = searchParams.get("work_format") ?? "";
  const opp = searchParams.get("opportunity_type") ?? "";
  const exp = searchParams.get("experience_required") ?? "";
  return {
    q: searchParams.get("q") ?? "",
    country: searchParams.get("country") ?? "",
    city: searchParams.get("city") ?? "",
    work_format: VALID_WORK_FORMATS.has(wf as WorkFormat) ? (wf as WorkFormat) : "",
    opportunity_type: VALID_OPPORTUNITY_TYPES.has(opp as OpportunityType)
      ? (opp as OpportunityType)
      : "",
    experience_required: exp === "true" || exp === "false" ? exp : "",
  };
}

function parsePage(searchParams: URLSearchParams): number {
  const raw = Number(searchParams.get("page"));
  return Number.isInteger(raw) && raw >= 1 ? raw : 1;
}

export function VacancySearchPage() {
  useDocumentTitle("Search Vacancies");
  const [searchParams, setSearchParams] = useSearchParams();

  const appliedFilters = useMemo(() => parseFiltersFromParams(searchParams), [searchParams]);
  const currentPage = useMemo(() => parsePage(searchParams), [searchParams]);

  const [draftFilters, setDraftFilters] = useState<BasicVacancyFilters>(appliedFilters);
  const [filtersOpenMobile, setFiltersOpenMobile] = useState(false);
  const [data, setData] = useState<(PaginatedResponse<PublicVacancySummary> & { jooble_available?: boolean }) | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraftFilters(appliedFilters);
  }, [appliedFilters]);

  const activeFilterChips = useMemo(() => {
    const chips: { key: keyof BasicVacancyFilters; label: string }[] = [];
    if (appliedFilters.q) chips.push({ key: "q", label: `Search: ${appliedFilters.q}` });
    if (appliedFilters.country)
      chips.push({ key: "country", label: `Country: ${appliedFilters.country}` });
    if (appliedFilters.city) chips.push({ key: "city", label: `City: ${appliedFilters.city}` });
    if (appliedFilters.work_format)
      chips.push({
        key: "work_format",
        label: formatWorkFormat(appliedFilters.work_format),
      });
    if (appliedFilters.opportunity_type)
      chips.push({
        key: "opportunity_type",
        label: formatOpportunityType(appliedFilters.opportunity_type),
      });
    if (appliedFilters.experience_required)
      chips.push({
        key: "experience_required",
        label:
          appliedFilters.experience_required === "false"
            ? "No experience required"
            : "Experience required",
      });
    return chips;
  }, [appliedFilters]);

  const hasActiveFilters = activeFilterChips.length > 0;
  const joobleQuery = buildPublicVacancySearchParams(appliedFilters).toString();

  const fetchVacancies = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const result = await loadPublicVacancies({
          filters: appliedFilters,
          page: currentPage,
          pageSize: 20,
          signal,
        });
        setData(result);
      } catch (reason) {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setError(
          formatApiError(
            reason,
            "Could not load vacancies right now. Your search terms and filters are preserved.",
          ),
        );
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [appliedFilters, currentPage],
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchVacancies(controller.signal);
    return () => controller.abort();
  }, [fetchVacancies]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFiltersOpenMobile(false);
    setSearchParams(buildPublicVacancySearchParams(draftFilters, 1));
  };

  const handleClearFilters = () => {
    setDraftFilters(EMPTY_BASIC_FILTERS);
    setFiltersOpenMobile(false);
    setSearchParams(new URLSearchParams());
  };

  const handleRemoveFilter = (key: keyof BasicVacancyFilters) => {
    const next = { ...appliedFilters, [key]: "" };
    setDraftFilters(next);
    setSearchParams(buildPublicVacancySearchParams(next, 1));
  };

  const applyRemoteInternships = () => {
    const isActive = appliedFilters.work_format === "remote" && appliedFilters.opportunity_type === "internship";
    const nextFilters: BasicVacancyFilters = {
      ...appliedFilters,
      work_format: isActive ? "" : "remote",
      opportunity_type: isActive ? "" : "internship",
    };
    setDraftFilters(nextFilters);
    setSearchParams(buildPublicVacancySearchParams(nextFilters, 1));
  };

  const goToPage = (nextPage: number) => {
    setSearchParams(buildPublicVacancySearchParams(appliedFilters, nextPage));
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  return (
    <div className="form-stack" style={{ gap: "var(--space-6)" }}>
      <div className="search-page-header">
        <div className="search-header-top">
          <div>
            <h1 id="main-content" tabIndex={-1} className="page-title">
              Search IT vacancies
            </h1>
            <p className="muted" style={{ margin: "6px 0 0" }}>
              Filter approved internships, trainee programs, and junior IT positions.
            </p>
          </div>

          <div className="mobile-filter-bar">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              aria-expanded={filtersOpenMobile}
              aria-controls="vacancy-filters-form"
              onClick={() => setFiltersOpenMobile((prev) => !prev)}
            >
              <SlidersIcon size={15} />
              <span>
                {filtersOpenMobile ? "Hide filters" : "Filters"}
                {activeFilterChips.length > 0 ? ` (${activeFilterChips.length})` : ""}
              </span>
            </Button>
          </div>
        </div>

        {hasActiveFilters && (
          <div className="active-filters-bar" aria-label="Active filters">
            {activeFilterChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                className="filter-chip-btn"
                onClick={() => handleRemoveFilter(chip.key)}
                aria-label={`Remove ${chip.label} filter`}
              >
                <span>{chip.label}</span>
                <CloseIcon size={13} />
              </button>
            ))}
            <button
              type="button"
              className="filter-clear-link"
              onClick={handleClearFilters}
            >
              Clear all
            </button>
          </div>
        )}
      </div>

      <div className="search-layout">
        <div className="search-shortcuts">
          <Button
            type="button"
            variant={appliedFilters.work_format === "remote" && appliedFilters.opportunity_type === "internship" ? "primary" : "secondary"}
            aria-pressed={appliedFilters.work_format === "remote" && appliedFilters.opportunity_type === "internship"}
            onClick={applyRemoteInternships}
          >
            Remote internships
          </Button>
        </div>
        <form
          id="vacancy-filters-form"
          role="search"
          className={`filter-panel${filtersOpenMobile ? " is-mobile-open" : ""}`}
          onSubmit={handleSubmit}
          action="/vacancies"
          method="GET"
          aria-labelledby="filter-heading"
        >
          <div className="filter-panel-header">
            <h2 id="filter-heading" className="card-title filter-panel-title">
              <SlidersIcon size={16} />
              <span>Filters</span>
            </h2>
            {hasActiveFilters && (
              <button type="button" className="filter-reset-inline" onClick={handleClearFilters}>
                Reset
              </button>
            )}
          </div>

            <div className="form-field">
              <label className="form-label" htmlFor="filter-q">
                Keyword
              </label>
              <input
                id="filter-q"
                name="q"
                type="search"
                className="input"
                value={draftFilters.q}
                onChange={(event) =>
                  setDraftFilters((prev) => ({ ...prev, q: event.target.value }))
                }
                placeholder="Role, company, or skill"
                enterKeyHint="search"
                spellCheck={false}
              />
            </div>

            <div className="filter-location-grid">
              <div className="form-field">
                <label className="form-label" htmlFor="filter-country">
                  Country
                </label>
                <input
                  id="filter-country"
                  name="country"
                  type="text"
                  list="country-suggestions"
                  className="input"
                  value={draftFilters.country}
                  onChange={(event) =>
                    setDraftFilters((prev) => ({ ...prev, country: event.target.value }))
                  }
                  placeholder="Kazakhstan"
                />
                <datalist id="country-suggestions">
                  <option value="Kazakhstan" />
                  <option value="Uzbekistan" />
                  <option value="Kyrgyzstan" />
                </datalist>
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="filter-city">
                  City
                </label>
                <input
                  id="filter-city"
                  name="city"
                  type="text"
                  list="city-suggestions"
                  className="input"
                  value={draftFilters.city}
                  onChange={(event) =>
                    setDraftFilters((prev) => ({ ...prev, city: event.target.value }))
                  }
                  placeholder="Almaty, Astana"
                />
                <datalist id="city-suggestions">
                  <option value="Almaty" />
                  <option value="Astana" />
                  <option value="Shymkent" />
                  <option value="Karaganda" />
                  <option value="Aktau" />
                  <option value="Atyrau" />
                </datalist>
              </div>
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="filter-work-format">
                Work format
              </label>
              <select
                id="filter-work-format"
                name="work_format"
                className="select"
                value={draftFilters.work_format}
                onChange={(event) =>
                  setDraftFilters((prev) => ({
                    ...prev,
                    work_format: event.target.value as WorkFormat | "",
                  }))
                }
              >
                <option value="">Any format</option>
                <option value="remote">Remote</option>
                <option value="hybrid">Hybrid</option>
                <option value="on_site">On-site</option>
              </select>
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="filter-opportunity-type">
                Opportunity type
              </label>
              <select
                id="filter-opportunity-type"
                name="opportunity_type"
                className="select"
                value={draftFilters.opportunity_type}
                onChange={(event) =>
                  setDraftFilters((prev) => ({
                    ...prev,
                    opportunity_type: event.target.value as OpportunityType | "",
                  }))
                }
              >
                <option value="">All levels</option>
                <option value="internship">Internship</option>
                <option value="trainee">Trainee</option>
                <option value="junior">Junior</option>
              </select>
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="filter-experience">
                Experience requirement
              </label>
              <select
                id="filter-experience"
                name="experience_required"
                className="select"
                value={draftFilters.experience_required}
                onChange={(event) =>
                  setDraftFilters((prev) => ({
                    ...prev,
                    experience_required: event.target.value as "" | "true" | "false",
                  }))
                }
              >
                <option value="">Any</option>
                <option value="false">No experience required</option>
                <option value="true">Experience required</option>
              </select>
            </div>

            <div className="form-stack" style={{ gap: "var(--space-2)" }}>
              <Button type="submit" variant="primary" loading={loading}>
                Apply filters
              </Button>
              <Button type="button" variant="ghost" onClick={handleClearFilters}>
                Clear filters
              </Button>
            </div>
          </form>

        <section aria-labelledby="results-heading" className="form-stack">
          <div className="section-header-row">
            <h2 id="results-heading" className="section-title">
              Results
            </h2>
            {!loading && data && (
              <span className="text-sm muted tabular-nums" role="status" aria-live="polite">
                {data.count} {data.count === 1 ? "vacancy" : "vacancies"} found
              </span>
            )}
          </div>

          {loading && <VacancySkeletonList count={3} label="Searching vacancies..." />}

          {/* Approved error state: error + Retry while retaining search terms & filters */}
          {!loading && error && (
            <ErrorBanner
              title="Could not load search results"
              message={error}
              onRetry={() => fetchVacancies()}
            />
          )}

          {/* Approved empty state: explain no matches and provide clear filters action */}
          {!loading && !error && data && data.results.length === 0 && (
            <EmptyState
              title="No matching vacancies"
              description={
                hasActiveFilters
                  ? "No approved vacancies match your current filters. Clear filters to browse all open IT opportunities."
                  : "There are no published vacancies right now. Check back soon as verified employers post new openings."
              }
              action={
                hasActiveFilters ? (
                  <Button variant="primary" onClick={handleClearFilters}>
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          )}

          {!loading && !error && data && data.results.length > 0 && (
            <>
              <ul className="vacancy-feed" role="list">
                {data.results.map((vacancy) => (
                  <li key={vacancy.id}>
                    <VacancyCard vacancy={vacancy} />
                  </li>
                ))}
              </ul>

              {(data.previous !== null || data.next !== null) && (
                <nav className="pagination-bar" aria-label="Pagination">
                  <span className="text-sm muted tabular-nums">
                    Page {data.page} of {Math.max(1, Math.ceil(data.count / data.page_size))}
                  </span>
                  <div className="pagination-controls">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={data.previous === null}
                      onClick={() => data.previous !== null && goToPage(data.previous)}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={data.next === null}
                      onClick={() => data.next !== null && goToPage(data.next)}
                    >
                      Next
                    </Button>
                  </div>
                </nav>
              )}
            </>
          )}
          {data?.jooble_available && !appliedFilters.work_format && !appliedFilters.experience_required && (
            <JoobleSearch key={joobleQuery} query={joobleQuery} />
          )}
        </section>
      </div>
    </div>
  );
}
