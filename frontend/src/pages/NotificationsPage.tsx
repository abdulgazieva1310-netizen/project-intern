import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BellIcon } from "../components/Icons.tsx";
import { LoadMore, usePagedList } from "../components/LoadMore.tsx";
import {
  Button,
  EmptyState,
  ErrorBanner,
  LoadingState,
  StatusBadge,
  useDocumentTitle,
} from "../components/ui.tsx";
import { useAuth } from "../context/AuthContext.tsx";
import { formatDateTimeLocal } from "../services/candidateService.ts";
import { formatApiError } from "../services/httpClient.ts";
import {
  formatNotificationDescription,
  formatNotificationTitle,
  loadNotifications,
  notificationActionTarget,
  setNotificationReadState,
} from "../services/notificationService.ts";
import type {
  NotificationFilter,
  NotificationItem,
} from "../services/notificationService.ts";

function NotificationsContent() {
  const { session } = useAuth();
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [failedToggle, setFailedToggle] = useState<NotificationItem | null>(null);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const activeFetchRef = useRef<AbortController | null>(null);

  const notificationList = usePagedList<NotificationItem>();
  const { results: items, count, next, replace, append, update } = notificationList;

  const fetchNotifications = useCallback(async () => {
    activeFetchRef.current?.abort();
    const controller = new AbortController();
    activeFetchRef.current = controller;
    setLoading(true);
    setLoadError(null);
    setActionError(null);
    setFailedToggle(null);
    try {
      const page = await loadNotifications({ page: 1, filter, signal: controller.signal });
      if (controller.signal.aborted) return;
      replace(page);
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      setLoadError(formatApiError(reason, "Could not load your notifications."));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [filter, replace]);

  useEffect(() => {
    void fetchNotifications();
    return () => {
      activeFetchRef.current?.abort();
    };
  }, [fetchNotifications]);

  const handleToggleRead = async (item: NotificationItem) => {
    if (updatingId !== null) return;
    const nextRead = !item.is_read;
    setUpdatingId(item.id);
    setActionError(null);
    setFailedToggle(null);
    try {
      const updated = await setNotificationReadState(item.id, nextRead);
      if (filter === "all") {
        update(item.id, updated);
      } else if (next != null) {
        await fetchNotifications();
      } else {
        replace({
          count: Math.max(0, count - 1),
          page: 1,
          page_size: 20,
          next: null,
          previous: null,
          results: items.filter((entry) => entry.id !== item.id),
        });
      }
      const title = formatNotificationTitle(item.event_type);
      setAnnouncement(`${title} marked as ${nextRead ? "read" : "unread"}.`);
    } catch (reason) {
      setFailedToggle(item);
      setActionError(formatApiError(reason, "Could not update notification read state."));
    } finally {
      setUpdatingId(null);
    }
  };

  const unreadVisibleCount = items.filter((item) => !item.is_read).length;

  return (
    <div className="form-stack" style={{ gap: "var(--space-6)" }}>
      <header className="workspace-header">
        <div>
          <h1 id="main-content" tabIndex={-1} className="page-title">
            Notifications
          </h1>
          <p className="muted text-sm" style={{ margin: "6px 0 0" }}>
            Recipient-scoped updates for your applications and interview invitations.
          </p>
        </div>
        <div className="notice-actions" style={{ marginTop: 0 }}>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={loading}
            onClick={() => fetchNotifications()}
          >
            Refresh
          </Button>
          {session.user?.role === "candidate" && (
            <Link to="/candidate/applications" className="btn btn-primary btn-sm">
              My applications
            </Link>
          )}
          {session.user?.role === "employer" && (
            <Link to="/employer" className="btn btn-primary btn-sm">
              Employer workspace
            </Link>
          )}
        </div>
      </header>

      <div className="workspace-tabs" role="tablist" aria-label="Notification filters">
        <button
          type="button"
          role="tab"
          aria-selected={filter === "all"}
          className={`workspace-tab${filter === "all" ? " is-active" : ""}`}
          onClick={() => setFilter("all")}
        >
          All{filter === "all" && !loading ? ` (${count})` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === "unread"}
          className={`workspace-tab${filter === "unread" ? " is-active" : ""}`}
          onClick={() => setFilter("unread")}
        >
          Unread
          {filter === "all" && unreadVisibleCount > 0 ? (
            <span className="tab-pill-count tabular-nums">
              {unreadVisibleCount}
              {next ? "+" : ""}
            </span>
          ) : filter === "unread" && !loading ? (
            ` (${count})`
          ) : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === "read"}
          className={`workspace-tab${filter === "read" ? " is-active" : ""}`}
          onClick={() => setFilter("read")}
        >
          Read{filter === "read" && !loading ? ` (${count})` : ""}
        </button>
      </div>

      <div className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </div>

      {actionError && (
        <ErrorBanner
          title="Could not update notification"
          message={actionError}
          onRetry={failedToggle ? () => handleToggleRead(failedToggle) : undefined}
        />
      )}

      {loading ? (
        <LoadingState label="Loading notifications..." />
      ) : loadError ? (
        <ErrorBanner
          title="Could not load notifications"
          message={loadError}
          onRetry={() => fetchNotifications()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title={
            filter === "unread"
              ? "No unread notifications"
              : filter === "read"
                ? "No read notifications yet"
                : "No notifications yet"
          }
          description={
            filter === "unread"
              ? "You have reviewed every notification for this account."
              : filter === "read"
                ? "Notifications you mark as read will appear here."
                : "Updates about your submitted applications, review status changes, and interview invitations will appear here."
          }
          action={
            filter !== "all" ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setFilter("all")}
              >
                View all notifications
              </Button>
            ) : session.user?.role === "candidate" ? (
              <Link to="/vacancies" className="btn btn-primary btn-sm">
                Search vacancies
              </Link>
            ) : undefined
          }
        />
      ) : (
        <section className="form-stack">
          <ul className="vacancy-feed" role="list">
            {items.map((item) => {
              const title = formatNotificationTitle(item.event_type);
              const description = formatNotificationDescription(item);
              const action = notificationActionTarget(item, session.user?.role);
              const toggleLabel = item.is_read ? "Mark as unread" : "Mark as read";
              return (
                <li
                  key={item.id}
                  data-notification-id={item.id}
                  data-event-type={item.event_type}
                  className={`surface-card form-stack${item.is_read ? "" : " notification-card-unread"}`}
                >
                  <div className="entity-row">
                    <div className="entity-row-main">
                      <div className="meta-row">
                        <StatusBadge tone={item.is_read ? "neutral" : "accent"}>
                          {item.is_read ? "Read" : "Unread"}
                        </StatusBadge>
                        <span className="text-sm muted tabular-nums">
                          {formatDateTimeLocal(item.created_at, undefined, true)}
                        </span>
                      </div>
                      <h2 className="card-title" style={{ marginTop: 4 }}>
                        {title}
                      </h2>
                      <p className="text-sm muted" style={{ margin: 0 }}>
                        {description}
                      </p>
                      {item.is_read && item.read_at && (
                        <span className="text-sm muted tabular-nums">
                          Read {formatDateTimeLocal(item.read_at, undefined, true)}
                        </span>
                      )}
                    </div>

                    <div className="notice-actions" style={{ marginTop: 0 }}>
                      {action && (
                        <Link
                          to={action.to}
                          className="btn btn-ghost btn-sm"
                          aria-label={`${action.label} for ${title} (#${item.id})`}
                        >
                          {action.label}
                        </Link>
                      )}
                      <Button
                        type="button"
                        variant={item.is_read ? "ghost" : "secondary"}
                        size="sm"
                        loading={updatingId === item.id}
                        disabled={updatingId !== null && updatingId !== item.id}
                        aria-label={`${toggleLabel}: ${title} (#${item.id})`}
                        onClick={() => handleToggleRead(item)}
                      >
                        {toggleLabel}
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <LoadMore
            label="notifications"
            next={next}
            load={(page, signal) => loadNotifications({ page, filter, signal })}
            append={append}
          />
        </section>
      )}
    </div>
  );
}

export function NotificationsPage() {
  useDocumentTitle("Notifications");
  const { session, loading } = useAuth();

  if (loading) {
    return <LoadingState label="Checking your session..." />;
  }

  if (!session.authenticated || !session.user) {
    return (
      <section className="surface-card auth-card form-stack" aria-labelledby="main-content">
        <div className="meta-row">
          <StatusBadge tone="accent">
            <BellIcon size={13} />
            <span>Account notifications</span>
          </StatusBadge>
        </div>
        <h1 id="main-content" tabIndex={-1} className="page-title">
          Notifications
        </h1>
        <p className="muted" style={{ margin: 0, maxWidth: "60ch" }}>
          Sign in to view your recipient-scoped application status updates and interview
          invitations.
        </p>
        <div className="notice-actions">
          <Link to="/auth/sign-in" className="btn btn-primary btn-sm">
            Sign in
          </Link>
          <Link to="/auth/register" className="btn btn-secondary btn-sm">
            Create account
          </Link>
        </div>
      </section>
    );
  }

  return <NotificationsContent />;
}
