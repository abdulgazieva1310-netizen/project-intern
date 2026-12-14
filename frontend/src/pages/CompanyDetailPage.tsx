import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CompanyAvatar } from "../components/CompanyAvatar.tsx";
import {
  ArrowRightIcon,
  ChevronLeftIcon,
  ExternalLinkIcon,
  MapPinIcon,
} from "../components/Icons.tsx";
import {
  EmptyState,
  ErrorBanner,
  LoadingState,
  StatusBadge,
  useDocumentTitle,
} from "../components/ui.tsx";
import type { PublicCompanyProfile } from "../services/apiTypes.ts";
import { ApiError, formatApiError } from "../services/httpClient.ts";
import { loadPublicCompany } from "../services/vacancyService.ts";

export function CompanyDetailPage() {
  const { companyId } = useParams();
  const numericId = Number(companyId);

  const [company, setCompany] = useState<PublicCompanyProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useDocumentTitle(company ? company.name : "Company Profile");

  const fetchCompany = useCallback(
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
        setCompany(await loadPublicCompany(numericId, signal));
      } catch (reason) {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        if (reason instanceof ApiError && reason.isNotFound) {
          setNotFound(true);
        } else {
          setError(formatApiError(reason, "Could not load this company profile."));
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [numericId],
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchCompany(controller.signal);
    return () => controller.abort();
  }, [fetchCompany]);

  if (loading) {
    return <LoadingState label="Loading company profile..." />;
  }

  if (notFound) {
    return (
      <div className="form-stack">
        <h1 id="main-content" tabIndex={-1} className="page-title">
          Company unavailable
        </h1>
        <EmptyState
          title="Company profile not found"
          description="Only verified and approved companies appear publicly on InternRadar."
          action={
            <Link to="/vacancies" className="btn btn-primary">
              Browse vacancies
            </Link>
          }
        />
      </div>
    );
  }

  if (error || !company) {
    return (
      <ErrorBanner
        title="Could not load company profile"
        message={error ?? "An unexpected error occurred."}
        onRetry={() => fetchCompany()}
      />
    );
  }

  const hq = [company.headquarters_city, company.headquarters_country].filter(Boolean).join(", ");

  return (
    <div className="form-stack">
      <Link to="/vacancies" className="text-sm back-link">
        <ChevronLeftIcon size={16} />
        <span>Back to vacancies</span>
      </Link>
      <article className="surface-card form-stack" style={{ gap: "var(--space-6)" }}>
        <div className="detail-hero-header">
          <div className="detail-hero-lead">
            <CompanyAvatar name={company.name} size="lg" />
            <div>
              <StatusBadge tone="success">Verified employer</StatusBadge>
              <h1 id="main-content" tabIndex={-1} className="page-title" style={{ marginTop: 8 }}>
                {company.name}
              </h1>
              {hq && (
                <p className="inline-meta text-sm" style={{ margin: "6px 0 0" }}>
                  <MapPinIcon size={14} />
                  <span>Headquarters: {hq}</span>
                </p>
              )}
            </div>
          </div>
          <Link
            to={`/vacancies?q=${encodeURIComponent(company.name)}`}
            className="btn btn-primary btn-sm"
          >
            <span>Open roles at {company.name}</span>
            <ArrowRightIcon size={14} />
          </Link>
        </div>

        <dl className="detail-facts">
          <div>
            <dt>Company size</dt>
            <dd className="tabular-nums">{company.size || "Not stated"}</dd>
          </div>
          <div>
            <dt>Website</dt>
            <dd>
              {company.website ? (
                <a
                  href={company.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-ext-link"
                >
                  <span>{company.website.replace(/^https?:\/\//, "")}</span>
                  <ExternalLinkIcon size={13} />
                </a>
              ) : (
                "Not stated"
              )}
            </dd>
          </div>
        </dl>

        {company.description && (
          <section aria-labelledby="company-about-heading" className="form-stack" style={{ gap: "var(--space-2)" }}>
            <h2 id="company-about-heading" className="card-title">
              About {company.name}
            </h2>
            <p className="detail-description">{company.description}</p>
          </section>
        )}
      </article>
    </div>
  );
}
