# HookRelay — UI Design System

The single reference for how the dashboard (`web/`) looks and behaves: colour tokens, typography, status
colours, logo usage, layout, components and interaction rules. The tokens live in
[`web/src/app/globals.css`](../web/src/app/globals.css); this document explains them. **Change a token in both
places at once.**

Direction: professional developer infrastructure in the spirit of Linear, Vercel and the Stripe Dashboard.
Dense but calm, dark, precise. No gradients, no glassmorphism, no decorative animation, no AI-themed imagery.

---

## 1. Principles

1. **Data first.** Every pixel either shows delivery data or helps the operator act on it. Chrome stays quiet.
2. **One accent.** Indigo marks the primary action, the active nav item and focus. Everything else is neutral
   or a status colour.
3. **Status is always colour *and* text.** A dot or tint is never the only signal (colour-blind safe).
4. **Technical values are monospace.** IDs, timestamps, URLs, status codes, JSON, keys.
5. **Show what the API says.** Never invent or extrapolate metrics; `null` from the API renders as "—".
6. **Dark only.** `<html>` always has `class="dark"`; there is no light theme to keep in sync.

---

## 2. Colour: Midnight Indigo

### Brand tokens

| Token | Hex | CSS variable | Tailwind | Use |
|---|---|---|---|---|
| Background | `#0F172A` | `--hr-bg` | `bg-background` | Page and sidebar background |
| Surface | `#1E293B` | `--hr-surface` | `bg-card`, `bg-surface` | Cards, tables, inputs on cards |
| Elevated | `#263449` | `--hr-elevated` | `bg-elevated`, `bg-popover`, `bg-muted` | Popovers, menus, tooltips, hover rows, selected chips |
| Accent | `#6366F1` | `--hr-accent` | `bg-primary`, `bg-brand` | Primary buttons, active nav indicator, focus ring, chart series 1 |
| Accent hover | `#4F46E5` | `--hr-accent-hover` | `bg-brand-hover` | Hover/pressed state of accent fills |
| Accent text | `#A5B4FC` | `--hr-accent-text` | `text-brand-text` | Indigo *text* and links (see contrast) |
| Primary text | `#F8FAFC` | `--hr-text` | `text-foreground` | Headings, values, body |
| Secondary text | `#94A3B8` | `--hr-text-muted` | `text-muted-foreground` | Labels, metadata, help text |
| Border | `#334155` | `--hr-border` | `border-border` | All 1 px dividers, card and input borders |

shadcn/ui's semantic variables (`--background`, `--card`, `--primary`, …) are mapped onto these tokens, so
every shadcn component is on-brand without per-component colour overrides.

### Status colours

One colour per *meaning*, applied identically everywhere (badges, dots, chart bars, attempt markers).

| Meaning | Statuses | Hex | Tailwind |
|---|---|---|---|
| Succeeded | `succeeded`, 2xx attempts | `#34D399` (emerald-400) | `text-status-succeeded` |
| Waiting | `pending`, `scheduled` | `#FBBF24` (amber-400) | `text-status-waiting` |
| Active | `queued`, `in_flight` | `#60A5FA` (blue-400) | `text-status-active` |
| Failed | `dead`, failed attempts | `#F87171` (red-400) | `text-status-dead` |
| Cancelled | `cancelled` | `#94A3B8` (slate-400) | `text-status-cancelled` |

Badges use the colour for text and a dot, on a 10 % tint of the same colour with a 20 % border:
`text-status-dead bg-status-dead/10 border-status-dead/20`. The mapping lives in one place,
`web/src/lib/status.ts`; never hard-code a status colour in a page.

### Contrast (WCAG 2.1, measured)

| Foreground | on Background | on Surface | on Elevated |
|---|---|---|---|
| Primary text `#F8FAFC` | 17.1 | 14.0 | 12.0 |
| Secondary text `#94A3B8` | 7.0 | 5.7 | 4.9 |
| Accent text `#A5B4FC` | 9.0 | 7.3 | 6.3 |
| Every status colour | ≥ 6.4 | ≥ 5.3 | ≥ 4.5 |
| Accent `#6366F1` **as text** | 4.0 ✗ | 3.3 ✗ | 2.8 ✗ |

Rules that follow from the table:
- `#6366F1` is a **fill** colour only (buttons, indicators, rings, charts). Indigo text uses `#A5B4FC`.
- White on `#6366F1` (primary button label) is **4.47 : 1**, just under AA's 4.5 for normal text. Button labels
  are 14 px medium; keep them short and never put small or light text on the accent. Hover (`#4F46E5`) is 6.3.
- Secondary text is fine everywhere, but don't go lighter than `#94A3B8` for anything a user must read.
  `slate-500` (`#64748B`) is decoration only (3.1 on surface).

---

## 3. Typography

Fonts come from the [`geist`](https://www.npmjs.com/package/geist) package, self-hosted through
`next/font/local` (no request to Google at build or run time), exposed as CSS variables in `layout.tsx`.

| Family | Variable | Tailwind | Use |
|---|---|---|---|
| Geist Sans | `--font-geist-sans` | `font-sans` (default) | UI, headings, navigation, labels, buttons |
| Geist Mono | `--font-geist-mono` | `font-mono` | Event/delivery/endpoint IDs, API key prefixes, timestamps, URLs, status codes, JSON, code |

### Scale

| Role | Class | Size / line | Weight |
|---|---|---|---|
| Page title | `text-xl font-semibold tracking-tight` | 20 / 28 | 600 |
| Section / card title | `text-sm font-medium` | 14 / 20 | 500 |
| Body, table cells | `text-sm` | 14 / 20 | 400 |
| Label, metadata, table header | `text-xs text-muted-foreground` | 12 / 16 | 400–500 |
| Stat value | `text-2xl font-semibold tabular` | 24 / 32 | 600 |
| Mono value (IDs, times) | `font-mono text-xs` | 12 / 16 | 400 |
| Code / JSON | `font-mono text-[13px] leading-5` | 13 / 20 | 400 |

- **Weights: 400, 500, 600 only.** No bold (700) and no light/thin.
- Numbers that line up in columns or change while polling get `tabular` (tabular figures).
- Table headers are sentence case, not uppercase. Uppercase is reserved for tiny overline labels
  (`text-[11px] font-medium uppercase tracking-wider`), used sparingly.
- IDs are shown shortened (`5f1ef97d…`) with the full value in a tooltip and a copy button.

---

## 4. Space, shape, elevation

- **Spacing** follows Tailwind's 4 px scale. Page padding `px-6 py-6` (`px-4` on mobile); gap between cards `gap-4`;
  card padding `p-4`/`p-5`; table cell `px-3 py-2`.
- **Radius** `--radius: 0.5rem` (8 px): cards and dialogs `rounded-lg`, buttons/inputs `rounded-md`, badges
  `rounded-full`. Tight radii keep it feeling like a tool, not a consumer app.
- **Elevation** is expressed by surface colour (background → surface → elevated) and a 1 px border, not by
  shadows. Only floating layers (menus, dialogs, tooltips, toasts) get a soft `shadow-lg shadow-black/30`.
- **Borders** are always `border-border` 1 px. Never use colour to separate regions when a border will do.

---

## 5. Logo

Assets: `/logo` in the repo root (source of truth), copied **unmodified** to `web/public/brand/`. A test
(`web/src/test/brand-assets.test.ts`) fails if the copies ever differ from the originals.

| File | Use |
|---|---|
| `logo.svg` | Primary logo (mark + "HookRelay" wordmark): sign-in page |
| `logo-icon.svg` | Icon-only mark: sidebar, mobile header, favicon |
| `logo.png`, `logo-icon.png` | Only where SVG is unsuitable (e.g. email, social preview). Not used by the dashboard today. |

**The supplied files are light-background artwork:** a 700 × 260 canvas filled white, the mark in navy
`#0F172A` (the same colour as the dashboard background) with one indigo stroke. Shown raw on the dark UI,
the navy disappears. So the dashboard **never edits the files**; `BrandLogo`
(`web/src/components/brand/brand-logo.tsx`) crops the file to the mark with CSS and the file's own white canvas
becomes a small light brand tile (icon: crop box 298,78 104×104; wordmark: 156,60 388×112).

Rules:
- Do not recolour, invert, stretch, add effects to, or redraw the logo. Do not place it on the accent colour.
- Keep at least the built-in tile padding around the mark; minimum icon size 24 px.
- The product name next to the icon in the sidebar is plain text ("HookRelay", Geist Sans 600), not a recreated logo.
- **To use a dark-background variant later:** add it to `/logo` and `web/public/brand/`, then point the `src`
  and crop box in `BrandLogo` at it. Nothing else changes.
- The favicon uses `logo-icon.svg` as is; because of its wide white canvas the browser shows it small. A square,
  tightly cropped icon file would fix that.

---

## 6. Layout

```
┌─────────────┬──────────────────────────────────────────────┐
│ ▣ HookRelay │  Page title                      [actions]   │  header: title + one-line description
│             │  description                                 │
│ Overview    ├──────────────────────────────────────────────┤
│ Events      │  [filters ……………………………………………………]            │  filters directly above the data
│ Deliveries  │  ┌──────────────────────────────────────────┐ │
│ Endpoints   │  │ table / cards                            │ │
│ ─────────── │  └──────────────────────────────────────────┘ │
│ Settings    │  ← Newer                           Older →   │  cursor pagination
│             │                                              │
│ ● API ok    │                                              │
│ Project     │                                              │
└─────────────┴──────────────────────────────────────────────┘
```

- **Sidebar** 240 px, background colour, right border. Nav items `h-8 rounded-md text-sm`; active item:
  `bg-surface text-foreground` with a 2 px indigo indicator on the left. Icons 16 px lucide, muted unless active.
- **Context area** at the bottom of the sidebar: API connection status (live dot from `/readyz`) and the optional
  project label. Sign-out lives in Settings.
- **Mobile (< 768 px):** sidebar collapses into a top bar with the icon logo and a menu button that opens the
  nav in a `Sheet`.
- **Content** max width `max-w-7xl`, left aligned under the header. Detail pages use a two-column grid on
  `lg` (main + 320 px metadata column), single column below.
- **Page header** (`PageHeader`): title, optional description, optional actions on the right, optional
  breadcrumb ("Deliveries / 5f1ef97d…") on detail pages.

---

## 7. Components

Foundation: **shadcn/ui** (`base-nova` style, Base UI primitives), the only component library. Adjusted from the
defaults: cards and tables use the 1 px border and `rounded-lg`, table headers are 12 px muted, tooltips use the
elevated surface, and modal overlays are a plain 60 % dim (no backdrop blur). Components are
owned source in `web/src/components/ui/` and themed via the CSS variables above. 21st.dev's registry now
requires an authenticated account; its shadcn components are the same source as these. Before adding a
component from anywhere: check `components/ui/` first, adapt it to these tokens, and don't add a second
library for something shadcn already covers.

| Component | Where | Notes |
|---|---|---|
| `Button` | everywhere | `default` (indigo) for the one primary action per view; `outline` for secondary; `ghost` for toolbar/icon; `destructive` for delete. Sizes `sm`/`default`. |
| `Card` | stats, detail panels | Surface colour, 1 px border, no shadow. |
| `Table` | lists | Header `text-xs text-muted-foreground`, rows `hover:bg-elevated/50`, whole row clickable via a link in the first cell. |
| `StatusBadge` | lists, details | Dot + label from `lib/status.ts`. |
| `Mono` / `CopyButton` | IDs, URLs, secrets | Shortened ID, tooltip with full value, copy to clipboard. |
| `Dialog` | create/edit endpoint, reveal secret | Max width `sm:max-w-lg`. |
| `AlertDialog` | delete endpoint, manual retry, disable endpoint | States the consequence in one sentence; destructive confirm button. |
| `Tabs` | payload Raw / Formatted | |
| `Skeleton` | `loading.tsx` per route | Mirrors the final layout so nothing jumps. |
| `EmptyState` / `ErrorState` | lists, detail pages | Icon, one-line explanation, one action. Error state offers "Try again". |
| `Sonner` toasts | after mutations | Success: short past tense ("Endpoint created"). Error: the API's message. Bottom right. |
| Charts (Recharts) | Overview | See §8. |
| `JsonViewer` | event payloads | Raw (exact bytes) and Formatted (syntax-highlighted) tabs; rendered as React text nodes, never as HTML. |

### Interaction and motion

- Transitions: colour/opacity only, 150 ms. No layout animation, no parallax, no animated counters.
  `prefers-reduced-motion` disables transitions globally.
- Focus: every interactive element shows the 2 px indigo ring (`focus-visible:ring-ring/50`). Never remove outlines.
- Destructive or state-changing actions (delete, disable, retry, reveal secret) always confirm first.
- After a mutation: toast, then refresh the affected data with `router.refresh()` from the calling component.
  (Server actions don't call `refresh()` from `next/cache`; see `web/README.md`.)
- Polling: `AutoRefresh` refreshes server data on an interval (Overview 15 s, lists 10 s, details 5 s), never
  overlapping, paused while the tab is hidden, immediate refresh when it becomes visible again.

---

## 8. Data display

| Value | Format | Example |
|---|---|---|
| Timestamp in tables | relative + absolute tooltip, mono | `3m ago` → `2026-11-28 16:38:54 UTC` |
| Timestamp in details | absolute UTC, mono | `2026-11-28 16:38:54.702 UTC` |
| Duration | ms below 1 s, else s with 2 decimals | `126 ms`, `10.00 s` |
| Rate | percent, 1 decimal | `98.9%` |
| Count | thousands separators, tabular | `12,480` |
| Missing / null | em dash, muted | `—` |
| HTTP status | mono, coloured by class (2xx succeeded, 4xx/5xx failed) | `503` |
| URL | mono, truncated in the middle in tables, full in details | |

**JSON** (payload viewer): keys `text-brand-text`, strings `text-status-succeeded`, numbers `text-status-waiting`,
`true`/`false`/`null` `text-status-active`, punctuation muted. Formatting re-indents the original tokens, so every
literal is shown exactly as received; above 20,000 tokens the formatted view is plain text.

**Charts** (Recharts, Overview only): bars, not pies; one series colour per meaning (status colours for
status breakdown; indigo for successful-attempt latency, red for failed-attempt latency). Grid lines
`#334155` at 50 % opacity, axis labels 12 px muted, tooltips on the elevated surface. Show the exact numbers
next to or under every chart; a chart never replaces the figure.

---

## 9. Security-related UI rules

- The browser never receives the HookRelay API key; all API calls are server-side (`lib/api/client.ts`, `server-only`).
- Signing secrets are shown only after an explicit "Reveal" click (confirmed), kept in component state only,
  cleared when the dialog closes and auto-hidden after 60 s. Never in URLs, `localStorage` or logs.
- Event payloads and response bodies are untrusted: rendered as text (React escapes), never via
  `dangerouslySetInnerHTML`, never as links.
- Copy buttons copy exactly the displayed value; nothing sensitive is pre-selected.

---

## 10. Checklist for a new screen

- [ ] Uses `PageHeader`, cards/tables from `components/ui`, no new colours.
- [ ] Status via `StatusBadge`; numbers `tabular`; IDs/timestamps `font-mono`.
- [ ] `loading.tsx` skeleton, empty state and error state with retry.
- [ ] Works at 375 px wide.
- [ ] Keyboard reachable, visible focus, every icon-only button has an `aria-label`.
- [ ] Data comes from the server-side API client; no secrets in client components.
