import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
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
        Back to vacancies
      </Link>
      <article className="surface-card form-stack">
        <div className="vacancy-row-main">
          <div>
            <StatusBadge tone="success">Verified employer</StatusBadge>
            <h1 id="main-content" tabIndex={-1} className="page-title" style={{ marginTop: 8 }}>
              {company.name}
            </h1>
            {hq && (
              <p className="muted" style={{ margin: "4px 0 0" }}>
                Headquarters: {hq}
              </p>
            )}
          </div>
          <Link
            to={`/vacancies?q=${encodeURIComponent(company.name)}`}
            className="btn btn-secondary btn-sm"
          >
            Search roles at {company.name}
          </Link>
        </div>

        <dl className="detail-facts">
          <div>
            <dt>Company size</dt>
            <dd>{company.size || "Not stated"}</dd>
          </div>
          <div>
            <dt>Website</dt>
            <dd>
              {company.website ? (
                <a href={company.website} target="_blank" rel="noopener noreferrer">
                  {company.website}
                </a>
              ) : (
                "Not stated"
              )}
            </dd>
          </div>
        </dl>

        {company.description && <p className="detail-description">{company.description}</p>}
      </article>
    </div>
  );
}
