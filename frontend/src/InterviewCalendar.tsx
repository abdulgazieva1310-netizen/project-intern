import { useEffect, useMemo, useState } from "react";
import { formatInterviewError, loadInterviews } from "./interviewApi.js";
import type { Interview } from "./interviewApi.js";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_MS = 24 * 60 * 60 * 1000;

async function loadAllInterviews(filters: { startAfter: string; startBefore: string }) {
  const results: Interview[] = [];
  let page = 1;
  let next: number | null = 1;
  while (next != null) {
    const result = await loadInterviews({ ...filters, page, pageSize: 100 });
    results.push(...result.results);
    next = result.next;
    if (next != null) page = next;
  }
  return results;
}

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function interviewState(interview: Interview) {
  if (interview.is_cancelled) return "Cancelled";
  if (interview.response_status === "declined") return "Declined";
  if (interview.response_status === "accepted") return "Accepted";
  return "Invitation";
}

function statusClass(interview: Interview) {
  if (interview.is_cancelled) return "cancelled";
  return interview.response_status;
}

export default function InterviewCalendar() {
  const [displayedMonth, setDisplayedMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [monthInterviews, setMonthInterviews] = useState<Interview[]>([]);
  const [upcoming, setUpcoming] = useState<Interview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const monthStart = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth(), 1);
    const nextMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() + 1, 1);
    const now = new Date();
    const nextThirtyDays = new Date(now.getTime() + 30 * DAY_MS);
    setLoading(true);
    setError("");
    Promise.all([
      loadAllInterviews({ startAfter: monthStart.toISOString(), startBefore: nextMonth.toISOString() }),
      loadAllInterviews({ startAfter: now.toISOString(), startBefore: nextThirtyDays.toISOString() }),
    ])
      .then(([monthly, upcomingRows]) => {
        if (active) {
          setMonthInterviews(monthly);
          setUpcoming(upcomingRows);
        }
      })
      .catch((reason: unknown) => { if (active) setError(formatInterviewError(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [displayedMonth]);

  const monthLabel = displayedMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const eventsByDate = useMemo(() => {
    const grouped = new Map<string, Interview[]>();
    for (const interview of monthInterviews) {
      const key = dateKey(new Date(interview.start_at));
      grouped.set(key, [...(grouped.get(key) ?? []), interview]);
    }
    return grouped;
  }, [monthInterviews]);
  const cells = useMemo(() => {
    const firstWeekday = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth(), 1).getDay();
    const daysInMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() + 1, 0).getDate();
    const total = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
    return Array.from({ length: total }, (_, index) => {
      const day = index - firstWeekday + 1;
      return day >= 1 && day <= daysInMonth ? day : null;
    });
  }, [displayedMonth]);

  function moveMonth(amount: number) {
    setDisplayedMonth((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1));
  }

  return <section className="interview-calendar" aria-labelledby="interview-calendar-title">
    <header className="interview-calendar-heading">
      <div><span className="eyebrow">Internal schedule</span><h2 id="interview-calendar-title">Interview calendar</h2></div>
      <nav aria-label="Calendar month navigation">
        <button type="button" onClick={() => moveMonth(-1)} aria-label="Previous month">‹</button>
        <strong aria-live="polite">{monthLabel}</strong>
        <button type="button" onClick={() => moveMonth(1)} aria-label="Next month">›</button>
      </nav>
    </header>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading ? <p role="status">Loading interview calendar…</p> : <>
      {monthInterviews.length === 0 && <p className="interview-calendar-empty">No interviews scheduled for {monthLabel}.</p>}
      <div className="interview-calendar-table-wrap">
        <table>
          <caption>{monthLabel} interview schedule. Times are shown in your local timezone.</caption>
          <thead><tr>{WEEKDAYS.map((weekday) => <th scope="col" key={weekday}>{weekday}</th>)}</tr></thead>
          <tbody>{Array.from({ length: cells.length / 7 }, (_, week) => <tr key={week}>
            {cells.slice(week * 7, week * 7 + 7).map((day, column) => {
              if (day == null) return <td key={`${week}-${column}`} className="calendar-empty-cell" aria-hidden="true" />;
              const date = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth(), day);
              const key = dateKey(date);
              const events = eventsByDate.get(key) ?? [];
              return <td key={key}>
                <time dateTime={key}>{day}</time>
                <ul>{events.map((interview) => <li key={interview.id}>
                  <span className={`calendar-event-status ${statusClass(interview)}`}>{interviewState(interview)}</span>
                  <span>{new Date(interview.start_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
                  <span title={interview.vacancy.title}>{interview.vacancy.title}</span>
                </li>)}</ul>
              </td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>
      <section className="interview-upcoming" aria-labelledby="interview-upcoming-title">
        <h3 id="interview-upcoming-title">Upcoming — next 30 days</h3>
        {upcoming.length === 0 ? <p>No upcoming interviews in the next 30 days.</p> : <ul>
          {upcoming.map((interview) => <li key={interview.id}>
            <time dateTime={interview.start_at}>{new Date(interview.start_at).toLocaleString()}</time>
            <strong>{interview.vacancy.title}</strong>
            <span className={`calendar-event-status ${statusClass(interview)}`}>{interviewState(interview)}</span>
            {interview.meeting_url && <a href={interview.meeting_url} rel="noreferrer">Meeting link</a>}
            {interview.location && <span>{interview.location}</span>}
          </li>)}
        </ul>}
      </section>
    </>}
  </section>;
}
