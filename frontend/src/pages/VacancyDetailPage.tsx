import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { FitAssessmentPanel } from "../components/FitAssessmentPanel.tsx";
import {
  EmptyState,
  ErrorBanner,
  InlineNotice,
  LoadingState,
  StatusBadge,
  useDocumentTitle,
} from "../components/ui.tsx";
import { useAuth } from "../context/AuthContext.tsx";
import type { PublicVacancyDetail } from "../services/apiTypes.ts";
import { ApiError, formatApiError } from "../services/httpClient.ts";
import {
  formatEmploymentType,
  formatEnglishRequirement,
  formatLocation,
  formatOpportunityType,
  formatSalary,
  formatWorkFormat,
  loadPublicVacancy,
} from "../services/vacancyService.ts";

export function VacancyDetailPage() {
  const { vacancyId } = useParams();
  const { session } = useAuth();
  const numericId = Number(vacancyId);

  const [vacancy, setVacancy] = useState<PublicVacancyDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useDocumentTitle(vacancy ? vacancy.title : "Vacancy Details");

  const fetchDetail = useCallback(
    async (signal?: AbortSignal) => {
      if (!Number.isInteger(numericId) || numericId <= 0) {
        setNotFound(true);
        setLoading(false);
        return;
      }
      setLoading(true);
      setNotFound(false);
      setError(null);
      try {
        const detail = await loadPublicVacancy(numericId, signal);
        setVacancy(detail);
      } catch (reason) {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        if (reason instanceof ApiError && reason.isNotFound) {
          setNotFound(true);
        } else {
          setError(formatApiError(reason, "We could not load this vacancy right now."));
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [numericId],
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchDetail(controller.signal);
    return () => controller.abort();
  }, [fetchDetail]);

  if (loading) {
    return (
      <div className="form-stack">
        <Link to="/vacancies" className="text-sm">
          ← Back to vacancies
        </Link>
        <LoadingState label="Loading vacancy details..." />
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="form-stack">
        <h1 id="main-content" tabIndex={-1} className="page-title">
          Vacancy unavailable
        </h1>
        <EmptyState
          title="This vacancy could not be found"
          description="It may have expired, been closed by the employer, or never been published."
          action={
            <Link to="/vacancies" className="btn btn-primary">
              Browse open vacancies
            </Link>
          }
        />
      </div>
    );
  }

  if (error || !vacancy) {
    return (
      <div className="form-stack">
        <Link to="/vacancies" className="text-sm">
          ← Back to vacancies
        </Link>
        <h1 id="main-content" tabIndex={-1} className="page-title">
          Vacancy details
        </h1>
        <ErrorBanner
          title="Could not load vacancy"
          message={error ?? "An unexpected error occurred."}
          onRetry={() => fetchDetail()}
        />
      </div>
    );
  }

  const salary = formatSalary(vacancy.salary_min, vacancy.salary_max, vacancy.salary_currency);
  const location = formatLocation(vacancy.city, vacancy.country, vacancy.work_format);
  const isCandidate = session.authenticated && session.user?.role === "candidate";
  const isImportedUnverifiedDelivery =
    vacancy.source_type === "ats" && vacancy.application_delivery_verified !== true;

  return (
    <div className="form-stack">
      <Link to="/vacancies" className="text-sm back-link">
        Back to vacancies
      </Link>

      <div className="detail-layout">
        <article className="surface-card form-stack">
          <div className="vacancy-row-main">
            <div>
              <div className="meta-row" style={{ marginBottom: "var(--space-2)" }}>
                <StatusBadge tone="accent">
                  {formatOpportunityType(vacancy.opportunity_type)}
                </StatusBadge>
                <StatusBadge>{formatWorkFormat(vacancy.work_format)}</StatusBadge>
                <StatusBadge>{formatEmploymentType(vacancy.employment_type)}</StatusBadge>
              </div>
              <h1 id="main-content" tabIndex={-1} className="page-title">
                {vacancy.title}
              </h1>
              <div className="vacancy-row-subline" style={{ marginTop: 6 }}>
                <Link to={`/companies/${vacancy.company.id}`} className="vacancy-company-link">
                  {vacancy.company.name}
                </Link>
                <span className="vacancy-location">{location}</span>
              </div>
            </div>

            <div className="notice-actions">
              {isImportedUnverifiedDelivery && vacancy.source_url ? (
                <a
                  href={vacancy.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary"
                >
                  Open original listing
                </a>
              ) : isCandidate ? (
                <Link
                  to={`/candidate/applications?apply=${vacancy.id}`}
                  className="btn btn-primary"
                >
                  Apply with CV
                </Link>
              ) : (
                <Link to="/auth/sign-in" className="btn btn-primary">
                  Sign in to apply
                </Link>
              )}
            </div>
          </div>

          {/* Honest #60 R1 disclosure if an imported listing lacks verified internal employer delivery */}
          {isImportedUnverifiedDelivery && (
            <InlineNotice tone="warning" title="External source listing">
              <span className="text-sm">
                This listing was collected from {vacancy.source_name ?? "an external ATS source"}.
                Direct application delivery to this employer inside InternRadar has not been
                verified; use the original source link to apply.
              </span>
            </InlineNotice>
          )}

          <dl className="detail-facts">
            <div>
              <dt>Location</dt>
              <dd>{location}</dd>
            </div>
            <div>
              <dt>Experience</dt>
              <dd>{vacancy.experience_required ? "Experience required" : "No experience required"}</dd>
            </div>
            <div>
              <dt>English</dt>
              <dd>{formatEnglishRequirement(vacancy.english_requirement)}</dd>
            </div>
            <div>
              <dt>Compensation</dt>
              <dd>{salary ?? "Not stated"}</dd>
            </div>
            <div>
              <dt>Open positions</dt>
              <dd>{vacancy.position_count}</dd>
            </div>
            <div>
              <dt>Application deadline</dt>
              <dd>{vacancy.application_deadline ?? "Open until filled"}</dd>
            </div>
          </dl>

          <section aria-labelledby="skills-heading" className="form-stack">
            <h2 id="skills-heading" className="card-title">
              Required skills
            </h2>
            {vacancy.required_skills.length > 0 ? (
              <ul className="skill-tags" role="list">
                {vacancy.required_skills.map((skill) => (
                  <li key={skill}>
                    <StatusBadge>{skill}</StatusBadge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted text-sm" style={{ margin: 0 }}>
                No structured skill tags listed on this vacancy.
              </p>
            )}
          </section>

          <section aria-labelledby="description-heading" className="form-stack">
            <h2 id="description-heading" className="card-title">
              Role description
            </h2>
            <p className="detail-description">{vacancy.description}</p>
          </section>

          <hr className="divider" />

          <section aria-labelledby="company-summary-heading" className="form-stack">
            <div className="section-header-row">
              <h2 id="company-summary-heading" className="card-title">
                About {vacancy.company.name}
              </h2>
              <Link to={`/companies/${vacancy.company.id}`} className="text-sm">
                View company profile
              </Link>
            </div>
            {vacancy.company.description ? (
              <p className="muted text-sm" style={{ margin: 0 }}>
                {vacancy.company.description}
              </p>
            ) : (
              <p className="muted text-sm" style={{ margin: 0 }}>
                Verified employer on InternRadar.
              </p>
            )}
          </section>
        </article>

        {/* Fit assessment placed beside requirements on desktop, directly below on mobile */}
        <FitAssessmentPanel vacancy={vacancy} />
      </div>
    </div>
  );
}
