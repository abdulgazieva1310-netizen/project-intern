import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CompanyAvatar } from "../components/CompanyAvatar.tsx";
import { FitAssessmentPanel } from "../components/FitAssessmentPanel.tsx";
import {
  BriefcaseIcon,
  BuildingIcon,
  ChevronLeftIcon,
  ExternalLinkIcon,
  GlobeIcon,
  MapPinIcon,
} from "../components/Icons.tsx";
import {
  Button,
  EmptyState,
  ErrorBanner,
  InlineNotice,
  LoadingState,
  StatusBadge,
  useDocumentTitle,
} from "../components/ui.tsx";
import { useAuth } from "../context/AuthContext.tsx";
import type { PublicVacancyDetail } from "../services/apiTypes.ts";
import {
  addCandidateFavorite,
  loadCandidateFavorites,
  removeCandidateFavorite,
} from "../services/candidateService.ts";
import { ApiError, formatApiError } from "../services/httpClient.ts";
import {
  formatDeadlineDate,
  formatEmploymentType,
  formatEnglishRequirement,
  formatLocation,
  formatOpportunityType,
  formatSalary,
  formatWorkFormat,
  loadPublicVacancy,
  requiresExternalApplication,
  safeExternalHttpUrl,
} from "../services/vacancyService.ts";

export function VacancyDetailPage() {
  const { vacancyId } = useParams();
  const { session } = useAuth();
  const numericId = Number(vacancyId);

  const [vacancy, setVacancy] = useState<PublicVacancyDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [loadingBookmark, setLoadingBookmark] = useState(false);
  const [savingBookmark, setSavingBookmark] = useState(false);
  const [bookmarkError, setBookmarkError] = useState<string | null>(null);
  const [failedBookmarkAction, setFailedBookmarkAction] = useState<
    "load" | "save" | "remove" | null
  >(null);
  const [bookmarkAnnouncement, setBookmarkAnnouncement] = useState("");
  const favoriteFetchRef = useRef<AbortController | null>(null);
  const savingBookmarkRef = useRef(false);
  const activeVacancyIdRef = useRef<number | null>(null);

  const isCandidate = session.authenticated && session.user?.role === "candidate";

  useDocumentTitle(vacancy ? vacancy.title : "Vacancy Details");

  const hydrateFavoriteState = useCallback(
    async (targetVacancyId: number) => {
      favoriteFetchRef.current?.abort();
      const controller = new AbortController();
      favoriteFetchRef.current = controller;
      setLoadingBookmark(true);
      setBookmarkError(null);
      setFailedBookmarkAction(null);
      try {
        const response = await loadCandidateFavorites(controller.signal);
        if (controller.signal.aborted) return;
        setSaved(response.results.some((item) => item.vacancy.id === targetVacancyId));
      } catch (reason) {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setFailedBookmarkAction("load");
        setBookmarkError(
          formatApiError(reason, "Could not load your saved status for this vacancy."),
        );
      } finally {
        if (!controller.signal.aborted) setLoadingBookmark(false);
      }
    },
    [],
  );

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
          setError(formatApiError(reason, "Could not load this vacancy right now."));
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

  useEffect(() => {
    favoriteFetchRef.current?.abort();
    activeVacancyIdRef.current = Number.isInteger(numericId) && numericId > 0 ? numericId : null;
    savingBookmarkRef.current = false;
    setSaved(false);
    setLoadingBookmark(false);
    setSavingBookmark(false);
    setBookmarkError(null);
    setFailedBookmarkAction(null);
    setBookmarkAnnouncement("");
    if (!isCandidate || !vacancy || vacancy.id !== numericId) return;
    void hydrateFavoriteState(vacancy.id);
    return () => {
      favoriteFetchRef.current?.abort();
    };
  }, [hydrateFavoriteState, isCandidate, numericId, vacancy]);

  const performBookmarkAction = async (action: "save" | "remove") => {
    if (!vacancy || savingBookmarkRef.current) return;
    const targetId = vacancy.id;
    const targetTitle = vacancy.title;
    savingBookmarkRef.current = true;
    setSavingBookmark(true);
    setBookmarkError(null);
    setFailedBookmarkAction(null);
    try {
      if (action === "remove") {
        await removeCandidateFavorite(targetId);
        if (activeVacancyIdRef.current !== targetId) return;
        setSaved(false);
        setBookmarkAnnouncement(`Removed "${targetTitle}" from saved vacancies.`);
      } else {
        await addCandidateFavorite(targetId);
        if (activeVacancyIdRef.current !== targetId) return;
        setSaved(true);
        setBookmarkAnnouncement(`Saved "${targetTitle}" to your bookmarks.`);
      }
    } catch (reason) {
      if (activeVacancyIdRef.current !== targetId) return;
      setFailedBookmarkAction(action);
      setBookmarkError(
        formatApiError(
          reason,
          action === "remove"
            ? "Could not remove this vacancy from your saved bookmarks."
            : "Could not save this vacancy to your bookmarks.",
        ),
      );
    } finally {
      if (activeVacancyIdRef.current === targetId) {
        savingBookmarkRef.current = false;
        setSavingBookmark(false);
      }
    }
  };

  if (loading) {
    return (
      <div className="form-stack">
        <Link to="/vacancies" className="text-sm back-link">
          <ChevronLeftIcon size={16} />
          <span>Back to vacancies</span>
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
        <Link to="/vacancies" className="text-sm back-link">
          <ChevronLeftIcon size={16} />
          <span>Back to vacancies</span>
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
  const deadline = formatDeadlineDate(vacancy.application_deadline);
  const isDemoVacancy = vacancy.is_demo === true;
  const externalOnly = requiresExternalApplication(vacancy);
  const sourceUrl = safeExternalHttpUrl(vacancy.source_url);

  const bookmarkButton = isCandidate ? (
    <Button
      type="button"
      variant="secondary"
      loading={savingBookmark}
      disabled={loadingBookmark}
      aria-pressed={saved}
      aria-label={saved ? `Saved: ${vacancy.title}` : `Save: ${vacancy.title}`}
      onClick={() => void performBookmarkAction(saved ? "remove" : "save")}
    >
      {saved ? "Saved" : "Save"}
    </Button>
  ) : null;

  return (
    <div className="form-stack">
      <Link to="/vacancies" className="text-sm back-link">
        <ChevronLeftIcon size={16} />
        <span>Back to vacancies</span>
      </Link>

      <div className="detail-layout">
        <article className="surface-card form-stack" style={{ gap: "var(--space-6)" }}>
          <div className="detail-hero-header">
            <div className="detail-hero-lead">
              <CompanyAvatar name={vacancy.company.name} size="lg" />
              <div>
                <div className="meta-row" style={{ marginBottom: "var(--space-2)" }}>
                  <StatusBadge tone="accent">
                    {formatOpportunityType(vacancy.opportunity_type)}
                  </StatusBadge>
                  <StatusBadge>
                    {vacancy.work_format === "remote" ? (
                      <GlobeIcon size={13} />
                    ) : (
                      <BuildingIcon size={13} />
                    )}
                    <span>{formatWorkFormat(vacancy.work_format)}</span>
                  </StatusBadge>
                  <StatusBadge>
                    <BriefcaseIcon size={13} />
                    <span>{formatEmploymentType(vacancy.employment_type)}</span>
                  </StatusBadge>
                  {vacancy.is_demo && (
                    <StatusBadge tone="warning">Demo data</StatusBadge>
                  )}
                </div>
                <h1 id="main-content" tabIndex={-1} className="page-title">
                  {vacancy.title}
                </h1>
                <div className="vacancy-card-subline" style={{ marginTop: 6 }}>
                  <Link to={`/companies/${vacancy.company.id}`} className="vacancy-company-link">
                    {vacancy.company.name}
                  </Link>
                  <span className="inline-meta">
                    <MapPinIcon size={14} />
                    <span>{location}</span>
                  </span>
                </div>
              </div>
            </div>

            <div className="vacancy-card-right detail-hero-cta">
              {salary ? (
                <span className="salary-figure salary-figure-lg tabular-nums">{salary}</span>
              ) : (
                <span className="text-sm muted">Salary not stated</span>
              )}
              <div className="notice-actions" style={{ marginTop: "var(--space-2)" }}>
                {isDemoVacancy ? (
                  <>
                    <Button type="button" variant="primary" disabled>
                      Apply disabled (demo)
                    </Button>
                    {bookmarkButton}
                  </>
                ) : externalOnly && sourceUrl ? (
                  <>
                    <a
                      href={sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-primary"
                    >
                      <span>Open original listing</span>
                      <ExternalLinkIcon size={15} />
                    </a>
                    {bookmarkButton}
                  </>
                ) : externalOnly ? (
                  bookmarkButton
                ) : isCandidate ? (
                  <>
                    <Link
                      to={`/candidate/applications?apply=${vacancy.id}`}
                      className="btn btn-primary"
                    >
                      Apply with CV
                    </Link>
                    {bookmarkButton}
                  </>
                ) : (
                  <Link to="/auth/sign-in" className="btn btn-primary">
                    Sign in to apply
                  </Link>
                )}
              </div>
            </div>
          </div>

          <div className="visually-hidden" role="status" aria-live="polite">
            {bookmarkAnnouncement}
          </div>

          {bookmarkError && (
            <ErrorBanner
              title={
                failedBookmarkAction === "load"
                  ? "Could not check saved status"
                  : "Could not update saved vacancy"
              }
              message={bookmarkError}
              onRetry={
                failedBookmarkAction === "load"
                  ? () => void hydrateFavoriteState(vacancy.id)
                  : failedBookmarkAction
                    ? () => void performBookmarkAction(failedBookmarkAction)
                    : undefined
              }
            />
          )}

          {isDemoVacancy && (
            <InlineNotice tone="warning" title="Demo vacancy — assessment only">
              <span className="text-sm">
                This synthetic demo vacancy is provided for CV-to-vacancy ranking, skill-gap
                analysis, and evidence-based AI assessment only. Applications are disabled and
                no employer will receive submissions.
              </span>
            </InlineNotice>
          )}

          {externalOnly && (
            <InlineNotice tone="warning" title="External source listing">
              <span className="text-sm">
                This listing was collected from {vacancy.source_name ?? "an external ATS source"}.
                Direct application delivery to this employer inside InternRadar has not been
                verified. {sourceUrl ? "Use the original source link to apply." : "The original listing link is unavailable."}
              </span>
            </InlineNotice>
          )}

          {/* Non-duplicated, high-signal facts bar (Location & Salary already prominent in header) */}
          <dl className="detail-facts detail-facts-quad">
            <div>
              <dt>Experience</dt>
              <dd>{vacancy.experience_required ? (externalOnly ? "Check original listing" : "Prior experience") : "None required"}</dd>
            </div>
            <div>
              <dt>English</dt>
              <dd>{formatEnglishRequirement(vacancy.english_requirement)}</dd>
            </div>
            <div>
              <dt>Open positions</dt>
              <dd className="tabular-nums">{vacancy.position_count}</dd>
            </div>
            <div>
              <dt>Application deadline</dt>
              <dd className="tabular-nums">{deadline ?? "Open until filled"}</dd>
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
                    <span className="skill-pill">{skill}</span>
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
              <Link to={`/companies/${vacancy.company.id}`} className="section-link">
                View company profile
              </Link>
            </div>
            {vacancy.company.description ? (
              <p className="muted text-sm step-copy" style={{ maxWidth: "65ch" }}>
                {vacancy.company.description}
              </p>
            ) : (
              <p className="muted text-sm" style={{ margin: 0 }}>
                {vacancy.source_type === "ats" ? "External listing." : "Verified employer on InternRadar."}
              </p>
            )}
          </section>
        </article>

        <FitAssessmentPanel key={vacancy.id} vacancy={vacancy} />
      </div>
    </div>
  );
}
