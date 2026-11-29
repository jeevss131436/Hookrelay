# HookRelay — UI Design System

The single reference for how the dashboard (`web/`) looks and behaves: colour tokens, the glass surfaces, typography,
status colours, logo usage, layout, components and motion. The tokens live in
[`web/src/app/globals.css`](../web/src/app/globals.css) and the glass styles in
[`web/src/app/glass.css`](../web/src/app/glass.css); this document explains them. **Change a token in both places at
once.**

Direction: a glass developer workspace adapted from the 21st.dev **Glassy Dashboard** component (frosted stage, glass
top bar, docked navigation, rounded glass panels), on HookRelay's **Midnight Indigo** palette and **Geist** type.
Dense enough for operators, calm, and always showing real API data.

---

## 1. Principles

1. **Data first.** Every panel shows delivery data or helps act on it. Chrome is glass, content is crisp.
2. **One accent.** Indigo marks the primary action, the active dock item, the hero metric and focus. Everything else is
   neutral glass or a status colour.
3. **Status is always colour *and* text.** A dot or tint is never the only signal (colour-blind safe).
4. **Technical values are monospace.** IDs, timestamps, URLs, status codes, JSON, keys.
5. **Show what the API says.** Never invent or extrapolate metrics; `null` renders as "—".
6. **Glass for structure, solid for reading.** Frosted surfaces frame the page; text always sits on a surface with
   enough contrast (§2). Dialogs and the mobile dock are near-opaque.
7. **Two themes, dark first.** Dark (default) and light, switched in the top bar and stored in the `hr_theme` cookie.

---

## 2. Colour: Midnight Indigo

### Brand tokens

| Token | Dark | Light | CSS variable | Tailwind | Use |
|---|---|---|---|---|---|
| Background | `#0F172A` | `#E8EDF5` | `--hr-bg` | `bg-background` | Page base under the backdrop |
| Surface | `#1E293B` | `#FFFFFF` | `--hr-surface` | `bg-card`, `bg-surface` | Solid surfaces (dialogs, tooltips, chips) |
| Elevated | `#263449` | `#F1F5F9` | `--hr-elevated` | `bg-elevated`, `bg-popover`, `bg-muted` | Hover, menus |
| Accent | `#6366F1` | `#6366F1` | `--hr-accent` | `bg-primary`, `bg-brand` | Primary buttons, active dock item, segmented selection, focus, chart series |
| Accent hover | `#4F46E5` | `#4F46E5` | `--hr-accent-hover` | `bg-brand-hover` | Hover of accent fills |
| Accent text | `#A5B4FC` | `#4338CA` | `--hr-accent-text` | `text-brand-text` | Indigo *text* and links |
| Primary text | `#F8FAFC` | `#0F172A` | `--hr-text` | `text-foreground` | Headings, values, body |
| Secondary text | `#94A3B8` | `#475569` | `--hr-text-muted` | `text-muted-foreground` | Labels, metadata |
| Border | `#334155` | `#CBD5E1` | `--hr-border` | `border-border` | Solid borders |

The light theme overrides only these brand tokens (on `html[data-theme="light"]`); the shadcn variables and the glass
layers are defined in terms of them.

### Glass layers (`glass.css`)

| Variable | Role |
|---|---|
| `--gd-frame` | The stage (main frosted container) |
| `--gd-rail` | Top bar and docks |
| `--gd-card`, `--gd-card-light` | Panels and metric cards (gradient from light to base) |
| `--gd-inner` | Inset surfaces: inputs, table header band, segmented control, list rows |
| `--gd-raised` | Raised chips and outline buttons |
| `--gd-rim`, `--gd-edge-light`, `--gd-edge-shade`, `--gd-gloss` | 1 px rim and the inner highlight/shade that make glass read as glass |
| `--gd-line`, `--gd-grid`, `--gd-track` | Hairlines, chart grid, chart tracks |
| `--gd-backdrop`, `--gd-glow-1/2` | The page backdrop: solid indigo-navy with two soft indigo glows (no photo) |
| `--gd-frost` | Blur of the stage (14 px) |

Glass is `backdrop-filter: blur() saturate()` plus a translucent fill, a rim and inset highlights. With
`prefers-reduced-transparency`, `prefers-contrast: more` or forced colours, every glass surface becomes solid `--hr-surface`.

### Status colours

| Meaning | Statuses | Dark | Light | Tailwind / chart series |
|---|---|---|---|---|
| Succeeded | `succeeded`, 2xx | `#34D399` | `#047857` | `text-status-succeeded` / `succeeded` |
| Waiting | `pending`, `scheduled` | `#FBBF24` | `#92400E` | `text-status-waiting` / `waiting` |
| Active | `queued`, `in_flight` | `#60A5FA` | `#1D4ED8` | `text-status-active` / `active` |
| Failed | `dead`, failed attempts | `#F87171` | `#B91C1C` | `text-status-dead` / `dead` |
| Cancelled | `cancelled` | `#94A3B8` | `#475569` | `text-status-cancelled` / `cancelled` |

The mapping lives in one place, `web/src/lib/status.ts`. Charts use `data-series="succeeded|waiting|active|dead|cancelled|brand"`.

### Contrast (WCAG 2.1, measured)

- Dark: primary text ≥ 12:1; secondary text ≥ 4.9:1; accent text ≥ 6.3:1; every status colour ≥ 4.5:1 on every
  surface, including the dark glass.
- Light: primary text ≥ 15:1, secondary ≥ 6.4:1, accent text ≥ 6.7:1, status colours ≥ 4.6:1 on the light glass
  (amber is the darker `#92400E` because `#B45309` was 4.47:1 on the inner surface).
- `#6366F1` is a **fill** only (4.0:1 as text on dark). White on `#6366F1` is 4.47:1 (button labels: short, 14 px
  medium). The hero metric uses `#5458E8 → #4338CA`, where white is ≥ 5.3:1.

---

## 3. Typography

Fonts come from the [`geist`](https://www.npmjs.com/package/geist) package, self-hosted through `next/font/local`.
(The original component used Manrope; HookRelay keeps Geist.)

| Family | Tailwind | Use |
|---|---|---|
| Geist Sans | `font-sans` (default) | UI, headings, navigation, labels, buttons |
| Geist Mono | `font-mono` | IDs, timestamps, URLs, status codes, JSON, the time-range segments |

| Role | Style |
|---|---|
| View title (`.gd-view-head h1`) | 28–44 px fluid, 700, `-0.045em` tracking |
| Metric value (`.gd-metric-value`) | 22–33 px fluid, 700, `-0.045em`, tabular |
| Panel title (`.gd-panel-head h2`) | 14 px, 650 |
| Body, table cells | 13–14 px, 400–500 |
| Labels, metadata, table header | 11.5–12 px, muted |
| Code / JSON | Geist Mono 13 px |

Numbers that line up or change while polling are tabular. IDs are shortened (`5f1ef97d…`) with the full value on hover
and a copy button.

---

## 4. Shape and elevation

| Element | Radius |
|---|---|
| Stage | 30 px (22 px on mobile) |
| Panels, metric cards | 20 px |
| Dialogs | `rounded-3xl` |
| Inputs, list rows | 12–16 px |
| Top bar, docks, buttons, segmented controls, chips, badges | full pill |

Elevation is glass depth (frame → panel → inner/raised) plus a soft shadow tinted with `--gd-shadow`. Hairlines use
`--gd-line`; rims use `--gd-rim`.

---

## 5. Logo

Assets: `/logo` (source of truth), copied **unmodified** to `web/public/brand/`; a test keeps them byte-identical.

The files are light-background artwork (700 × 260 white canvas, navy mark, one indigo stroke). `BrandLogo` crops the
file with CSS and its own white canvas becomes a light tile: a round 34 px tile in the top bar, the wordmark on the
sign-in page. Never recolour, invert or redraw it. A dark-background variant would only need a new `src` and crop box
in `BrandLogo`.

---

## 6. Layout

```
╭────────────────────────────────────────────────────────────────────────────╮
│ (◐) HookRelay        ( ● Go to a section, or paste an ID…   ⌘K )   ☀  🔔•  │  top bar (glass pill)
╰────────────────────────────────────────────────────────────────────────────╯
╭──┬─────────────────────────────────────────────────────────────────────────╮
│▣ │  Overview                                        • Live (1h|24h|7d|30d) │  view head
│◉ │  2026-11-28 00:28 UTC → 2026-11-29 00:28 UTC                            │
│∿ │  ┌─hero──┐ ┌──────┐ ┌──────┐ ┌──────┐                                   │  metrics
│⌁ │  └───────┘ └──────┘ └──────┘ └──────┘                                   │
│⚙ │  ┌ ring ───────────┐ ┌ latency bars ──────────┐                         │  panels
╰──┤  └─────────────────┘ └────────────────────────┘                         │
   │                ╭ Overview · Events · Deliveries · Endpoints · Settings ╮│  bottom dock
   ╰────────────────┴───────────────────────────────────────────────────────╯╯
 ● API connected localhost:8080                                     ⎋ Sign out    footer chips
```

- **Top bar:** logo tile + product name + project label; the command bar (opens the palette); theme toggle;
  notifications (dot when there are unseen dead deliveries).
- **Stage:** one frosted container per page, max 1380 px wide, with the view head (title, one-line description,
  actions on the right) and the page's panels.
- **Docks:** the side dock (icons, tooltip on hover) floats on the stage's left edge; the bottom dock (labels) floats on
  its bottom edge. Both show the active section with an indigo indicator that slides between items.
- **Footer:** API status chip (from `/readyz`) and sign-out.
- **Mobile (< 760 px):** the top bar wraps the command bar onto its own row; the side dock hides; the bottom dock becomes
  a fixed, near-opaque tab bar with short labels; metric grids go to two columns.

---

## 7. Components

| Component | File | Notes |
|---|---|---|
| `GlassShell` | `components/ui/glassy-dashboard.tsx` | Top bar, docks, stage, footer, command palette, notifications, theme toggle |
| `Ring`, `GroupedBars`, `Legend`, `Counter` | same | The component's charts and counters, fed by real data |
| `Panel`, `Metric`, `Segmented` | `components/glass.tsx` | Server-safe; `Metric tone="brand"` is the indigo hero card, `tone="dead"` colours the value |
| `PageHeader` | `components/page-header.tsx` | The glass view head (breadcrumb on detail pages) |
| shadcn/ui primitives | `components/ui/*` | Restyled once: `Card` = glass panel, `Table` = glass table, `Button` = pill, `Input` = inner surface, `Dialog` = frosted sheet |
| `StatusBadge`, `MonoId`, `CopyButton`, `Time`, `EmptyState`/`ErrorState`, `Pagination`, filters, `JsonViewer` | `components/*` | Unchanged behaviour, glass styling |

shadcn/ui (`base-nova`, Base UI) remains the only component library. New UI starts from these pieces; don't add another
library for something they cover.

### Command palette

Opens from the top bar or **⌘K / Ctrl+K**. Type to filter sections and shortcuts ("Dead deliveries", "Deliveries in
progress"); Enter opens the first result. Pasting a UUID offers "Open delivery / event / endpoint" for that ID.

### Motion (GSAP)

- **Entrance** (staggered rise of panels, bars growing, ring drawing, tracks filling) runs only on **client-side
  navigation** between pages. It never runs on the first page load (GSAP's inline styles would race React hydration)
  and never on polling refreshes.
- **Counters** count up once when they first appear; later polled values are applied without re-animating.
- The dock indicator slides between items (CSS transition). Dialogs fade/zoom briefly.
- `prefers-reduced-motion`: no GSAP animation at all, and CSS transitions are cut to ~0.
- No looping, parallax or decorative animation.

### Interaction

- Focus: every interactive element shows the indigo focus ring.
- Destructive or state-changing actions (delete, disable, retry, reveal secret) always confirm first.
- After a mutation: toast, then `router.refresh()` from the calling component (server actions don't call `refresh()`;
  see `web/README.md`).
- Polling: `AutoRefresh` (pages 5–15 s; Overview by range: 1h 10 s, 24h 15 s, 7d 60 s, 30d 2 min), never overlapping, paused in hidden tabs, catch-up on return only when stale.

---

## 8. Data display

| Value | Format | Example |
|---|---|---|
| Timestamp in tables | relative, absolute UTC on hover, mono | `3m ago` |
| Timestamp in details | absolute UTC, mono | `2026-11-28 16:38:54.702 UTC` |
| Duration | ms below 1 s, else s with 2 decimals | `126 ms`, `10.00 s` |
| Rate | percent, 1 decimal, in a tinted pill on metric cards | `81.0%` |
| Count | thousands separators, tabular | `12,480` |
| Missing / null | em dash | `—` |
| HTTP status | mono, green 2xx / red otherwise | `503` |

**Charts:** the ring shows parts of a whole (deliveries by status) with a selectable legend; grouped bars compare series
per group (successful vs failed latency at avg/p50/p95). Exact figures always appear next to a chart. No time series
until the API offers buckets.

**JSON:** keys `text-brand-text`, strings succeeded colour, numbers waiting colour, `true/false/null` active colour,
punctuation muted. Literals are shown exactly as received.

---

## 9. Security-related UI rules

- The browser never receives the HookRelay API key; all API calls are server-side.
- Signing secrets appear only after an explicit confirm, live in dialog state only, hide after 60 s.
- Payloads and response bodies are untrusted: rendered as text, never as HTML or links.
- The theme cookie is the only client-written cookie; it holds `dark` or `light` and nothing else.

---

## 10. Checklist for a new screen

- [ ] `PageHeader` + `Panel`/`Card`/`Metric` from the glass set; no new colours or radii.
- [ ] Status via `StatusBadge` / `data-series`; numbers tabular; IDs and timestamps mono.
- [ ] Works in dark **and** light, and at 375 px wide.
- [ ] `loading.tsx` skeleton, empty state, error state with retry.
- [ ] Entrance elements carry `data-gd-enter`; no animation that isn't gated like §7.
- [ ] Keyboard reachable, visible focus, icon-only buttons have an `aria-label`.
