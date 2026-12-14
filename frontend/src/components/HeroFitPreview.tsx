import { CompanyAvatar } from "./CompanyAvatar.tsx";
import { AlertCircleIcon, CheckCircleIcon, ShieldCheckIcon, SparklesIcon } from "./Icons.tsx";

/**
 * Custom illustrative product preview of InternRadar's AI Fit Assessment for the hero.
 * Clearly marked as an illustrative example so no synthetic data is presented as real.
 */
export function HeroFitPreview() {
  return (
    <div className="hero-preview-stage" aria-label="Example preview of InternRadar fit assessment">
      <div className="hero-preview-backplate" aria-hidden="true" />

      <div className="hero-preview-card">
        <div className="preview-top-bar">
          <span className="preview-kicker">
            <SparklesIcon size={15} />
            <span>Fit assessment preview</span>
          </span>
          <span className="preview-tag">Example view</span>
        </div>

        <div className="preview-role-header">
          <CompanyAvatar name="Alatau Labs" size="md" />
          <div className="preview-role-meta">
            <div className="preview-role-title">Junior Backend Intern</div>
            <div className="preview-role-sub">Alatau Labs — Almaty, Hybrid</div>
          </div>
          <div className="preview-ring" aria-hidden="true">
            <svg viewBox="0 0 52 52" width="52" height="52">
              <circle
                cx="26"
                cy="26"
                r="21"
                fill="none"
                stroke="var(--border)"
                strokeWidth="4.5"
              />
              <circle
                cx="26"
                cy="26"
                r="21"
                fill="none"
                stroke="var(--accent)"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray="131.95"
                strokeDashoffset="33"
                transform="rotate(-90 26 26)"
              />
            </svg>
            <span className="preview-ring-label tabular-nums">3/4</span>
          </div>
        </div>

        <div className="preview-match-summary">
          <span className="badge badge-success">Strong skill overlap</span>
          <span className="text-sm muted">3 of 4 stated skills matched</span>
        </div>

        <div className="preview-skill-groups">
          <div className="preview-skill-group">
            <div className="preview-group-label">Matched from your profile</div>
            <div className="preview-pill-row">
              <span className="skill-pill skill-pill-matched">
                <CheckCircleIcon size={14} />
                <span>Python</span>
              </span>
              <span className="skill-pill skill-pill-matched">
                <CheckCircleIcon size={14} />
                <span>SQL</span>
              </span>
              <span className="skill-pill skill-pill-matched">
                <CheckCircleIcon size={14} />
                <span>Git</span>
              </span>
            </div>
          </div>

          <div className="preview-skill-group">
            <div className="preview-group-label">Gap to review before applying</div>
            <div className="preview-pill-row">
              <span className="skill-pill skill-pill-gap">
                <AlertCircleIcon size={14} />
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
