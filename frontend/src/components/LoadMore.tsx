import { useCallback, useEffect, useRef, useState } from "react";
import type { PaginatedResponse } from "../services/apiTypes.ts";
import { Button, ErrorBanner } from "./ui.tsx";

interface Props<T extends { id: number }> {
  label: string;
  next: number | null;
  load: (page: number, signal: AbortSignal) => Promise<PaginatedResponse<T>>;
  append: (page: PaginatedResponse<T>) => void;
}

export function LoadMore<T extends { id: number }>({ label, next, load, append }: Props<T>) {
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => request.current?.abort(), []);

  if (next == null) return null;
  const loadNext = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setFailed(false);
    try {
      const page = await load(next, controller.signal);
      if (!controller.signal.aborted) append(page);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  return failed ? (
    <ErrorBanner title={`Could not load more ${label}`} message="Your current results are still available." onRetry={loadNext} />
  ) : (
    <div className="pagination-controls">
      <Button type="button" variant="secondary" size="sm" loading={busy} onClick={loadNext}>
        Load more {label}
      </Button>
    </div>
  );
}

type ListState<T> = Pick<PaginatedResponse<T>, "count" | "next" | "results">;

export function usePagedList<T extends { id: number }>() {
  const [list, setList] = useState<ListState<T>>({ count: 0, next: null, results: [] });

  const replace = useCallback((page: PaginatedResponse<T>) => setList(page), []);
  const append = (page: PaginatedResponse<T>) => {
    setList((current) => {
      // A new submission can shift the boundary between successive pages.
      const ids = new Set(current.results.map((item) => item.id));
      const additional = page.results.filter((item) => !ids.has(item.id));
      return { ...page, results: [...current.results, ...additional] };
    });
  };
  const prepend = (item: T) => setList((current) => ({
    ...current, count: current.count + 1, results: [item, ...current.results],
  }));
  const update = (id: number, changes: Partial<T>) => setList((current) => ({
    ...current,
    results: current.results.map((item) => item.id === id ? { ...item, ...changes } : item),
  }));

  return { ...list, replace, append, prepend, update };
}
