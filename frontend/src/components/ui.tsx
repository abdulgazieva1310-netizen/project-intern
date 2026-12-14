import { useEffect } from "react";
import type { ComponentPropsWithRef, ReactNode } from "react";
import { RadarTargetIcon } from "./Icons.tsx";

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} | InternRadar`;
  }, [title]);
}

export interface ButtonProps extends ComponentPropsWithRef<"button"> {
  variant?: "primary" | "secondary" | "ghost";
  size?: "md" | "sm";
  loading?: boolean;
}

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  type = "button",
  className = "",
  children,
  ...rest
}: ButtonProps) {
  const variantClass =
    variant === "primary"
      ? "btn-primary"
      : variant === "secondary"
        ? "btn-secondary"
        : "btn-ghost";
  const sizeClass = size === "sm" ? "btn-sm" : "";

  return (
    <button
      type={type}
      className={`btn ${variantClass} ${sizeClass} ${className}`.trim()}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <span className="spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function StatusBadge({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "accent" | "success" | "warning" | "danger";
  children: ReactNode;
}) {
  const toneClass = tone === "neutral" ? "" : `badge-${tone}`;
  return <span className={`badge ${toneClass}`.trim()}>{children}</span>;
}

export function LoadingState({ label = "Loading..." }: { label?: string }) {
  return (
    <div className="state-box" role="progressbar" aria-label={label} aria-busy="true">
      <div className="loading-row">
        <span className="spinner" aria-hidden="true" />
        <span>{label}</span>
      </div>
    </div>
  );
}

export function VacancySkeletonList({
  count = 3,
  label = "Loading vacancies...",
}: {
  count?: number;
  label?: string;
}) {
  return (
    <div className="vacancy-feed" role="progressbar" aria-label={label} aria-busy="true">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="vacancy-card vacancy-skeleton" aria-hidden="true">
          <div className="vacancy-card-top">
            <div className="vacancy-card-lead">
              <span className="skeleton-block skeleton-avatar" />
              <div className="vacancy-card-titles" style={{ flex: 1 }}>
                <span className="skeleton-block skeleton-title" />
                <span className="skeleton-block skeleton-sub" />
              </div>
            </div>
            <div className="vacancy-card-right">
              <span className="skeleton-block skeleton-salary" />
              <span className="skeleton-block skeleton-date" />
            </div>
          </div>
          <div className="vacancy-card-footer">
            <div className="vacancy-row-tags">
              <span className="skeleton-block skeleton-pill" />
              <span className="skeleton-block skeleton-pill" />
              <span className="skeleton-block skeleton-pill" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="state-box state-box-empty" role="status">
      <span className="state-emblem" aria-hidden="true">
        <RadarTargetIcon size={20} />
      </span>
      <div className="form-stack" style={{ gap: "6px" }}>
        <h2 className="card-title">{title}</h2>
        <p className="muted text-sm" style={{ margin: 0, maxWidth: "48ch" }}>
          {description}
        </p>
      </div>
      {action && <div className="notice-actions">{action}</div>}
    </div>
  );
}

export function ErrorBanner({
  title = "Something went wrong",
  message,
  onRetry,
  retryLabel = "Retry",
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div className="notice notice-danger" role="alert">
      <strong>{title}</strong>
      <span>{message}</span>
      {onRetry && (
        <div className="notice-actions">
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {retryLabel}
          </Button>
        </div>
      )}
    </div>
  );
}

export function InlineNotice({
  tone = "info",
  title,
  children,
  role,
}: {
  tone?: "info" | "success" | "warning" | "danger";
  title?: string;
  children: ReactNode;
  role?: "status" | "alert";
}) {
  return (
    <div className={`notice notice-${tone}`} role={role}>
      {title && <strong>{title}</strong>}
      <div>{children}</div>
    </div>
  );
}

export function FormField({
  id,
  label,
  hint,
  error,
  required,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="form-field">
      <label className="form-label" htmlFor={id}>
        {label}
        {required && (
          <span aria-hidden="true" style={{ color: "var(--danger)", marginInlineStart: 4 }}>
            *
          </span>
        )}
      </label>
      {hint && (
        <span id={`${id}-hint`} className="form-hint">
          {hint}
        </span>
      )}
      {children}
      {error && (
        <span id={`${id}-error`} className="form-error-text" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
