# Authenticated Landing-Page CLS Fix Verification (#144)

Related issues: **#144** (fix), **#131** (browser load-testing scenario), **#122** (live cluster load execution).

## Root Cause

1. **Desktop header wrapping & horizontal shift on auth hydration (`AppHeader.tsx`, `global.css`)**:
   - On initial render (`AuthProvider` `loading === true`), `AppHeader` rendered unauthenticated navigation (`Vacancies`, `For Employers`) and guest actions (`Sign in`, `Create account`) on a single `68 px` row.
   - Once `GET /api/auth/me/` resolved for a signed-in candidate, three candidate navigation links (`My Applications`, `Profile & CVs`, `Notifications`) plus `.user-pill` (`max-width: 220px`) and `Sign out` mounted inside `.header-inner` (`flex-wrap: wrap`, `1152 px` max inner width at `1280x800`).
   - The combined width exceeded `1152 px`, wrapping `.desktop-actions` from the right edge of row 1 to the left edge of row 2 (`~0.62` horizontal distance fraction) while growing `.site-header` vertically and shifting `<main class="app-main">` down (`~0.95` viewport impact fraction), producing **`CLS p75 = 0.5935`**.
2. **Main-content / footer shift during `<Suspense>` and session loading (`AppLayout.tsx`, `global.css`)**:
   - While `<Suspense fallback={<LoadingState />}>` or `RoleGate` rendered the compact `.state-box` (`~88 px`), `<footer class="site-footer">` sat inside the `800 px` viewport (`y ≈ 711 px`) and shifted below the fold once page content mounted (`~0.197` CLS on lazy routes).

## Minimal Fix

- **`AppHeader.tsx` & `AppLayout.tsx`**: Read `loading` from `useAuth()`; render an `aria-hidden` `.header-auth-placeholder` inside a fixed-width `.desktop-auth-slot` while session hydration is in flight instead of flashing guest `Sign in` / `Create account` links in the header, mobile `/vacancies` bar, mobile drawer footer, or site footer.
- **`global.css`**:
  - Lock desktop `.header-inner` (`@media (min-width: 920px)`) to a single `68 px` row (`flex-wrap: nowrap; block-size: 68px`), left-anchor `.desktop-nav` (`flex: 1 1 auto; min-width: 0`) so primary links do not shift horizontally when role links append, and reserve `.desktop-auth-slot` (`min-inline-size: 256px`; compact `206px` at `920px–1119px`) so the theme toggle and header controls stay stationary across hydrating, guest, and authenticated states.
  - Reserve `min-block-size: calc(100vh - 69px)` / `calc(100dvh - 69px)` on `.app-main` so `.site-footer` stays below the fold during `<Suspense>` and `RoleGate` loading states.

## Genuine Before / After Runtime Metrics (`grafana/k6:latest-with-browser`, `k6 v2.4.0`)

Environment: local Docker Compose (`compose.yaml` + `compose.e2e.yaml`, Nginx serving `frontend/dist`, 2 gunicorn workers, PostgreSQL 16, Redis 7, MinIO), seeded with `manage.py seed_load_test --companies 10 --vacancies 200 --candidates 20` (`@load.internradar.test` isolated accounts, all metered external APIs disabled/mocked), viewport `1280x800`, `THINK_SCALE=0.1`, unchanged strict thresholds (`browser_web_vital_cls: p(75)<0.1`, `LCP p(75)<2500`, `FCP p(75)<1800`, `INP p(75)<200`, `0` browser errors).

| Scenario (`k6 v2.4.0`) | CLS med (Before → After) | CLS p75 (Before → After) | LCP p75 (Before → After) | FCP p75 (Before → After) | INP p75 (Before → After) | Checks | Browser Errors | k6 Exit (Before → After) |
|---|---|---|---|---|---|---|---|---|
| `k6/browser.js` — Guest (`BROWSER_AUTH=0`, `BROWSER_ITERATIONS=2`) | `0.0148` → **`0.0149`** | `0.0148` → **`0.0150`** | `314 ms` → `384 ms` | `314 ms` → `384 ms` | `144 ms` → `124 ms` | `8/8` (`100%`) | `0 / 0 / 0` | `0` → **`0`** |
| `k6/browser.js` — Auth candidate (`BROWSER_ITERATIONS=2`) | `0.5811` → **`0.0079`** | `0.5935` → **`0.0157`** | `288 ms` → `287 ms` | `199 ms` → `217 ms` | `120 ms` → `124 ms` | `10/10` (`100%`) | `0 / 0 / 0` | `99` → **`0`** |
| `k6/hybrid.js` — `TIER=1k` (`RAMP=5s`, `DURATION=20s`, `BROWSER_VUS=1`) | `0.5808` → **`0.0080`** | `0.5934` → **`0.0160`** | `259 ms` → `286 ms` | `202 ms` → `204 ms` | `112 ms` → `102 ms` | `87/87` (`100%`) | `0 / 0 / 0` | `99` → **`0`** |

Authenticated CLS `p75` dropped from **`0.5935` to `0.0157`** (`-97.4%`, well below `<= 0.1`), and all three runs (`guest`, `authenticated`, and `hybrid`) now exit `0` with `100%` check pass rate and `0` errors.
