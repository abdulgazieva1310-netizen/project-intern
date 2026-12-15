import { cloneElement, isValidElement, useEffect, useRef } from "react";
import type { ComponentPropsWithRef, KeyboardEvent, ReactElement, ReactNode } from "react";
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

export function workspaceTabId(idPrefix: string, tabId: string): string {
  return `${idPrefix}-tab-${tabId}`;
}

export interface WorkspaceTabOption<T extends string> {
  readonly id: T;
  readonly label: ReactNode;
}

export function WorkspaceTabList<T extends string>({
  tabs,
  activeTab,
  onSelect,
  ariaLabel,
  idPrefix,
  activationMode = "automatic",
}: {
  tabs: readonly WorkspaceTabOption<T>[];
  activeTab: T;
  onSelect: (tabId: T) => void;
  ariaLabel: string;
  idPrefix: string;
  activationMode?: "automatic" | "manual";
}) {
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const moveFocus = (nextIndex: number) => {
    const nextTab = tabs[nextIndex];
    if (!nextTab) return;
    const button = tabRefs.current[nextTab.id];
    button?.focus();
    button?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    if (activationMode === "automatic") {
      onSelect(nextTab.id);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (tabs.length === 0) return;
    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        moveFocus((currentIndex + 1) % tabs.length);
        break;
      case "ArrowLeft":
        event.preventDefault();
        moveFocus((currentIndex - 1 + tabs.length) % tabs.length);
        break;
      case "Home":
        event.preventDefault();
        moveFocus(0);
        break;
      case "End":
        event.preventDefault();
        moveFocus(tabs.length - 1);
        break;
      default:
        break;
    }
  };

  return (
    <div className="workspace-tabs" role="tablist" aria-label={ariaLabel}>
      {tabs.map((item, index) => {
        const isSelected = item.id === activeTab;
        return (
          <button
            key={item.id}
            ref={(el) => {
              tabRefs.current[item.id] = el;
            }}
            id={workspaceTabId(idPrefix, item.id)}
            type="button"
            role="tab"
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            className={`workspace-tab${isSelected ? " is-active" : ""}`}
            onKeyDown={(event) => handleKeyDown(event, index)}
            onClick={(event) => {
              onSelect(item.id);
              event.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" });
            }}
          >
            {item.label}
          </button>
        );
      })}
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
  const describedByIds = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(
    Boolean,
  );
  let control = children;
  if (
    isValidElement(children) &&
    typeof children.type === "string" &&
    (children.type === "input" || children.type === "select" || children.type === "textarea")
  ) {
    const existingProps = children.props as Record<string, unknown>;
    const existingDescribedBy =
      typeof existingProps["aria-describedby"] === "string"
        ? existingProps["aria-describedby"].split(/\s+/).filter(Boolean)
        : [];
    const mergedDescribedBy = Array.from(new Set([...existingDescribedBy, ...describedByIds]));
    control = cloneElement(children as ReactElement<Record<string, unknown>>, {
      ...(mergedDescribedBy.length > 0 ? { "aria-describedby": mergedDescribedBy.join(" ") } : {}),
      ...(error ? { "aria-invalid": true } : {}),
    });
  }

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
      {control}
      {error && (
        <span id={`${id}-error`} className="form-error-text" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
