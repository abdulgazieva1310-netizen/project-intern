import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../services/httpClient.ts";
import type { JoobleVacancy } from "../services/openapi.generated.ts";
import { Button, ErrorBanner, StatusBadge } from "./ui.tsx";

export function JoobleSearch({ query }: { query: string }) {
  const [results, setResults] = useState<readonly JoobleVacancy[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function search() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setFailed(false);
    try {
      const response = await apiRequest<{ results: JoobleVacancy[] }>(
        `/api/vacancies/jooble/${query ? `?${query}` : ""}`,
        { signal: controller.signal },
      );
      if (!controller.signal.aborted) setResults(response.results);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return (
    <section
      className="jooble-discovery-panel form-stack"
      aria-labelledby="jooble-results-heading"
      aria-busy={loading}
    >
      <div className="jooble-discovery-header">
        <div className="jooble-discovery-copy">
          <StatusBadge tone="accent">External opportunities · Jooble</StatusBadge>
          <h2 className="section-title" id="jooble-results-heading">
            Discover more opportunities
          </h2>
          <p className="muted jooble-discovery-description">
            Find additional internships and junior IT vacancies through Jooble.
          </p>
        </div>
        <Button variant="primary" loading={loading} onClick={() => void search()}>
          Search external vacancies
        </Button>
      </div>
      {failed && <ErrorBanner title="Jooble search unavailable" message="Try again later." />}
      {!failed && results?.length === 0 && <p className="muted" role="status">No matching Jooble vacancies.</p>}
      {!failed && results && results.length > 0 && (
        <ul className="vacancy-feed" role="list">
          {results.map((vacancy) => (
            <li key={vacancy.id}>
              <article className="vacancy-card">
                <h3 className="vacancy-row-heading">{vacancy.title}</h3>
                <p className="muted">{vacancy.company} · {vacancy.location}</p>
                <div className="vacancy-card-footer">
                  <StatusBadge tone="accent">{vacancy.source}</StatusBadge>
                  <a className="vacancy-title-link" href={vacancy.source_url} rel="noopener noreferrer">
                    View on Jooble
                  </a>
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
