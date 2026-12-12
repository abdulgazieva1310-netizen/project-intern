export type Notification = {
  id: number;
  event_type: string;
  application_id: number | null;
  interview_id: number | null;
  created_at: string;
  is_read: boolean;
  read_at: string | null;
  href: string | null;
};
export type NotificationPage = {
  count: number; page: number; page_size: number;
  next: number | null; previous: number | null; results: Notification[];
};
export function loadNotifications(options?: { unreadOnly?: boolean; page?: number }): Promise<NotificationPage>;
export function setNotificationReadState(notificationId: number, isRead: boolean): Promise<Notification>;
export function formatNotificationError(error: unknown): string;
