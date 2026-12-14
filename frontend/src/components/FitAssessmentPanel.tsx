import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext.tsx";
import type { FitAssessmentResult, MatchLevel, PublicVacancyDetail } from "../services/apiTypes.ts";
import { formatApiError } from "../services/httpClient.ts";
import {
  createDevMockEvidenceAssessment,
  evaluateVacancyMatch,
  isDevMockEvidenceEnabled,
} from "../services/matchingService.ts";
import { Button, ErrorBanner, InlineNotice, StatusBadge } from "./ui.tsx";

const MATCH_LEVEL_META: Record<
  MatchLevel,
  { label: string; tone: "success" | "accent" | "warning" | "neutral" }
> = {
  strong: { label: "Strong skill overlap", tone: "success" },
  moderate: { label: "Moderate skill overlap", tone: "accent" },
  developing: { label: "Developing skill overlap", tone: "warning" },
  insufficient_data: { label: "Insufficient data", tone: "neutral" },
};

export function FitAssessmentPanel({ vacancy }: { vacancy: PublicVacancyDetail }) {
  const { session } = useAuth();
  const [result, setResult] = useState<FitAssessmentResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isCandidate = session.authenticated && session.user?.role === "candidate";
  const showDevMockButton = isDevMockEvidenceEnabled();

  const runLiveAssessment = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await evaluateVacancyMatch(vacancy.id);
      setResult(response);
    } catch (reason) {
      setError(
        formatApiError(
          reason,
          "Fit assessment could not be completed right now. Vacancy details and applying remain available.",
        ),
      );
    } finally {
      setLoading(false);
    }
  };

  const runDevMockPreview = () => {
    setError(null);
    setResult(createDevMockEvidenceAssessment(vacancy));
  };

  return (
    <aside className="surface-card form-stack" aria-labelledby="fit-assessment-heading">
      <div>
        <h2 id="fit-assessment-heading" className="card-title">
          Fit assessment
        </h2>
        <p className="muted text-sm" style={{ margin: "6px 0 0" }}>
          Compare your listed skills against this vacancy&apos;s stated requirements before deciding
          to apply.
        </p>
      </div>

      {/* Approved Design Review transparency notice before requesting AI analysis */}
      <InlineNotice tone="info" title="What data is used">
        <p className="text-sm" style={{ margin: 0 }}>
          This comparison uses only your candidate profile skill list and this vacancy&apos;s
          required skills. Private profile fields and CV files are not sent in the baseline
          comparison. Results are advisory, never a hiring guarantee.
        </p>
      </InlineNotice>

      {!session.authenticated ? (
        <div className="form-stack">
          <p className="text-sm muted" style={{ margin: 0 }}>
            Sign in with a candidate account to check your skill overlap for this role.
          </p>
          <div className="notice-actions">
            <Link to="/auth/sign-in" className="btn btn-primary btn-sm">
              Sign in as candidate
            </Link>
            <Link to="/auth/register" className="btn btn-secondary btn-sm">
              Create account
            </Link>
          </div>
        </div>
      ) : !isCandidate ? (
        <p className="text-sm muted" style={{ margin: 0 }}>
          Fit assessment is available to candidate accounts. You are currently signed in as{" "}
          <strong>{session.user?.role}</strong>.
        </p>
      ) : (
        <div className="notice-actions">
          <Button variant="primary" loading={loading} onClick={runLiveAssessment}>
            {result && !result.is_dev_mock ? "Re-run fit assessment" : "Check my fit"}
          </Button>
          {showDevMockButton && (
            <Button variant="secondary" size="sm" onClick={runDevMockPreview}>
              Preview #78 evidence (Dev mock)
            </Button>
          )}
        </div>
      )}

      {!isCandidate && showDevMockButton && (
        <div className="notice-actions">
          <Button variant="secondary" size="sm" onClick={runDevMockPreview}>
            Preview #78 evidence (Dev mock)
          </Button>
        </div>
      )}

      {loading && (
        <div className="loading-row text-sm" role="progressbar" aria-label="Analyzing fit">
          <span className="spinner" aria-hidden="true" />
          <span>Comparing listed skills against vacancy requirements...</span>
        </div>
      )}

      {/* Approved AI-unavailable state: explain clearly while keeping vacancy details & applying usable */}
      {error && (
        <ErrorBanner
          title="Fit assessment unavailable"
          message={`${error} You can still read the full vacancy details and apply normally.`}
          onRetry={isCandidate ? runLiveAssessment : undefined}
        />
      )}

      {result && (
        <div className="form-stack" role="status" aria-live="polite">
          {result.is_dev_mock && (
            <InlineNotice tone="warning" title="Development mock preview (synthetic data)">
              <span className="text-sm">
                This preview displays synthetic #78 fixture data for local UI testing only. It is
                not computed from your account or CV.
              </span>
            </InlineNotice>
          )}

          <div className="meta-row">
            <StatusBadge tone={MATCH_LEVEL_META[result.match_level].tone}>
              {MATCH_LEVEL_META[result.match_level].label}
            </StatusBadge>
            <StatusBadge>
              {result.source === "ai" ? "AI comparison" : "Rule-based baseline"}
            </StatusBadge>
          </div>

          <p style={{ margin: 0 }} className="text-sm">
            {result.explanation}
          </p>

          <div>
            <h3 className="text-sm" style={{ margin: "0 0 8px", fontWeight: 600 }}>
              Matched skills ({result.matched_skills.length})
            </h3>
            {result.matched_skills.length > 0 ? (
              <ul className="skill-tags" role="list">
                {result.matched_skills.map((skill) => (
                  <li key={skill}>
                    <StatusBadge tone="success">✓ {skill}</StatusBadge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm muted" style={{ margin: 0 }}>
                No matched skills found from your current profile skills.
              </p>
            )}
          </div>

          <div>
            <h3 className="text-sm" style={{ margin: "0 0 8px", fontWeight: 600 }}>
              Gaps / unverified skills ({result.skill_gaps.length})
            </h3>
            {result.skill_gaps.length > 0 ? (
              <ul className="skill-tags" role="list">
                {result.skill_gaps.map((skill) => (
                  <li key={skill}>
                    <StatusBadge tone="warning">? {skill}</StatusBadge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm muted" style={{ margin: 0 }}>
                No listed skill gaps detected.
              </p>
            )}
          </div>

          {/* Additive #78 evidence-backed breakdown when returned by API or dev mock */}
          {result.evidence_items && result.evidence_items.length > 0 && (
            <div>
              <h3 className="text-sm" style={{ margin: "0 0 8px", fontWeight: 600 }}>
                Requirement evidence
              </h3>
              <ul className="evidence-list" role="list">
                {result.evidence_items.map((item) => (
                  <li key={item.requirement} className="evidence-item text-sm">
                    <div className="meta-row">
                      <strong>{item.requirement}</strong>
                      <StatusBadge
                        tone={
                          item.status === "matched"
                            ? "success"
                            : item.status === "gap"
                              ? "warning"
                              : "neutral"
                        }
                      >
                        {item.status}
                      </StatusBadge>
                      <StatusBadge>Priority: {item.priority}</StatusBadge>
                    </div>
                    {item.cv_evidence && (
                      <span className="muted">CV evidence: {item.cv_evidence}</span>
                    )}
                    {item.vacancy_evidence && (
                      <span className="muted">Vacancy: {item.vacancy_evidence}</span>
                    )}
                    {item.note && <span className="muted">{item.note}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {result.uncertainty_notes && result.uncertainty_notes.length > 0 && (
            <InlineNotice tone="warning" title="Uncertainty & limits">
              <ul style={{ margin: 0, paddingInlineStart: "1.25rem" }} className="text-sm">
                {result.uncertainty_notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </InlineNotice>
          )}

          <p className="text-sm muted" style={{ margin: 0 }}>
            {result.notice}
          </p>
        </div>
      )}
    </aside>
  );
}
