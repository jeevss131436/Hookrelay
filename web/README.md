# HookRelay dashboard (`web/`)

The operator dashboard for HookRelay: delivery stats, events with their exact payloads, deliveries with the full
attempt history and manual retry, and endpoint management. Next.js 16 (App Router) + TypeScript + Tailwind CSS v4 +
shadcn/ui + GSAP. The glass UI is adapted from the 21st.dev **Glassy Dashboard** component
(`src/components/ui/glassy-dashboard.tsx`) on the Midnight Indigo palette, with dark and light themes; see
[`docs/UI.md`](../docs/UI.md).

Navigation: the glass top bar (command bar with **⌘K / Ctrl+K** to jump to a section or paste an event/delivery/endpoint
ID, theme toggle, dead-delivery notifications) and the side/bottom docks.

It is a thin client of the Go API: every request goes **server-side** to the HookRelay REST API
([`docs/API.md`](../docs/API.md)) with a project API key. The dashboard never talks to PostgreSQL or Redis and the API
key never reaches the browser.

## Pages

| Route | What it shows | API |
|---|---|---|
| `/` Overview | Time range (1h/24h/7d/30d), counts by status, success/failure rate, avg/p50/p95 latency (successful and failed attempts kept apart), charts, recent deliveries and failures | `GET /v1/stats`, `GET /v1/deliveries` |
| `/events` | Events, filter by type and UTC date range | `GET /v1/events` |
| `/events/[id]` | Exact raw payload (Raw / Formatted), per-endpoint delivery status | `GET /v1/events/{id}` |
| `/deliveries` | Deliveries, filter by status (multi), endpoint, event type, event, date range | `GET /v1/deliveries`, `GET /v1/endpoints` |
| `/deliveries/[id]` | Status, retry state, attempt timeline (HTTP status, latency, error, response body, backoff gaps), manual retry | `GET /v1/deliveries/{id}`, `…/attempts`, `POST …/retry` |
| `/endpoints` | Endpoints, create | `GET/POST /v1/endpoints` |
| `/endpoints/[id]` | Details, edit, enable/disable, delete, reveal signing secret, recent deliveries | `GET/PATCH/DELETE /v1/endpoints/{id}`, `…/secret` |
| `/settings` | API connection and readiness, session, sign out | `GET /readyz` |
| `/login` | Password sign-in | — |

Lists are cursor-paginated (Newer / Older). Pages poll with `router.refresh()` (`components/auto-refresh.tsx`, rules in
`lib/poll.ts`): never overlapping, paused while the tab is hidden, and on return they refresh only if the data is at
least one interval old. Detail and list pages poll every 5–15 s. The Overview scales with its range, because a long
window is the most expensive stats query and changes least: 1h every 10 s, 24h 15 s, 7d 60 s, 30d 2 min
(`RANGES[...].refreshMs` in `lib/ranges.ts`). No WebSockets.

## Run it locally

Prerequisites: Node.js 22 and npm, plus a running HookRelay API (see the repo [README](../README.md)).

```bash
# 1. Backend (repo root): Postgres + Redis, migrations, a project key, API + worker
make dev-up && make migrate
make create-project NAME="Acme"        # copy the hr_… key it prints (shown once)
make run-api                           # terminal 1 → http://localhost:8080
make run-worker                        # terminal 2 (delivers events)

# 2. Dashboard
cd web
cp .env.example .env.local             # then edit: API URL, the hr_… key, a password, a session secret
npm ci
npm run dev                            # → http://localhost:3000 (or `make web-dev` from the root)
```

For local receivers on `localhost` set `HOOKRELAY_ALLOW_PRIVATE_TARGETS=true` in the **API's** root `.env`
(development only), otherwise the API rejects private endpoint URLs.

Production: `npm run build && npm start` (port 3000, `-p` to change). Serve it over HTTPS: in production the session
cookie is `Secure` with the `__Host-` prefix, so it is only sent over HTTPS (browsers make an exception for
`localhost`).

## Configuration

All configuration is server-side environment variables, read from `web/.env.local` in development. See
[`.env.example`](.env.example).

| Variable | Required | Description |
|---|---|---|
| `HOOKRELAY_API_URL` | yes | Base URL of the HookRelay API, e.g. `http://localhost:8080` |
| `HOOKRELAY_API_KEY` | yes | A project API key (`hr_…`). The dashboard manages that project |
| `DASHBOARD_PASSWORD` | yes | Access password, at least 12 characters |
| `DASHBOARD_SESSION_SECRET` | yes | Signs session cookies, at least 32 characters (`openssl rand -base64 48`) |
| `DASHBOARD_PROJECT_LABEL` | no | Label under the logo (project or environment name) |

> **Do not put these in the repo-root `.env`.** The Go service's config is strict and refuses to start with unknown
> `HOOKRELAY_*` variables. And never prefix them with `NEXT_PUBLIC_`, which would ship them to the browser.

If anything is missing or invalid, the sign-in page lists the problem (variable names only, never values) instead of
signing anyone in.

## Authentication and security

Single-operator access gate (multi-user accounts are out of scope for the MVP, PRODUCT_SPEC §6):

- **Sign-in:** one password (`DASHBOARD_PASSWORD`), compared in constant time. After 5 failures in 15 minutes a client
  is locked out for the rest of the window (per process).
- **Session:** a stateless token `expiry.nonce.HMAC-SHA256`, valid 12 hours. The HMAC key is derived from
  `DASHBOARD_SESSION_SECRET` **and** the password, so rotating either signs every session out.
- **Cookie:** `HttpOnly`, `SameSite=Lax`, `Path=/`; in production `Secure` and named `__Host-hr_session`.
- **Checks in depth:** `src/proxy.ts` redirects requests without a valid session to `/login`. That is only the first
  line: the dashboard layout, every page that reads data and every server action verify the session again
  (`src/lib/auth/dal.ts`), so a request that bypasses the proxy still gets nothing.
- **Mutations** are server actions (POST, Origin checked against Host by Next.js, plus SameSite cookies). Each one
  re-validates its untrusted arguments (IDs must be UUIDs) before calling the API.
- **API key:** only in `src/lib/api/client.ts`, which imports `server-only` (a client import fails the build). Requests
  use `cache: "no-store"` and `redirect: "error"` so the key never follows a redirect. Errors shown to the operator
  never include the key or the URL.
- **Signing secrets:** fetched only after an explicit confirm, held in dialog state, hidden after 60 s and wiped on
  close. Never in URLs, `localStorage`, page data or logs.
- **Untrusted content:** event payloads and receiver response bodies are rendered as React text (escaped), never as
  HTML. The payload's Raw view shows the exact stored bytes.
- **Headers:** `frame-ancestors 'none'` + `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: same-origin`,
  `Permissions-Policy`, COOP; `X-Powered-By` removed.

## Development

```bash
npm run dev          # dev server
npm run typecheck    # next typegen + tsc
npm run lint         # ESLint, zero warnings allowed
npm test             # Vitest (unit + component + page tests, no network)
npm run build        # production build
```

`make web-ci` (repo root) runs all four checks, as CI does.

Layout:

```
src/proxy.ts                 optimistic access gate
src/app/login/               sign-in page + form
src/app/(dashboard)/         protected pages (layout runs requireSession)
  page.tsx                   Overview
  events/ deliveries/ endpoints/ settings/
  */actions.ts               server actions (only actions are exported)
src/components/ui/           shadcn/ui primitives (base-nova, Base UI), restyled as glass via CSS variables
src/components/ui/glassy-dashboard.tsx  glass shell (top bar, docks, stage), command palette, charts, counters
src/components/glass.tsx     server-safe glass Panel, Metric, Segmented
src/components/              dashboard components (tables, filters, JSON viewer, timeline…)
src/app/glass.css            glass styles (components layer); tokens in globals.css
src/lib/api/                 server-only API client, types, errors
src/lib/auth/                session tokens, cookie, rate limit, DAL, sign-in/out actions
src/lib/                     env, filters/pagination, formatting, status colours, JSON utilities
src/test/                    test setup and page-render harness
public/brand/                logo files, byte-identical copies of /logo (checked by a test)
```

Tests render async Server Component pages with a mocked API client (`src/test/page-harness.tsx`). Props passed from a
Server Component to a Client Component must be serializable (no `RegExp`, class instances or functions): unit tests
cannot catch that, a production build run can.
