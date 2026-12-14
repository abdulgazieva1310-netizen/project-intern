import { CompanyAvatar } from "./CompanyAvatar.tsx";
import { AlertCircleIcon, CheckCircleIcon, RadarTargetIcon, ShieldCheckIcon } from "./Icons.tsx";

/**
 * Custom illustrative product preview of InternRadar's AI Fit Assessment for the hero.
 * Clearly marked as an illustrative example so no synthetic data is presented as real.
 */
export function HeroFitPreview() {
  return (
    <div className="hero-preview-stage" aria-label="Illustrative example of InternRadar fit assessment">
      <div className="hero-preview-card">
        <div className="preview-top-bar">
          <span className="preview-kicker">
            <RadarTargetIcon size={16} />
            <span>Fit assessment</span>
          </span>
          <span className="preview-tag">Illustrative example</span>
        </div>

        <div className="preview-role-header">
          <CompanyAvatar name="Alatau Labs" size="md" />
          <div className="preview-role-meta">
            <div className="preview-role-title">Junior Backend Intern</div>
            <div className="preview-role-sub">Alatau Labs · Almaty · Hybrid</div>
          </div>
          <div className="preview-ring" aria-hidden="true">
            <svg viewBox="0 0 76 76" width="76" height="76">
              <circle
                cx="38"
                cy="38"
                r="31"
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth="5"
              />
              <circle
                cx="38"
                cy="38"
                r="22.5"
                fill="none"
                stroke="var(--radar-line)"
                strokeWidth="1"
                strokeDasharray="2.5 3.5"
              />
              <circle
                cx="38"
                cy="38"
                r="31"
                fill="none"
                stroke="var(--accent)"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray="194.78"
                strokeDashoffset="48.7"
                transform="rotate(-90 38 38)"
              />
              {/* Precision radar ping on 75% mark */}
              <circle cx="7" cy="38" r="3.25" fill="var(--accent)" />
            </svg>
            <div className="preview-ring-center">
              <span className="preview-ring-label tabular-nums">3/4</span>
              <span className="preview-ring-sub">skills</span>
            </div>
          </div>
        </div>

        <div className="preview-coverage-block">
          <div className="preview-match-summary">
            <span className="badge badge-success">Strong skill overlap</span>
            <span className="text-sm muted tabular-nums">75% · 3 of 4 stated skills</span>
          </div>
          <div className="fit-progress-bar" aria-hidden="true">
            <span className="fit-progress-fill" style={{ width: "75%" }} />
          </div>
        </div>

        <div className="preview-skill-groups">
          <div className="preview-skill-group">
            <div className="preview-group-label">Matched from profile</div>
            <div className="preview-pill-row">
              <span className="skill-pill skill-pill-matched">
                <CheckCircleIcon size={13} />
                <span>Python</span>
              </span>
              <span className="skill-pill skill-pill-matched">
                <CheckCircleIcon size={13} />
                <span>SQL</span>
              </span>
              <span className="skill-pill skill-pill-matched">
                <CheckCircleIcon size={13} />
                <span>Git</span>
              </span>
            </div>
          </div>

          <div className="preview-skill-group">
            <div className="preview-group-label">Gap to review before applying</div>
            <div className="preview-pill-row">
              <span className="skill-pill skill-pill-gap">
                <AlertCircleIcon size={13} />
                <span>Django</span>
              </span>
              <span className="text-sm muted">Not listed on profile yet</span>
            </div>
          </div>
        </div>

        <div className="preview-privacy-strip">
          <ShieldCheckIcon size={15} />
          <span>Advisory skill comparison only. Private profile details stay protected.</span>
        </div>
      </div>
    </div>
  );
}
