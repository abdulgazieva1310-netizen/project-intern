import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext.tsx";
import {
  formatFileSize,
  loadCandidateDocuments,
  type CandidateDocument,
} from "../services/candidateService.ts";
import type {
  EvidenceItemStatus,
  FitAssessmentResult,
  MatchLevel,
  PublicVacancyDetail,
  RequirementPriority,
  SessionState,
} from "../services/apiTypes.ts";
import { ApiError, formatApiError } from "../services/httpClient.ts";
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
import { Button, ErrorBanner, FormField, InlineNotice, StatusBadge } from "./ui.tsx";

const PDF_MIME = "application/pdf";
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const MATCH_LEVEL_META: Record<
  MatchLevel,
  { label: string; tone: "success" | "accent" | "warning" | "neutral" }
> = {
  strong: { label: "Strong skill overlap", tone: "success" },
  moderate: { label: "Moderate skill overlap", tone: "accent" },
  developing: { label: "Developing skill overlap", tone: "warning" },
  insufficient_data: { label: "Insufficient data", tone: "neutral" },
};

const EVIDENCE_STATUS_META: Record<
  EvidenceItemStatus,
  { label: string; tone: "success" | "warning" | "neutral" }
> = {
  matched: { label: "Matched", tone: "success" },
  gap: { label: "Gap", tone: "warning" },
  uncertain: { label: "Uncertain", tone: "neutral" },
};

const PRIORITY_LABELS: Record<RequirementPriority, string> = {
  mandatory: "Mandatory",
  preferred: "Preferred",
  unknown: "Unknown",
};

type FailedAssessmentAttempt =
  | { readonly mode: "profile_skills" }
  | { readonly mode: "cv_evidence"; readonly cvDocumentId: number };

export interface FitSummaryMetrics {
  readonly isCvEvidence: boolean;
  readonly isInsufficientEvidence: boolean;
  readonly matchedCount: number;
  readonly gapCount: number;
  readonly uncertainCount: number;
  readonly totalCount: number;
  readonly percent: number | null;
  readonly uncertainRequirements: readonly string[];
}

export function computeFitSummary(result: FitAssessmentResult): FitSummaryMetrics {
  const evidenceItems = result.evidence_items ?? [];
  const isCvEvidence = result.assessment_mode === "cv_evidence" || evidenceItems.length > 0;
  const isInsufficientEvidence =
    result.assessment_status === "insufficient_evidence" ||
    (isCvEvidence && result.match_level === "insufficient_data" && evidenceItems.length === 0);

  if (isInsufficientEvidence) {
    const uncertainItems = evidenceItems.filter((item) => item.status === "uncertain");
    return {
      isCvEvidence,
      isInsufficientEvidence: true,
      matchedCount: 0,
      gapCount: 0,
      uncertainCount: uncertainItems.length,
      totalCount: 0,
      percent: null,
      uncertainRequirements: uncertainItems.map((item) => item.requirement),
    };
  }

  if (isCvEvidence && evidenceItems.length > 0) {
    let matchedCount = 0;
    let gapCount = 0;
    const uncertainRequirements: string[] = [];
    for (const item of evidenceItems) {
      if (item.status === "matched") {
        matchedCount += 1;
      } else if (item.status === "gap") {
        gapCount += 1;
      } else {
        uncertainRequirements.push(item.requirement);
      }
    }
    const totalCount = evidenceItems.length;
    return {
      isCvEvidence: true,
      isInsufficientEvidence: false,
      matchedCount,
      gapCount,
      uncertainCount: uncertainRequirements.length,
      totalCount,
      percent: totalCount > 0 ? Math.round((matchedCount / totalCount) * 100) : null,
      uncertainRequirements,
    };
  }

  const matchedCount = result.matched_skills.length;
  const gapCount = result.skill_gaps.length;
  const totalCount = matchedCount + gapCount;
  return {
    isCvEvidence,
    isInsufficientEvidence: false,
    matchedCount,
    gapCount,
    uncertainCount: 0,
    totalCount,
    percent: totalCount > 0 ? Math.round((matchedCount / totalCount) * 100) : null,
    uncertainRequirements: [],
  };
}

function formatDocumentOptionLabel(document: CandidateDocument): string {
  const format = document.content_type === PDF_MIME ? "PDF" : "DOCX";
  const size = formatFileSize(document.size);
  return size ? `${document.filename} (${format}, ${size})` : `${document.filename} (${format})`;
}

function isAbortError(reason: unknown): boolean {
  return reason instanceof DOMException && reason.name === "AbortError";
}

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
  const candidateId =
    session.authenticated && session.user?.role === "candidate" ? session.user.id : null;

  // Discard private state during the render that changes the account or vacancy.
  return (
    <ScopedFitAssessmentPanel
      key={`${vacancy.id}:${candidateId}`}
      vacancy={vacancy}
      session={session}
      candidateId={candidateId}
    />
  );
}

function ScopedFitAssessmentPanel({
  vacancy,
  session,
  candidateId,
}: {
  vacancy: PublicVacancyDetail;
  session: SessionState;
  candidateId: number | null;
}) {
  const idPrefix = useId();
  const cvSelectId = `${idPrefix}-fit-cv-select`;
  const cvConsentId = `${idPrefix}-fit-cv-consent`;
  const cvConsentLabelId = `${idPrefix}-fit-cv-consent-label`;
  const cvConsentDescId = `${idPrefix}-fit-cv-consent-desc`;
  const cvValidationId = `${idPrefix}-fit-cv-validation`;

  const [result, setResult] = useState<FitAssessmentResult | null>(null);
  const [assessedDocument, setAssessedDocument] = useState<CandidateDocument | null>(null);
  const [loading, setLoading] = useState(false);
  const [pendingMode, setPendingMode] = useState<"profile_skills" | "cv_evidence" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failedAttempt, setFailedAttempt] = useState<FailedAssessmentAttempt | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [documents, setDocuments] = useState<readonly CandidateDocument[]>([]);
  const [documentsLoading, setDocumentsLoading] = useState(candidateId !== null);
  const [documentsError, setDocumentsError] = useState<string | null>(null);
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const [cvConsent, setCvConsent] = useState(false);
  const [statusAnnouncement, setStatusAnnouncement] = useState("");

  const isCandidate = candidateId !== null;
  const showDevMockButton = isDevMockEvidenceEnabled();

  const matchAbortRef = useRef<AbortController | null>(null);
  const documentsAbortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const selectedDocumentIdRef = useRef("");

  const updateSelectedDocumentId = useCallback((nextId: string) => {
    selectedDocumentIdRef.current = nextId;
    setSelectedDocumentId(nextId);
  }, []);

  const fetchDocuments = useCallback(
    async () => {
      documentsAbortRef.current?.abort();
      const controller = new AbortController();
      documentsAbortRef.current = controller;

      setDocumentsLoading(true);
      setDocumentsError(null);
      try {
        const items = await loadCandidateDocuments(controller.signal);
        if (controller.signal.aborted) return;
        const supported = items.filter(
          (item) => item.content_type === PDF_MIME || item.content_type === DOCX_MIME,
        );
        setDocuments(supported);
        const currentId = selectedDocumentIdRef.current;
        const stillAvailable =
          Boolean(currentId) && supported.some((item) => String(item.id) === currentId);
        if (!stillAvailable) {
          updateSelectedDocumentId(supported.length === 1 ? String(supported[0].id) : "");
          setCvConsent(false);
        }
      } catch (reason: unknown) {
        if (controller.signal.aborted || isAbortError(reason)) return;
        setDocumentsError(formatApiError(reason, "Your CV list could not be loaded."));
      } finally {
        if (!controller.signal.aborted) setDocumentsLoading(false);
      }
    },
    [updateSelectedDocumentId],
  );

  useEffect(() => {
    if (!isCandidate) return;
    void fetchDocuments();

    return () => {
      matchAbortRef.current?.abort();
      documentsAbortRef.current?.abort();
    };
  }, [isCandidate, fetchDocuments]);

  const runLiveAssessment = async (
    mode: "profile_skills" | "cv_evidence",
    explicitCvId?: number,
  ) => {
    if (!isCandidate || inFlightRef.current) return;

    let cvDocumentId: number | null = null;
    let selectedDocument: CandidateDocument | null = null;

    if (mode === "cv_evidence") {
      const parsedId = explicitCvId ?? Number(selectedDocumentId);
      selectedDocument = documents.find((doc) => doc.id === parsedId) ?? null;
      if (!selectedDocument || !Number.isInteger(parsedId) || parsedId < 1 || !cvConsent) {
        setValidationError("Select a CV and confirm per-request consent before continuing.");
        return;
      }
      cvDocumentId = parsedId;
    }

    const controller = new AbortController();
    matchAbortRef.current = controller;

    inFlightRef.current = true;
    if (mode === "cv_evidence") setCvConsent(false);
    setLoading(true);
    setPendingMode(mode);
    setError(null);
    setFailedAttempt(null);
    setValidationError(null);
    setStatusAnnouncement("");

    try {
      const response = await evaluateVacancyMatch(
        vacancy.id,
        mode === "cv_evidence" && cvDocumentId !== null
          ? { cvDocumentId, consent: true }
          : undefined,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setResult(response);
      setAssessedDocument(selectedDocument);
      const nextSummary = computeFitSummary(response);
      if (nextSummary.isInsufficientEvidence) {
        setStatusAnnouncement("CV assessment complete: no qualification conclusions were made.");
      } else if (nextSummary.isCvEvidence) {
        setStatusAnnouncement(
          nextSummary.totalCount > 0
            ? `CV assessment ready: ${nextSummary.matchedCount} of ${nextSummary.totalCount} requirements supported${nextSummary.uncertainCount > 0 ? `, ${nextSummary.uncertainCount} uncertain` : ""}.`
            : "CV assessment ready.",
        );
      } else {
        setStatusAnnouncement(
          nextSummary.totalCount > 0
            ? `Fit comparison ready: ${nextSummary.matchedCount} of ${nextSummary.totalCount} skills matched.`
            : "Fit comparison ready.",
        );
      }
    } catch (reason: unknown) {
      if (controller.signal.aborted || isAbortError(reason)) return;
      if (mode === "cv_evidence" && reason instanceof ApiError && reason.isNotFound) {
        if (assessedDocument?.id === cvDocumentId) {
          setResult(null);
          setAssessedDocument(null);
        }
        updateSelectedDocumentId("");
        setError(
          "The selected CV is unavailable for this vacancy. Choose an available CV and confirm consent again.",
        );
        void fetchDocuments();
        return;
      }
      setFailedAttempt(
        mode === "cv_evidence" && cvDocumentId !== null
          ? { mode: "cv_evidence", cvDocumentId }
          : { mode: "profile_skills" },
      );
      setError(
        formatApiError(
          reason,
          "Fit assessment could not be completed right now. Vacancy details and applying remain available.",
        ),
      );
    } finally {
      if (!controller.signal.aborted) {
        matchAbortRef.current = null;
        inFlightRef.current = false;
        setLoading(false);
        setPendingMode(null);
      }
    }
  };

  const runDevMockPreview = () => {
    setError(null);
    setFailedAttempt(null);
    setValidationError(null);
    setAssessedDocument(null);
    setResult(createDevMockEvidenceAssessment(vacancy));
    setStatusAnnouncement("Development mock evidence preview loaded.");
  };

  const visibleResult = result && (result.is_dev_mock || isCandidate) ? result : null;
  const summary = visibleResult ? computeFitSummary(visibleResult) : null;
  const previewSkills = vacancy.required_skills.slice(0, 6);

  const canRetryFailedAttempt =
    isCandidate &&
    !loading &&
    failedAttempt !== null &&
    (failedAttempt.mode === "profile_skills" ||
      (cvConsent && Number(selectedDocumentId) === failedAttempt.cvDocumentId));

  const handleRetryFailedAttempt = () => {
    if (!failedAttempt) return;
    if (failedAttempt.mode === "profile_skills") {
      void runLiveAssessment("profile_skills");
    } else {
      void runLiveAssessment("cv_evidence", failedAttempt.cvDocumentId);
    }
  };

  const cvSelectHint =
    documents.length > 1
      ? `Choose one of your ${documents.length} uploaded PDF or DOCX CVs.`
      : "Choose a PDF or DOCX CV from your private vault.";

  const candidateComparisonControls = isCandidate ? (
    <div className="fit-controls-section form-stack" style={{ gap: "var(--space-3)" }}>
      {visibleResult && (
        <h3 className="fit-section-label">Compare again or switch source</h3>
      )}

      <fieldset className="fit-cv-fieldset" disabled={loading}>
        <legend className="visually-hidden">CV evidence comparison options</legend>

        <FormField
          id={cvSelectId}
          label="CV for this assessment"
          hint={documents.length > 0 ? cvSelectHint : undefined}
          error={validationError && !selectedDocumentId ? validationError : undefined}
        >
          <select
            id={cvSelectId}
            className="select"
            value={selectedDocumentId}
            aria-busy={documentsLoading || undefined}
            onChange={(event) => {
              updateSelectedDocumentId(event.target.value);
              setCvConsent(false);
              setValidationError(null);
              if (failedAttempt?.mode === "cv_evidence") {
                setError(null);
                setFailedAttempt(null);
              }
            }}
            disabled={loading || documentsLoading || documents.length === 0}
          >
            <option value="">
              {documentsLoading
                ? "Loading your CVs…"
                : documents.length > 1
                  ? `Select one of your ${documents.length} CVs`
                  : "Select a PDF or DOCX CV"}
            </option>
            {documents.map((document) => (
              <option key={document.id} value={document.id}>
                {formatDocumentOptionLabel(document)}
              </option>
            ))}
          </select>
        </FormField>

        {documentsError && (
          <ErrorBanner
            title="Could not load your CVs"
            message={`${documentsError} Profile-only comparison remains available.`}
            onRetry={
              candidateId !== null && !documentsLoading
                ? () => void fetchDocuments()
                : undefined
            }
            retryLabel="Retry loading CVs"
          />
        )}

        {!documentsLoading && documents.length === 0 && !documentsError && (
          <p className="text-sm muted" style={{ margin: 0 }}>
            Upload a PDF or DOCX CV in your{" "}
            <Link to="/candidate/profile">candidate profile</Link> to use evidence assessment.
            Profile-only comparison remains available.
          </p>
        )}

        <label
          className={`checkbox-card fit-consent-card${!selectedDocumentId || loading ? " is-disabled" : ""}`}
          htmlFor={cvConsentId}
        >
          <input
            id={cvConsentId}
            type="checkbox"
            checked={cvConsent}
            disabled={!selectedDocumentId || loading}
            aria-labelledby={cvConsentLabelId}
            aria-describedby={
              validationError && selectedDocumentId && !cvConsent
                ? `${cvConsentDescId} ${cvValidationId}`
                : cvConsentDescId
            }
            aria-invalid={validationError && selectedDocumentId && !cvConsent ? true : undefined}
            onChange={(event) => {
              setCvConsent(event.target.checked);
              setValidationError(null);
            }}
          />
          <span className="fit-consent-copy">
            <span id={cvConsentLabelId} className="fit-consent-label">
              I consent to analyze the selected CV for this request
            </span>
            <span id={cvConsentDescId} className="form-hint">
              Select a CV and confirm consent for each assessment. The server extracts text
              locally and removes obvious contact details. When OpenAI is available, it receives
              the redacted text and public vacancy details. InternRadar does not retain the
              extracted text or result. Provider retention follows its applicable policy.
            </span>
            {validationError && selectedDocumentId && !cvConsent && (
              <span id={cvValidationId} className="form-error-text" role="alert">
                {validationError}
              </span>
            )}
          </span>
        </label>
      </fieldset>

      <div className="notice-actions">
        <Button
          variant="primary"
          loading={loading && pendingMode === "cv_evidence"}
          disabled={loading || !selectedDocumentId || !cvConsent}
          aria-describedby={cvConsentDescId}
          onClick={() => void runLiveAssessment("cv_evidence")}
        >
          <RadarTargetIcon size={16} />
          <span>Assess selected CV</span>
        </Button>
        <Button
          variant="secondary"
          loading={loading && pendingMode === "profile_skills"}
          disabled={loading}
          onClick={() => void runLiveAssessment("profile_skills")}
        >
          <RadarTargetIcon size={16} />
          <span>Check my fit</span>
        </Button>
        {showDevMockButton && (
          <Button variant="secondary" size="sm" disabled={loading} onClick={runDevMockPreview}>
            Preview #78 evidence (Dev mock)
          </Button>
        )}
      </div>
    </div>
  ) : null;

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
            Compare profile skills or CV evidence with this vacancy.
          </p>
        </div>
        {/* Profile-skills Re-run only; CV evidence always requires fresh per-request consent */}
        {visibleResult &&
          summary &&
          isCandidate &&
          !visibleResult.is_dev_mock &&
          !summary.isCvEvidence && (
            <Button
              variant="ghost"
              size="sm"
              loading={loading && pendingMode === "profile_skills"}
              disabled={loading}
              onClick={() => void runLiveAssessment("profile_skills")}
              style={{ alignSelf: "flex-start" }}
            >
              Re-run
            </Button>
          )}
      </div>

      {/* Dedicated concise live announcer (avoids dumping the entire result tree as live spam) */}
      <div className="visually-hidden" role="status" aria-live="polite">
        {statusAnnouncement}
      </div>

      {/* Primary evaluated result takes top visual priority */}
      {visibleResult && summary && (
        <div className="form-stack">
          {visibleResult.is_dev_mock && (
            <InlineNotice tone="warning" title="Development mock preview (synthetic data)">
              <span className="text-sm">
                This preview displays synthetic #78 fixture data for local UI testing only. It is
                not computed from your account or CV.
              </span>
            </InlineNotice>
          )}
          {visibleResult.assessment_status === "provider_fallback" && (
            <InlineNotice tone="warning" title="AI evidence review unavailable">
              <span className="text-sm">
                This result uses exact text checks for structured skills only. Other vacancy
                requirements were not assessed by AI.
              </span>
            </InlineNotice>
          )}
          {visibleResult.assessment_status === "insufficient_evidence" && (
            <InlineNotice tone="warning" title="Insufficient evidence">
              <span className="text-sm">
                The selected CV or vacancy did not contain enough readable evidence. No conclusion
                was made; you can still review the vacancy and apply.
              </span>
            </InlineNotice>
          )}

          <div className="fit-score-card">
            <div className="fit-score-top">
              <RadarCoverageGauge
                matched={summary.matchedCount}
                total={summary.totalCount}
              />
              <div className="fit-score-meta">
                <div className="meta-row">
                  <StatusBadge tone={MATCH_LEVEL_META[visibleResult.match_level].tone}>
                    {MATCH_LEVEL_META[visibleResult.match_level].label}
                  </StatusBadge>
                </div>
                <span className="text-sm muted tabular-nums">
                  {summary.isCvEvidence
                    ? visibleResult.source === "ai"
                      ? "AI CV evidence"
                      : "Rule-based CV check"
                    : visibleResult.source === "ai"
                      ? "AI profile-skills comparison"
                      : "Rule-based profile-skills comparison"}
                  {summary.percent !== null
                    ? summary.isCvEvidence
                      ? ` · ${summary.percent}% supported`
                      : ` · ${summary.percent}% overlap`
                    : ""}
                </span>
                {summary.isCvEvidence && (
                  <span className="text-sm muted tabular-nums fit-score-breakdown">
                    {summary.isInsufficientEvidence
                      ? summary.uncertainCount > 0
                        ? `${summary.uncertainCount} ${summary.uncertainCount === 1 ? "requirement" : "requirements"} unverified`
                        : "No verifiable CV evidence"
                      : `${summary.matchedCount} matched · ${summary.gapCount} ${summary.gapCount === 1 ? "gap" : "gaps"}${summary.uncertainCount > 0 ? ` · ${summary.uncertainCount} uncertain` : ""}`}
                  </span>
                )}
                {assessedDocument && summary.isCvEvidence && (
                  <span className="text-sm muted fit-assessed-doc">
                    CV: {assessedDocument.filename}
                  </span>
                )}
              </div>
            </div>
            {summary.percent !== null && (
              <div className="fit-progress-bar" aria-hidden="true">
                <span className="fit-progress-fill" style={{ width: `${summary.percent}%` }} />
              </div>
            )}
          </div>

          <p className="fit-explanation">{visibleResult.explanation}</p>

          <div className="fit-skill-section">
            <h3 className="fit-section-label">
              Matched skills{" "}
              <span className="tabular-nums">({visibleResult.matched_skills.length})</span>
            </h3>
            {visibleResult.matched_skills.length > 0 ? (
              <ul className="skill-tags" role="list" aria-label="Matched skills">
                {visibleResult.matched_skills.map((skill) => (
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
                {summary.isInsufficientEvidence
                  ? "There was insufficient evidence to mark any skills as matched."
                  : summary.isCvEvidence
                    ? "No structured vacancy skills had verified support in the selected CV."
                    : "No matched skills found from your current profile skills."}
              </p>
            )}
          </div>

          <div className="fit-skill-section">
            <h3 className="fit-section-label">
              Gaps to review{" "}
              <span className="tabular-nums">({visibleResult.skill_gaps.length})</span>
            </h3>
            {visibleResult.skill_gaps.length > 0 ? (
              <ul className="skill-tags" role="list" aria-label="Gaps to review">
                {visibleResult.skill_gaps.map((skill) => (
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
                {summary.uncertainCount > 0
                  ? "No confirmed skill gaps—review uncertain requirements below manually."
                  : summary.isInsufficientEvidence
                    ? "There was insufficient evidence to identify skill gaps."
                    : "No listed skill gaps detected."}
              </p>
            )}
          </div>

          {summary.uncertainRequirements.length > 0 && (
            <div className="fit-skill-section">
              <h3 className="fit-section-label">
                Uncertain — review manually{" "}
                <span className="tabular-nums">({summary.uncertainRequirements.length})</span>
              </h3>
              <ul className="skill-tags" role="list" aria-label="Uncertain requirements">
                {summary.uncertainRequirements.map((requirement, index) => (
                  <li key={`${requirement}-${index}`}>
                    <span className="skill-pill skill-pill-uncertain">{requirement}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Evidence-backed breakdown (#78) */}
          {visibleResult.evidence_items && visibleResult.evidence_items.length > 0 && (
            <div className="fit-skill-section">
              <h3 className="fit-section-label">Requirement evidence</h3>
              <ul className="evidence-list" role="list" aria-label="Requirement evidence">
                {visibleResult.evidence_items.map((item, index) => {
                  const statusMeta = EVIDENCE_STATUS_META[item.status];
                  return (
                    <li key={`${item.requirement}-${index}`} className="evidence-item text-sm">
                      <div className="meta-row">
                        <strong>{item.requirement}</strong>
                        <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
                        <StatusBadge>Priority: {PRIORITY_LABELS[item.priority]}</StatusBadge>
                      </div>
                      {(item.cv_evidence || item.vacancy_evidence) && (
                        <dl className="evidence-details">
                          {item.cv_evidence && (
                            <div className="evidence-detail-row">
                              <dt>CV excerpt</dt>
                              <dd>{item.cv_evidence}</dd>
                            </div>
                          )}
                          {item.vacancy_evidence && (
                            <div className="evidence-detail-row">
                              <dt>Vacancy excerpt</dt>
                              <dd>{item.vacancy_evidence}</dd>
                            </div>
                          )}
                        </dl>
                      )}
                      {item.note && <p className="evidence-note muted">{item.note}</p>}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {visibleResult.uncertainty_notes && visibleResult.uncertainty_notes.length > 0 && (
            <InlineNotice tone="warning" title="Uncertainty & limits">
              <ul style={{ margin: 0, paddingInlineStart: "1.25rem" }} className="text-sm">
                {visibleResult.uncertainty_notes.map((note, index) => (
                  <li key={`${index}-${note}`}>{note}</li>
                ))}
              </ul>
            </InlineNotice>
          )}

          <p className="text-sm muted" style={{ margin: 0 }}>
            {visibleResult.notice}
          </p>
        </div>
      )}

      {/* Pre-request view when no live result yet */}
      {!visibleResult && (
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
                      Compare your listed skills or review evidence from a selected CV.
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
                <span>Sign in to assess your fit</span>
                <ArrowRightIcon size={14} className="view-role-chevron" />
              </Link>
            </div>
          ) : !isCandidate ? (
            <p className="text-sm muted" style={{ margin: 0 }}>
              Fit assessment is available to candidate accounts. Signed in as{" "}
              <strong>{session.user?.role}</strong>.
            </p>
          ) : (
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
                    Check your listed skills or a selected CV against this vacancy&apos;s{" "}
                    {vacancy.required_skills.length > 0
                      ? `${vacancy.required_skills.length} stated requirements.`
                      : "stated requirements."}
                  </span>
                </div>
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

      {isCandidate && (
        <>
          {visibleResult && <hr className="divider" />}
          {candidateComparisonControls}
        </>
      )}

      {loading && (
        <div className="loading-row text-sm" role="progressbar" aria-label="Analyzing fit">
          <span className="spinner" aria-hidden="true" />
          <span>
            {pendingMode === "cv_evidence"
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
          onRetry={canRetryFailedAttempt ? handleRetryFailedAttempt : undefined}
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
            CV analysis is separate and requires selection and per-request consent. The server
            extracts text locally and redacts obvious contact details. When OpenAI is available,
            it receives redacted text and public vacancy details. File bytes stay in InternRadar.
            InternRadar does not retain extracted text or results. Provider retention follows its
            applicable policy.
          </span>
        </div>
      </div>
    </aside>
  );
}
