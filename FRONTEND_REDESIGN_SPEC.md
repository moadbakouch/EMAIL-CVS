# Frontend Redesign Spec — Staffing Intelligence OS

> Companion to `ai_consulting_staffing_intelligence_brainstorm.md`.
> Scope: frontend only. Backend contract is sketched at the end as "expected API surface" but its implementation is out of scope for this doc.

---

## 0. Why this redesign

The current UI is a candidate table with sidebar filters + a detail pane — essentially a glorified PDF browser. The product vision is an **AI-native staffing operating system**: a command center where a recruiter answers *"who can I propose to this client right now?"* in under 5 seconds.

Three principles drive every decision below:

| # | Principle | Meaning in UI |
|---|---|---|
| 1 | **Decision speed over completeness** | Show the answer first (cards, summaries, match reasoning). PDFs/raw JSON are evidence, not the headline. |
| 2 | **Workflow > storage** | The app is organized around staffing *states* (new → shortlisted → assigned), not folders or upload dates. |
| 3 | **Proactive, not reactive** | The home screen surfaces insights and matches without the user asking. Nothing is a blank query box. |

Inspiration target: **Superhuman speed + Linear simplicity + Ashby workflows**.

---

## 1. Tech Stack (frontend)

**Keep:**
- React 18 + TypeScript
- Vite
- Tailwind CSS
- Zustand (state)
- Radix UI primitives
- Tauri shell (for now — can be ported to Next.js later without redesigning UI)

**Add:**
- **shadcn/ui** — component primitives layered over Radix (Button, Dialog, Command, Tooltip, Sheet, Tabs, DropdownMenu)
- **TanStack Router** — type-safe routing with nested layouts (replaces flat single-view app)
- **TanStack Query** — server state cache, mutation, optimistic updates
- **cmdk** — command palette (⌘K) for navigation + actions
- **framer-motion** — micro-animations (only where it adds clarity, not decoration)
- **react-pdf** (already in use) — PDF viewer with custom highlight overlay layer
- **lucide-react** (already in use) — icons
- **date-fns** — date formatting in timelines
- **react-hotkeys-hook** — keyboard-first navigation
- **fuse.js** — client-side fuzzy filter for tags/skills

**Remove:**
- The single `App.tsx` three-column layout — replaced by router with multiple route layouts.
- The current `useCandidateStore` mega-store — split into server-cache (TanStack Query) + UI-only state (Zustand).

---

## 2. Information Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│  ⌘K  │  Dashboard  Pipeline  Search  Collections  Proposals  ⚙   👤 │
├─────────────────────────────────────────────────────────────────────┤
│                                                                     │
│                        Route content                                │
│                                                                     │
└─────────────────────────────────────────────────────────────────────┘
```

### Top-level routes

| Path | Page | Purpose |
|---|---|---|
| `/` | **Dashboard** | KPI cards, AI insights feed, recent activity |
| `/pipeline` | **Pipeline / Inbox** | Kanban of consultants by stage (New, Reviewed, Shortlisted, Interview, Assigned, Rejected) |
| `/search` | **Semantic Search** | Natural-language search + filters + result cards |
| `/c/:id` | **Consultant Profile** | Full profile with split view, timeline, communications |
| `/collections` | **Smart Collections** | Curated playlists (Top AI Consultants, Available This Month…) |
| `/collections/:id` | **Collection Detail** | List of consultants in a collection |
| `/missions` | **Missions** | Active client missions + matched consultants |
| `/missions/:id` | **Mission Detail** | Mission brief + Proposal Team Generator |
| `/settings` | **Settings** | Gmail OAuth, Gemini key, team, preferences |

### Global UI elements

- **Top navbar** — minimal, always visible. Logo, primary nav, ⌘K trigger, settings, user avatar.
- **Command palette (⌘K)** — global. Jump to consultant, run search, change pipeline stage, open mission, toggle theme.
- **Toast layer** — Sonner-style toasts for async actions (e.g., "Moved to Shortlisted • Undo").
- **Right-side detail drawer** — Sheet that slides in over any list to preview a consultant without losing context.

---

## 3. Page-by-page specs

### 3.1 Dashboard — `/`

**Goal:** answer "what should I do today?" in one glance.

```
┌─────────────────────────────────────────────────────────────────────┐
│  Good morning, Sarah. 4 new CVs, 2 hot matches, 1 urgent follow-up.│
└─────────────────────────────────────────────────────────────────────┘
┌─────────┬─────────┬─────────┬─────────┬─────────┬─────────┐
│ New CVs │  Top    │ Urgent  │ Avail.  │ Propose-│ Duplica-│
│ today   │ Matches │ Follow- │ Consul- │ ready   │ tes     │
│   4     │   12    │ Ups  3  │ tants 87│  31     │   2     │
└─────────┴─────────┴─────────┴─────────┴─────────┴─────────┘

AI INSIGHTS  ▸ see all
┌─────────────────────────────────────────────────────────────────────┐
│ ✨ 12 banking consultants detected this week — review batch        │
│ ⚡ 3 consultants match BOA Core Banking brief — open mission       │
│ 💡 2 overlooked profiles strongly match current GenAI demand       │
│ 📈 GenAI consultant inflow up 40% vs last month                    │
└─────────────────────────────────────────────────────────────────────┘

RECENT ACTIVITY                       TOP MATCHES (live)
┌─────────────────────────────┐  ┌──────────────────────────────┐
│ Mohamed A. → Shortlisted    │  │ Mohamed A.  • 94% • BOA      │
│ Karim B. assigned → Mission │  │ Karim B.    • 91% • SocGen   │
│ Sarah noted on Yann …       │  │ Yann L.     • 88% • BNP      │
└─────────────────────────────┘  └──────────────────────────────┘
```

**Components used:**
- `KpiCard` — number, label, trend arrow, click → filtered view.
- `InsightCard` — emoji + headline + CTA link, dismissable.
- `ActivityRow` — actor, action, target, timestamp.
- `MatchRow` — consultant avatar, name, match %, mission tag.

**Interactions:**
- KPI cards are links (clicking "New CVs today" jumps to Pipeline filtered to New + today).
- Insights have inline actions (e.g., "Review batch" opens filtered search).
- Top Matches updates in real-time as ingestion adds new candidates (TanStack Query polling or SSE).

---

### 3.2 Pipeline — `/pipeline`

**Goal:** workflow-first triage. Replaces the current table-only view.

```
PIPELINE                        Filter: [All ▾] [Last 7d ▾]    + New Card
┌──────────┬──────────┬──────────┬──────────┬──────────┬──────────┐
│ NEW (12) │REVIEW (4)│SHORT (8) │INTERV (3)│ASSIGN(11)│REJECT(7) │
├──────────┼──────────┼──────────┼──────────┼──────────┼──────────┤
│ ┌──────┐ │ ┌──────┐ │ ┌──────┐ │ ┌──────┐ │ ┌──────┐ │ ┌──────┐ │
│ │M.Amine│ │ │K.Ben │ │ │Y.Lec │ │ │A.Naf │ │ │L.Mou │ │ │ ...  │ │
│ │Lead DA│ │ │PM Bnk│ │ │Archt │ │ │AI Ld │ │ │PMO   │ │ │      │ │
│ │94% BOA│ │ │88%   │ │ │91%   │ │ │      │ │ │BNP   │ │ │      │ │
│ └──────┘ │ └──────┘ │ └──────┘ │ └──────┘ │ └──────┘ │ └──────┘ │
│   ...    │   ...    │   ...    │   ...    │   ...    │   ...    │
└──────────┴──────────┴──────────┴──────────┴──────────┴──────────┘
```

**Mechanics:**
- **Drag-and-drop between columns** to change stage (uses `@dnd-kit/core`). Optimistic update; toast with undo.
- **Card click** → opens consultant profile in a right-side `Sheet` (does not navigate away). Cmd-click opens full page.
- **Column header** shows count + filter chips ("Banking only", "Available now").
- **Empty columns** show a hint ("Drag candidates here to shortlist").
- **Keyboard:** `J/K` to move card focus down/up, `→/←` to move stage, `Enter` to open profile.

**Component:** `PipelineColumn`, `ConsultantCard` (compact variant).

---

### 3.3 Semantic Search — `/search`

**Goal:** natural-language staffing query → ranked consultant cards with match reasoning.

```
┌────────────────────────────────────────────────────────────────┐
│ 🔍 Find senior banking PM with Core Banking + Agile + APIs    │
└────────────────────────────────────────────────────────────────┘
Suggestions:  [Available now]  [French speaking]  [BNP alumni]

FILTERS (collapsed sidebar)
┌──────────────┐  RESULTS  64 matches  ·  Sort: Relevance ▾
│ Domain       │  ┌───────────────────────────────────────────┐
│  ☑ Banking   │  │ Mohamed Amine          [Match ▸ 94%]     │
│  ☑ Insurance │  │ Lead Data Architect · 18y · Banking      │
│              │  │ Spark · Kafka · Azure · Power BI         │
│ Tech         │  │ ✓ 15y banking  ✓ Core Banking transform  │
│  ☑ Azure     │  │ ✓ Agile gov   – Limited cloud exposure   │
│  ☑ Spark     │  │ [Shortlist] [Compare] [Open ▸]           │
│ Seniority    │  └───────────────────────────────────────────┘
│  ◉ Lead+     │  ┌───────────────────────────────────────────┐
│ Operational  │  │ Karim Bensaad           [Match ▸ 91%]    │
│  Avail ▸ Now │  │ ...                                       │
└──────────────┘  └───────────────────────────────────────────┘
```

**Search input:**
- Single big input. Hitting Enter runs search. Empty state shows recent queries + suggested smart prompts.
- "Suggestions" chips below input are inferred refinements from the AI.
- Supports operators (`industry:banking seniority:>=lead`) but invisible by default — autocompletion suggests them.

**Result cards:**
- Always show the **match reasoning inline** (3–5 bullet points with `+` for evidence, `–` for gaps). Transparency is non-negotiable.
- Match score is a sub-button: hover/click reveals the full weighted breakdown.
- Quick actions live on the card: Shortlist · Compare · Open · Send to client · Generate proposal.
- Right-clicking a card opens a context menu with bulk actions.

**Filter sidebar:**
- Collapsible by default on `<lg` breakpoints.
- Four sections: Business Domain · Technical Stack · Role Type · Seniority · Operational (availability, rate, location, language, notice period).
- Tag chips with counts. Multi-select with "OR within section, AND across sections."
- Saved filter sets via "Save as collection" button at the top.

**Component:** `SearchBar`, `ResultCard`, `MatchExplain`, `FilterSection`.

---

### 3.4 Consultant Profile — `/c/:id`

**Goal:** show the AI's interpretation FIRST, the raw CV second. This is the most important page in the product.

```
┌────────────────────────────────────────────────────────────────────┐
│ ← Back     Mohamed Amine · Lead Data Architect      [Shortlist▾]  │
└────────────────────────────────────────────────────────────────────┘
┌─────────────────────────────────┬──────────────────────────────────┐
│  AI EXECUTIVE SUMMARY            │                                  │
│  Senior Data Architect with 18y  │                                  │
│  in banking, insurance, and      │      [ PDF page 1 ]              │
│  enterprise transformation.      │      synced with left            │
│  Strong in Azure, Spark, Kafka.. │                                  │
│                                  │                                  │
│  Strengths · Gaps · Seniority    │                                  │
│  Industries · Leadership · ...   │                                  │
│  ─────────────────────────────── │                                  │
│  ▾ EXPERTISE                     │                                  │
│  Core Banking · AMOA · Data Gov  │                                  │
│  Cloud · GenAI · API · PMO       │                                  │
│  ─────────────────────────────── │                                  │
│  ▾ SKILLS  (47)                  │                                  │
│  [scrollable tag cloud]          │                                  │
│  ─────────────────────────────── │                                  │
│  ▾ WORK HISTORY (timeline)       │                                  │
│  2024 · Tech Lead @ BNP …        │                                  │
│  2021 · Senior Eng @ Capgemini   │                                  │
└─────────────────────────────────┴──────────────────────────────────┘
[Tabs:  Overview  ·  Match Reasoning  ·  Timeline  ·  Communications  ·  Notes ]
```

**Critical interactions:**

1. **Click-to-highlight CV traceability.**
   Clicking any extracted item (skill, expertise tag, work entry) scrolls the right-side PDF to the matching section and draws a translucent yellow overlay on that span.
   - Requires backend to return character offsets per extracted field (out of scope for this doc, but listed in API contract).
   - Falls back to keyword search-and-highlight if offsets are missing.

2. **Tabs above the split view:**
   - **Overview** — default split view.
   - **Match Reasoning** — when arrived from a search/mission, show why this consultant matched; full weighted breakdown.
   - **Timeline** — chronological staffing history (presented to clients, interviews, assignments).
   - **Communications** — email thread from Gmail integration; AI-generated reply drafts; "Send" button.
   - **Notes** — team comments with @mentions.

3. **Action menu (top right):**
   - Move to pipeline stage
   - Add to collection
   - Generate proposal blurb (copy to clipboard)
   - Find similar (opens search prefilled with this consultant as anchor)
   - Export profile PDF
   - Mark as duplicate / merge

**Components:** `AISummaryCard`, `ExpertiseTagCloud`, `WorkTimeline`, `PdfHighlightViewer`, `MatchBreakdown`, `EmailThread`, `NoteFeed`.

---

### 3.5 Smart Collections — `/collections`

**Goal:** Spotify-playlists-for-staffing.

```
COLLECTIONS                              + New Collection
┌────────────────┬────────────────┬────────────────┐
│ Top AI         │ Core Banking   │ Available This │
│ Consultants    │ Experts        │ Month          │
│ 23 consultants │ 41 consultants │ 87 consultants │
│ ──────────     │ ──────────     │ ──────────     │
│ Auto-updated   │ Manual         │ Auto-updated   │
└────────────────┴────────────────┴────────────────┘
```

**Two collection types:**
- **Smart** — defined by a saved filter (semantic query + structured filters). Updates as new CVs arrive.
- **Manual** — explicitly curated list (drag consultants in/out).

**Detail page** (`/collections/:id`) is a list view very similar to search results, with a header showing the collection's filter rule (editable for smart, read-only consultant list for manual).

**Components:** `CollectionCard`, `CollectionRuleEditor`.

---

### 3.6 Missions & Proposal Generator — `/missions/:id`

**Goal:** This is the killer feature — input a mission brief, get a recommended team.

```
┌────────────────────────────────────────────────────────────────────┐
│ BOA · Core Banking Modernization + AI Roadmap                      │
│ Status: Proposal due Mar 12 · Budget: €€€ · Duration: 8 months    │
└────────────────────────────────────────────────────────────────────┘

MISSION BRIEF (editable)
┌────────────────────────────────────────────────────────────────────┐
│ Lead modernization of legacy core banking with cloud + AI roadmap. │
│ Required: Core Banking, AMOA, Azure, AI strategy, French.          │
└────────────────────────────────────────────────────────────────────┘

[ Generate Recommended Team ▸ ]

RECOMMENDED TEAM (AI-generated)
┌────────────────────┬────────────────────┬────────────────────┐
│ Core Banking Lead  │ Data Architect     │ AI Transformation  │
│ Mohamed Amine 94%  │ Karim Bensaad 91%  │ Yann Lecomte 88%   │
│ + 18y banking      │ + Azure + Spark    │ + GenAI + strategy │
│ + AMOA proven      │ + Core platforms   │ + Speaks French    │
│ – Limited cloud    │ – No AI exposure   │ – Junior in PMO    │
│ [Swap ▾]           │ [Swap ▾]           │ [Swap ▾]           │
└────────────────────┴────────────────────┴────────────────────┘
┌────────────────────┐
│ PMO Consultant     │
│ Lina Mourad 86%    │
│ + 10y bank PMO     │
│ [Swap ▾]           │
└────────────────────┘

RATIONALE
┌────────────────────────────────────────────────────────────────────┐
│ This team blends 36y of banking expertise across architecture,    │
│ data, and AI. Coverage gaps: limited cloud-native exposure (Amine)│
│ — mitigated by Bensaad's Azure depth.                              │
└────────────────────────────────────────────────────────────────────┘

[ Copy Proposal Summary ]  [ Export PDF ]  [ Send to Client ]
```

**Mechanics:**
- "Generate Team" calls AI with the brief + the candidate pool. Returns 3–5 roles with one primary candidate each + 3 alternates per role.
- Each role card has a `Swap ▾` button that opens a popover with alternates, ranked.
- The "Rationale" block explains coverage and gaps in plain language.
- Generated proposal summary is in a copy-paste-ready format (markdown) for inclusion in client emails.

**Components:** `MissionHeader`, `TeamRoleCard`, `SwapPopover`, `RationaleBlock`.

---

### 3.7 Settings — `/settings`

Tabs:
1. **Account** — name, avatar, team membership
2. **AI** — Gemini API key (already implemented), provider selection
3. **Email Source** — Gmail OAuth connect button (already implemented), Outlook future
4. **Workspace** — team members, roles, invite link
5. **Preferences** — keyboard shortcuts, theme, density (compact/comfortable)

Existing `SettingsPanel.tsx` becomes one tab in this page rather than a modal.

---

## 4. Reusable component inventory

Grouped by domain. Naming uses PascalCase. All accept `className` + Radix-style `asChild` where applicable.

### 4.1 Consultant primitives
| Component | Purpose |
|---|---|
| `ConsultantAvatar` | Circle with initials / photo, hover-card with summary |
| `ConsultantCard` | Compact card (pipeline, search results); variants: `compact`, `expanded`, `mini` |
| `MatchScoreBadge` | Pill showing % with hover-popover for breakdown |
| `MatchExplain` | `+ evidence` / `– gap` list |
| `ExpertiseTag` | Clickable tag chip, supports `selected`, `dimmed` states |
| `SkillCloud` | Wrapping tag list with overflow `+N more` |
| `AvailabilityChip` | Status: Available · Booked until · Notice X weeks |

### 4.2 Layout & navigation
| Component | Purpose |
|---|---|
| `AppShell` | Top nav + content slot |
| `Sidebar` | Collapsible nav for filter panels |
| `Sheet` (shadcn) | Right-side slide-in for previews |
| `CommandPalette` | ⌘K modal |
| `PageHeader` | Title + breadcrumb + action slot |

### 4.3 Feedback & input
| Component | Purpose |
|---|---|
| `Toast` (Sonner) | Non-blocking notifications with undo |
| `SearchInput` | Big natural-language input with suggestion chips below |
| `FilterSection` | Collapsible filter group |
| `EmptyState` | Centered illustration + headline + CTA |
| `LoadingShimmer` | Card-shaped skeleton |

### 4.4 Data display
| Component | Purpose |
|---|---|
| `KpiCard` | Big number + label + trend |
| `InsightCard` | Insight banner with dismiss + CTA |
| `WorkTimeline` | Vertical timeline of work history |
| `StaffingTimeline` | Horizontal timeline of staffing events |
| `PdfHighlightViewer` | react-pdf wrapper with overlay highlights |
| `EmailThread` | Gmail-style thread display |

### 4.5 Workflow
| Component | Purpose |
|---|---|
| `PipelineBoard` | Kanban container |
| `PipelineColumn` | Single stage |
| `TeamRoleCard` | Proposal team role |
| `CollectionCard` | Smart/manual collection tile |

---

## 5. Design system

### 5.1 Tokens

Extend the existing Tailwind theme. Add semantic tokens, not hex values.

```ts
// tailwind.config.ts (additions)
colors: {
  surface: { DEFAULT: '#fff', subtle: '#f9fafb', sunken: '#f3f4f6' },
  line:    { DEFAULT: '#e5e7eb', strong: '#d1d5db' },
  ink:     { DEFAULT: '#111827', muted: '#6b7280', subtle: '#9ca3af' },
  brand:   { 50: '#eff6ff', 600: '#2563eb', 700: '#1d4ed8', 900: '#1e3a8a' },
  match:   { high: '#16a34a', mid: '#ca8a04', low: '#dc2626' },
  stage:   {
    new: '#3b82f6', reviewed: '#a855f7', shortlisted: '#10b981',
    interview: '#f59e0b', assigned: '#16a34a', rejected: '#737373',
  },
}
```

### 5.2 Typography

- **Font:** Inter (variable, already common in Tailwind). Mono: JetBrains Mono for code-ish data (UUIDs, IDs).
- **Scale:** 12 / 13 / 14 (default) / 16 / 18 / 20 / 24 / 30. No `text-xs` body — minimum 13.
- **Headings:** 600 weight. Body: 400. Emphasis: 500.

### 5.3 Density modes

User-toggleable in Settings:
- **Comfortable** (default): 14px base, 12px row gaps
- **Compact**: 13px base, 8px row gaps, no card padding > 12px

### 5.4 Motion

- Page transitions: none. Routes swap instantly.
- Sheet/Dialog: 150ms ease-out.
- Pipeline drag: spring (`damping: 25, stiffness: 300`).
- Highlight pulse on PDF (when click-to-highlight): 600ms yellow fade.

### 5.5 Empty states

Every list must have an empty state. Pattern:
```
[ icon 64px ]
"No consultants in this stage yet"
"Drag candidates here, or shortlist from search."
[ Open Search ▸ ]
```

---

## 6. State architecture

### 6.1 Server state — TanStack Query

All backend data is owned by TanStack Query. Hooks:
- `useConsultants(filters)`
- `useConsultant(id)`
- `useSimilarConsultants(id)`
- `useStageMove(id, stage)` (mutation, optimistic)
- `useGenerateTeam(missionId)`
- `useMissions()`
- `useCollections()`
- `useDashboardInsights()`
- `useStatus()` (polling 2s, as today)

Cache invalidation keys are stable, e.g. `['consultants', filters]`, `['consultant', id]`.

### 6.2 UI state — Zustand

Three slim stores, each ~30 lines:

```ts
// useUiStore       — sheet open state, command palette open, density
// useFilterStore   — current search query, active filters (URL-synced)
// useSelectionStore — multi-select state for bulk actions
```

The current monolithic `useCandidateStore` is deleted.

### 6.3 URL state

- Search query and filters live in URL search params (`/search?q=...&domain=banking,insurance`).
- Pipeline filter chips also URL-synced.
- This enables shareable links and back-button correctness.

---

## 7. Keyboard-first navigation

| Key | Action |
|---|---|
| `⌘K` | Command palette |
| `/` | Focus search |
| `G then D / P / S / C / M` | Go to Dashboard / Pipeline / Search / Collections / Missions |
| `J / K` | Move list focus down / up |
| `← / →` | Move pipeline card stage |
| `Enter` | Open focused item |
| `⌘Enter` | Open in new sheet (preview) |
| `S` | Shortlist current |
| `R` | Reject current |
| `?` | Show keyboard shortcuts cheatsheet |

---

## 8. Accessibility (non-negotiable)

- All interactive elements reachable via keyboard.
- Focus rings always visible (not removed by `outline-none` alone — pair with `focus-visible:ring`).
- Color is never the only signal (match score uses badge + number + color).
- Drag-and-drop has keyboard equivalents (the `← →` shortcuts above).
- Sheets / modals trap focus and return it on close.
- Screen-reader labels on all icon-only buttons.

---

## 9. Expected backend API surface (frontend contract)

This is what the UI assumes exists. **Out of scope for implementation in this spec**, but listed so backend planning can follow.

### Already implemented
- `GET /api/candidates` (with filters)
- `GET /api/candidates/:id`
- `GET /api/candidates/:id/similar`
- `GET /api/documents/:filename`
- `GET /api/status`
- `POST /api/index`
- `GET|POST /api/settings`
- OAuth endpoints from earlier work

### New endpoints needed
| Endpoint | Purpose |
|---|---|
| `GET /api/dashboard` | KPI counts + insights feed |
| `PATCH /api/candidates/:id/stage` | Move pipeline stage |
| `POST /api/search` | Semantic + structured query, returns ranked results with `match_reasoning[]` |
| `GET /api/candidates/:id/match-explain?mission_id=...` | Reasoning for a specific mission |
| `GET /api/candidates/:id/timeline` | Staffing events |
| `GET /api/candidates/:id/emails` | Gmail thread for this consultant |
| `POST /api/candidates/:id/emails/draft` | AI-generated reply |
| `GET\|POST /api/notes` | Team notes |
| `GET\|POST /api/collections` | Smart + manual collections |
| `GET\|POST /api/missions` | Missions CRUD |
| `POST /api/missions/:id/generate-team` | Proposal team generator |
| `GET /api/candidates/:id/highlights` | Character offsets per extracted field for click-to-highlight |

---

## 10. Migration plan (incremental, not a big-bang rewrite)

Ship the redesign in **6 vertical slices**, each releasable. The app must remain usable after every slice.

| Slice | Scope | Why this order |
|---|---|---|
| **1. Foundation** | Add TanStack Router + Query, shadcn/ui, command palette shell, new AppShell, refactor `useCandidateStore` into smaller stores. Existing table view becomes one route (`/search`). | Without router + query, every other slice is fighting the architecture. |
| **2. Consultant Profile redesign** | New profile page with AI summary on top, split view, click-to-highlight (with fallback). Replaces the current detail panel. | Biggest single UX win. Backend already has most data. |
| **3. Search redesign** | Semantic search bar, result cards with match reasoning, new filter sidebar. Old table archived as a `?view=table` option. | Unlocks "decision speed" principle. |
| **4. Pipeline** | New `/pipeline` route with kanban + drag-drop. Adds `stage` field on consultant (backend dependency — defer until backend lands). | Workflow > storage. |
| **5. Dashboard + Collections** | Home page with KPIs + insights. Collections page. | Proactive surface. Builds on what's already searchable. |
| **6. Missions + Proposal Generator** | Missions list + proposal team generator. Largest backend dependency. | Most ambitious feature — best done last when patterns are settled. |

---

## 11. Out of scope for this document

- Backend implementation
- Mobile / responsive below `md` breakpoint (desktop-first per current Tauri positioning)
- i18n (English-only first ship)
- Real-time multiplayer presence
- Theme switching (dark mode comes in a later slice)

---

## 12. Decisions (confirmed with user)

| # | Decision | Implication |
|---|---|---|
| 1 | **Stays on Tauri** (Mac app) | No Next.js migration. Keep current Vite + React + Tauri shell. |
| 2 | **Start with Consultant Profile redesign** (skip Foundation slice) | Defer TanStack Router. Use **state-based view switching** (`viewMode: 'list' \| 'profile'` in store) until later slices need real URLs. |
| 3 | **Single-user product** | Drop Notes / Communications / @mentions / Comments. Profile tabs reduced to: **Overview · Work History**. |
| 4 | **No brand identity yet** | Use neutral defaults (slate/zinc + a single blue accent). Skip dark mode for now. |

### Adjustments to the plan based on these decisions

- Slice 1 (Foundation) is **deferred** — router and TanStack Query come later. Existing Zustand store stays for now.
- Slice 2 (Consultant Profile) is **next**. AI Executive Summary will be **templated client-side** for now (composed from existing extracted data); upgrading to true LLM-generated summary is a backend follow-up.
- Click-to-highlight on PDF uses **client-side keyword search** in react-pdf's text layer (no backend offset data yet — that's a backend follow-up).
- Profile renders **full-width**, replacing the list view when a consultant is selected. "Back" returns to the list. No routing library required.
