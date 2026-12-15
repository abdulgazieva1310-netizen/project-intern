import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext.tsx";
import { loadCandidateDocuments, type CandidateDocument } from "../services/candidateService.ts";
import type { FitAssessmentResult, MatchLevel, PublicVacancyDetail } from "../services/apiTypes.ts";
import { formatApiError } from "../services/httpClient.ts";
import {
  createDevMockEvidenceAssessment,
  evaluateVacancyMatch,
  isDevMockEvidenceEnabled,
} from "../services/matchingService.ts";
import {
  AlertCircleIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  RadarTargetIcon,
  ShieldCheckIcon,
} from "./Icons.tsx";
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

function RadarCoverageGauge({
  matched,
  total,
  illustrative = false,
}: {
  matched: number;
  total: number;
  illustrative?: boolean;
}) {
  const radius = 29;
  const circumference = 2 * Math.PI * radius;
  const ratio = illustrative
    ? 0.65
    : total > 0
      ? Math.min(1, Math.max(0, matched / total))
      : 0;
  const offset = circumference * (1 - ratio);

  return (
    <div className={`fit-gauge${illustrative ? " fit-gauge-illustrative" : ""}`} aria-hidden="true">
      <svg viewBox="0 0 72 72" width="72" height="72">
        <circle
          cx="36"
          cy="36"
          r={radius}
          fill="none"
          stroke="var(--border-subtle)"
          strokeWidth="5"
        />
        <circle
          cx="36"
          cy="36"
          r="21"
          fill="none"
          stroke="var(--radar-line)"
          strokeWidth="1"
          strokeDasharray="2 3"
        />
        <circle
          cx="36"
          cy="36"
          r={radius}
          fill="none"
          stroke={illustrative ? "var(--border-strong)" : "var(--accent)"}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={illustrative ? "6 6" : circumference}
          strokeDashoffset={illustrative ? 0 : offset}
          transform="rotate(-90 36 36)"
          className="fit-gauge-arc"
        />
      </svg>
      <span className="fit-gauge-label tabular-nums">
        {illustrative ? (total > 0 ? `?/${total}` : "—") : total > 0 ? `${matched}/${total}` : "—"}
      </span>
    </div>
  );
}

export function FitAssessmentPanel({ vacancy }: { vacancy: PublicVacancyDetail }) {
  const { session } = useAuth();
  const [result, setResult] = useState<FitAssessmentResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [documents, setDocuments] = useState<readonly CandidateDocument[]>([]);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [documentsError, setDocumentsError] = useState<string | null>(null);
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const [cvConsent, setCvConsent] = useState(false);
  const [lastUsedCv, setLastUsedCv] = useState(false);

  const isCandidate = session.authenticated && session.user?.role === "candidate";
  const candidateId = isCandidate ? session.user?.id ?? null : null;
  const showDevMockButton = isDevMockEvidenceEnabled();

  useEffect(() => {
    if (candidateId === null) {
      setDocuments([]);
      setDocumentsError(null);
      setSelectedDocumentId("");
      setCvConsent(false);
      return;
    }
    const controller = new AbortController();
    setCvConsent(false);
    setDocumentsLoading(true);
    setDocumentsError(null);
    loadCandidateDocuments(controller.signal)
      .then((items) => {
        if (controller.signal.aborted) return;
        const supported = items.filter(
          (item) =>
            item.content_type === "application/pdf" ||
            item.content_type ===
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        );
        setDocuments(supported);
        setSelectedDocumentId((current) =>
          supported.some((item) => String(item.id) === current)
            ? current
            : String(supported[0]?.id ?? ""),
        );
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setDocumentsError(formatApiError(reason, "Your CV list could not be loaded."));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setDocumentsLoading(false);
      });
    return () => controller.abort();
  }, [candidateId]);

  const runLiveAssessment = async (useCv = false) => {
    if (loading) return;
    if (useCv && (!selectedDocumentId || !cvConsent)) {
      setError("Select a CV and agree to the one-time analysis before continuing.");
      return;
    }
    setLoading(true);
    setLastUsedCv(useCv);
    setError(null);
    try {
      const response = await evaluateVacancyMatch(
        vacancy.id,
        useCv
          ? { cvDocumentId: Number(selectedDocumentId), consent: true }
          : undefined,
      );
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

  const totalSkills = result ? result.matched_skills.length + result.skill_gaps.length : 0;
  const matchPercent =
    result && totalSkills > 0 ? Math.round((result.matched_skills.length / totalSkills) * 100) : 0;
  const previewSkills = vacancy.required_skills.slice(0, 6);

  return (
    <aside className="fit-panel" aria-labelledby="fit-assessment-heading">
      <div className="fit-panel-header">
        <span className="fit-panel-icon" aria-hidden="true">
          <RadarTargetIcon size={19} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 id="fit-assessment-heading" className="card-title">
            Fit assessment
          </h2>
          <p className="muted text-sm" style={{ margin: "2px 0 0" }}>
            Skill coverage against stated requirements.
          </p>
        </div>
        {result && isCandidate && !result.is_dev_mock && (
          <Button
            variant="ghost"
            size="sm"
            loading={loading}
            onClick={() => runLiveAssessment(lastUsedCv)}
            style={{ alignSelf: "flex-start" }}
          >
            Re-run
          </Button>
        )}
      </div>

      {/* Primary evaluated result takes top visual priority */}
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
          {result.assessment_status === "provider_fallback" && (
            <InlineNotice tone="warning" title="AI evidence review unavailable">
              <span className="text-sm">
                This result uses exact text checks for structured skills only. Other vacancy
                requirements were not assessed by AI.
              </span>
            </InlineNotice>
          )}
          {result.assessment_status === "insufficient_evidence" && (
            <InlineNotice tone="warning" title="Insufficient evidence">
              <span className="text-sm">
                The selected CV or vacancy did not contain enough readable evidence. No conclusion
                was made; you can still review the vacancy and apply.
              </span>
            </InlineNotice>
          )}

          <div className="fit-score-card">
            <div className="fit-score-top">
              <RadarCoverageGauge matched={result.matched_skills.length} total={totalSkills} />
              <div className="fit-score-meta">
                <div className="meta-row">
                  <StatusBadge tone={MATCH_LEVEL_META[result.match_level].tone}>
                    {MATCH_LEVEL_META[result.match_level].label}
                  </StatusBadge>
                </div>
                <span className="text-sm muted tabular-nums">
                  {result.source === "ai" ? "AI match" : "Rule-based"}
                  {totalSkills > 0 ? ` · ${matchPercent}% overlap` : ""}
                </span>
              </div>
            </div>
            {totalSkills > 0 && (
              <div className="fit-progress-bar" aria-hidden="true">
                <span className="fit-progress-fill" style={{ width: `${matchPercent}%` }} />
              </div>
            )}
          </div>

          <p className="fit-explanation">{result.explanation}</p>

          <div className="fit-skill-section">
            <h3 className="fit-section-label">
              Matched skills <span className="tabular-nums">({result.matched_skills.length})</span>
            </h3>
            {result.matched_skills.length > 0 ? (
              <ul className="skill-tags" role="list" aria-label="Matched skills">
                {result.matched_skills.map((skill) => (
                  <li key={skill}>
                    <span className="skill-pill skill-pill-matched">
                      <CheckCircleIcon size={13} />
                      <span>{skill}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm muted" style={{ margin: 0 }}>
                No matched skills found from your current profile skills.
              </p>
            )}
          </div>

          <div className="fit-skill-section">
            <h3 className="fit-section-label">
              Gaps to review <span className="tabular-nums">({result.skill_gaps.length})</span>
            </h3>
            {result.skill_gaps.length > 0 ? (
              <ul className="skill-tags" role="list" aria-label="Gaps to review">
                {result.skill_gaps.map((skill) => (
                  <li key={skill}>
                    <span className="skill-pill skill-pill-gap">
                      <AlertCircleIcon size={13} />
                      <span>{skill}</span>
                    </span>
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
            <div className="fit-skill-section">
              <h3 className="fit-section-label">Requirement evidence</h3>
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

      {/* Pre-request view when no live result yet */}
      {!result && (
        <>
          {!session.authenticated ? (
            /* Clearly labeled illustrative preview for guests — no fabricated personal score, no redundant auth buttons */
            <div className="fit-guest-preview" aria-label="Illustrative fit assessment preview">
              <div className="fit-preview-banner">
                <span className="preview-tag">Illustrative preview</span>
                <span className="text-sm muted">Not your personal score</span>
              </div>

              <div className="fit-score-card fit-score-card-guest">
                <div className="fit-score-top">
                  <RadarCoverageGauge
                    matched={0}
                    total={vacancy.required_skills.length}
                    illustrative
                  />
                  <div className="fit-score-meta">
                    <strong className="fit-preview-heading">
                      {vacancy.required_skills.length > 0
                        ? `${vacancy.required_skills.length} stated ${vacancy.required_skills.length === 1 ? "skill" : "skills"} checked`
                        : "Requirement check ready"}
                    </strong>
                    <span className="text-sm muted">
                      Maps your profile skills into matched strengths and gaps to review.
                    </span>
                  </div>
                </div>
              </div>

              {previewSkills.length > 0 && (
                <div className="fit-skill-section">
                  <h3 className="fit-section-label">Skills evaluated for this role</h3>
                  <ul className="skill-tags" role="list">
                    {previewSkills.map((skill) => (
                      <li key={skill}>
                        <span className="skill-pill skill-pill-pending">{skill}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <Link to="/auth/sign-in" className="fit-guest-link">
                <span>Sign in to compare your skills</span>
                <ArrowRightIcon size={14} className="view-role-chevron" />
              </Link>
            </div>
          ) : !isCandidate ? (
            <p className="text-sm muted" style={{ margin: 0 }}>
              Fit assessment is available to candidate accounts. Signed in as{" "}
              <strong>{session.user?.role}</strong>.
            </p>
          ) : (
            <div className="form-stack" style={{ gap: "var(--space-3)" }}>
              <div className="fit-score-card">
                <div className="fit-score-top">
                  <RadarCoverageGauge
                    matched={0}
                    total={vacancy.required_skills.length}
                    illustrative
                  />
                  <div className="fit-score-meta">
                    <strong className="fit-preview-heading">Choose how to compare</strong>
                    <span className="text-sm muted">
                      Check your listed skills against this vacancy&apos;s{" "}
                      {vacancy.required_skills.length > 0
                        ? `${vacancy.required_skills.length} stated requirements.`
                        : "stated requirements."}
                    </span>
                  </div>
                </div>
              </div>
              <div className="form-stack">
                <label className="text-sm" htmlFor="fit-cv-select">
                  CV for this assessment
                </label>
                <select
                  id="fit-cv-select"
                  value={selectedDocumentId}
                  onChange={(event) => {
                    setSelectedDocumentId(event.target.value);
                    setCvConsent(false);
                  }}
                  disabled={documentsLoading || documents.length === 0}
                >
                  <option value="">
                    {documentsLoading ? "Loading your CVs…" : "Select a PDF or DOCX CV"}
                  </option>
                  {documents.map((document) => (
                    <option key={document.id} value={document.id}>
                      {document.filename}
                    </option>
                  ))}
                </select>
                {documentsError && <p className="text-sm" role="alert">{documentsError}</p>}
                {!documentsLoading && documents.length === 0 && !documentsError && (
                  <p className="text-sm muted">
                    Upload a PDF or DOCX CV in your profile to use evidence assessment. Profile-only
                    comparison remains available.
                  </p>
                )}
                <label className="text-sm" style={{ display: "flex", gap: "var(--space-2)" }}>
                  <input
                    type="checkbox"
                    checked={cvConsent}
                    disabled={!selectedDocumentId}
                    onChange={(event) => setCvConsent(event.target.checked)}
                  />
                  <span>
                    I consent to use this CV for this assessment. The server extracts text locally,
                    removes obvious contact details, and sends the text with this public vacancy to
                    OpenAI for analysis. The file bytes are not sent. The response is not stored by
                    InternRadar; provider retention follows its applicable policy.
                  </span>
                </label>
              </div>
              <div className="notice-actions">
                <Button
                  variant="primary"
                  loading={loading}
                  disabled={!selectedDocumentId || !cvConsent}
                  onClick={() => runLiveAssessment(true)}
                >
                  <RadarTargetIcon size={16} />
                  <span>Assess selected CV</span>
                </Button>
                <Button variant="secondary" loading={loading} onClick={() => runLiveAssessment(false)}>
                  <RadarTargetIcon size={16} />
                  <span>Check my fit</span>
                </Button>
                {showDevMockButton && (
                  <Button variant="secondary" size="sm" onClick={runDevMockPreview}>
                    Preview #78 evidence (Dev mock)
                  </Button>
                )}
              </div>
            </div>
          )}

          {!isCandidate && showDevMockButton && (
            <div className="notice-actions">
              <Button variant="secondary" size="sm" onClick={runDevMockPreview}>
                Preview #78 evidence (Dev mock)
              </Button>
            </div>
          )}
        </>
      )}

      {loading && (
        <div className="loading-row text-sm" role="progressbar" aria-label="Analyzing fit">
          <span className="spinner" aria-hidden="true" />
          <span>
            {lastUsedCv
              ? "Extracting redacted CV text and comparing vacancy evidence..."
              : "Comparing listed profile skills against vacancy requirements..."}
          </span>
        </div>
      )}

      {/* Approved AI-unavailable state: explain clearly while keeping vacancy details & applying usable */}
      {error && (
        <ErrorBanner
          title="Fit assessment unavailable"
          message={`${error} You can still read the full vacancy details and apply normally.`}
          onRetry={isCandidate ? () => runLiveAssessment(lastUsedCv) : undefined}
        />
      )}

      {/* Approved Design Review transparency notice — compact, always visible */}
      <div className="fit-trust-box">
        <ShieldCheckIcon size={15} />
        <div>
          <strong style={{ color: "var(--text-primary)", display: "block", marginBottom: 2 }}>
            What data is used
          </strong>
          <span>
            Profile-only comparison sends your listed skills and this vacancy&apos;s requirements.
            CV analysis is separate and requires selection and consent. The server extracts text
            locally, redacts obvious contact details, and sends only extracted text—not file bytes—
            to OpenAI. InternRadar does not retain extracted text or results; provider retention
            follows its applicable policy.
          </span>
        </div>
      </div>
    </aside>
  );
}
