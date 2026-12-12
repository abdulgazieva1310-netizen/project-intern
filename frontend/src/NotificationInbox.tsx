import { useEffect, useState } from "react";
import {
  formatNotificationError,
  loadNotifications,
  setNotificationReadState,
} from "./notificationApi.js";
import type { Notification, NotificationPage } from "./notificationApi.js";

const EMPTY_PAGE: NotificationPage = {
  count: 0, page: 1, page_size: 20, next: null, previous: null, results: [],
};
const LABELS: Record<string, string> = {
  application_submitted: "Application submitted",
  application_status_changed: "Application status changed",
  interview_invitation: "Interview invitation",
  interview_updated: "Interview updated",
  interview_cancelled: "Interview cancelled",
};

export default function NotificationInbox() {
  const [page, setPage] = useState(EMPTY_PAGE);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [activePage, setActivePage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pendingId, setPendingId] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    loadNotifications({ unreadOnly, page: activePage })
      .then((result) => { if (active) setPage(result); })
      .catch((reason: unknown) => { if (active) setError(formatNotificationError(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [unreadOnly, activePage]);

  async function toggleRead(notification: Notification) {
    setPendingId(notification.id);
    setError("");
    try {
      const updated = await setNotificationReadState(notification.id, !notification.is_read);
      setPage((current) => ({
        ...current,
        results: unreadOnly && updated.is_read
          ? current.results.filter((row) => row.id !== updated.id)
          : current.results.map((row) => row.id === updated.id ? updated : row),
      }));
    } catch (reason) {
      setError(formatNotificationError(reason));
    } finally {
      setPendingId(null);
    }
  }

  return <section className="notification-inbox" aria-labelledby="notification-inbox-title">
    <div className="notification-heading">
      <div><span className="eyebrow">Updates</span><h2 id="notification-inbox-title">Notifications</h2></div>
      <label><input type="checkbox" checked={unreadOnly} onChange={(event) => { setActivePage(1); setUnreadOnly(event.target.checked); }} />Unread only</label>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading ? <p role="status">Loading notifications…</p> : page.results.length === 0 ? <p>You have no {unreadOnly ? "unread " : ""}notifications.</p> : <ul className="notification-list">
      {page.results.map((notification) => <li key={notification.id} className={notification.is_read ? "read" : "unread"}>
        <div className="notification-copy">
          <strong>{LABELS[notification.event_type] ?? "Account update"}</strong>
          <time dateTime={notification.created_at}>{new Date(notification.created_at).toLocaleString()}</time>
          {notification.href && <a href={notification.href}>Open related record</a>}
        </div>
        <button type="button" disabled={pendingId === notification.id} onClick={() => void toggleRead(notification)}>
          {notification.is_read ? "Mark unread" : "Mark read"}
        </button>
      </li>)}
    </ul>}
    {!loading && page.count > 0 && <nav className="notification-pagination" aria-label="Notification pages">
      <button type="button" disabled={page.previous == null} onClick={() => page.previous && setActivePage(page.previous)}>Previous</button>
      <span>Page {page.page}</span>
      <button type="button" disabled={page.next == null} onClick={() => page.next && setActivePage(page.next)}>Next</button>
    </nav>}
  </section>;
}
