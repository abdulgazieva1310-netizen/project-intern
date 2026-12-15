import type { PaginatedResponse, UserRole } from "./apiTypes.ts";
import { apiRequest } from "./httpClient.ts";

export type NotificationEventType =
  | "application_submitted"
  | "application_status_changed"
  | "interview_invitation"
  | "interview_updated"
  | "interview_cancelled";

export type NotificationFilter = "all" | "unread" | "read";

export interface NotificationItem {
  readonly id: number;
  readonly event_type: NotificationEventType;
  readonly application_id: number | null;
  readonly interview_id: number | null;
  readonly created_at: string;
  readonly is_read: boolean;
  readonly read_at: string | null;
  readonly href: string | null;
}

export interface LoadNotificationsOptions {
  readonly page?: number;
  readonly pageSize?: number;
  readonly filter?: NotificationFilter;
  readonly signal?: AbortSignal;
}

export function loadNotifications(
  options: LoadNotificationsOptions = {},
): Promise<PaginatedResponse<NotificationItem>> {
  const params = new URLSearchParams();
  if (options.page && options.page > 1) {
    params.set("page", String(options.page));
  }
  if (options.pageSize && options.pageSize !== 20) {
    params.set("page_size", String(options.pageSize));
  }
  if (options.filter === "unread") {
    params.set("unread_only", "true");
  } else if (options.filter === "read") {
    params.set("unread_only", "false");
  }
  const query = params.toString();
  return apiRequest<PaginatedResponse<NotificationItem>>(
    `/api/notifications/${query ? `?${query}` : ""}`,
    { signal: options.signal },
  );
}

export function setNotificationReadState(
  notificationId: number,
  isRead: boolean,
): Promise<NotificationItem> {
  return apiRequest<NotificationItem>(`/api/notifications/${notificationId}/`, {
    method: "PATCH",
    body: { is_read: isRead },
  });
}

const EVENT_TITLES: Record<NotificationEventType, string> = {
  application_submitted: "Application submitted",
  application_status_changed: "Application status updated",
  interview_invitation: "Interview invitation",
  interview_updated: "Interview updated",
  interview_cancelled: "Interview cancelled",
};

export function formatNotificationTitle(eventType: NotificationEventType): string {
  return EVENT_TITLES[eventType] ?? "Account notification";
}

export function formatNotificationDescription(item: NotificationItem): string {
  const appRef = item.application_id ? `Application #${item.application_id}` : "Your application";
  const ivRef = item.interview_id ? `Interview #${item.interview_id}` : "Your interview";
  switch (item.event_type) {
    case "application_submitted":
      return `${appRef} was submitted and recorded in your tracker.`;
    case "application_status_changed":
      return `${appRef} moved to a new review stage.`;
    case "interview_invitation":
      return `${ivRef} was proposed. Review the scheduled time in your timezone and respond.`;
    case "interview_updated":
      return `${ivRef} details were updated by the employer.`;
    case "interview_cancelled":
      return `${ivRef} was cancelled by the employer.`;
    default:
      return "Review this update in your workspace.";
  }
}

export function notificationActionTarget(
  item: NotificationItem,
  role: UserRole | undefined,
): { readonly to: string; readonly label: string } | null {
  if (role === "candidate") {
    if (
      item.event_type === "interview_invitation" ||
      item.event_type === "interview_updated" ||
      item.event_type === "interview_cancelled"
    ) {
      return { to: "/candidate/applications?tab=interviews", label: "View interview" };
    }
    if (item.application_id) {
      return { to: "/candidate/applications", label: "View application" };
    }
    return null;
  }
  if (role === "employer") {
    return { to: "/employer", label: "Open employer workspace" };
  }
  if (role === "administrator") {
    return { to: "/admin", label: "Open admin dashboard" };
  }
  return null;
}
