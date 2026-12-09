# BracketBounty — Architecture, Information Architecture, and Change History

**Reviewed:** December 9, 2026  
**Audience:** developers, product owners, commissioners, administrators, and collaborators taking over the project.  
**Scope:** the current repository, read-only inspection of the connected Lovable Cloud database, and the recorded project conversation. This is a documentation deliverable; no application behavior or database records were changed for this review.

> Read this as an implementation map, not a guarantee that every intended feature is fully enforced. Sections explicitly distinguish current code, product intent, historical repairs, and unresolved gaps. Database structure and selected security definitions were checked; production user journeys, deployed function parity, and the current contents of individual pools were not retested.

## Contents

1. [Executive summary](#1-executive-summary)
2. [System boundaries and technology](#2-system-boundaries-and-technology)
3. [Information architecture](#3-information-architecture)
4. [Repository and code ownership map](#4-repository-and-code-ownership-map)
5. [Competition configuration](#5-competition-configuration)
6. [Data model](#6-data-model)
7. [Identity, authorization, and privacy](#7-identity-authorization-and-privacy)
8. [Frontend data and rendering architecture](#8-frontend-data-and-rendering-architecture)
9. [Pool creation, joining, and activation](#9-pool-creation-joining-and-activation)
10. [Events, odds, and matchup bridging](#10-events-odds-and-matchup-bridging)
11. [Resolution and ownership](#11-resolution-and-ownership)
12. [Kentucky Derby field events](#12-kentucky-derby-field-events)
13. [Backend function reference](#13-backend-function-reference)
14. [Administration and operational workflows](#14-administration-and-operational-workflows)
15. [Design system](#15-design-system)
16. [Setup, environments, and releases](#16-setup-environments-and-releases)
17. [What changed](#17-what-changed)
18. [Verified gaps and recommended next work](#18-verified-gaps-and-recommended-next-work)
19. [Testing and troubleshooting](#19-testing-and-troubleshooting)
20. [Extension guide and handoff checklist](#20-extension-guide-and-handoff-checklist)

## 1. Executive summary

BracketBounty manages private sports pools. Members receive teams or horses, follow their ownership through a competition, and view results. It does **not** process payments, hold funds, or execute real-money transactions. Buy-in amounts, payout notes, and Venmo information are coordination metadata, not a payment integration.

There are two related experiences:

- **Bracket competitions:** head-to-head games or series, rounds, event results, point spreads, and pool-specific matchups. Standard Mode follows the real-world winner. Capture Mode uses against-the-spread outcomes to decide who keeps control of the surviving team.
- **Field events:** the Kentucky Derby has horses rather than a head-to-head bracket. Horses are curated manually, a seed-ranked subset is randomly assigned to members, the others remain unowned in the field, and the commissioner declares the winning owned horse. The pool is winner-take-all.

The central architectural distinction is between a **shared event** and a **pool matchup**. One real-world event can belong to many pools. Each pool has its own participants, ownership, result, and history. Merely creating an event does not make it appear in a pool; it must be linked through `pool_matchups` to a valid `pool_rounds` row.

The application is a client-side React app with a hosted Lovable Cloud backend. Much of the behavior lives in page components and independent backend functions rather than a single shared domain engine. This makes the app straightforward to navigate but introduces duplicated rules and multi-step operations that are not atomic.

## 2. System boundaries and technology

### 2.1 High-level architecture

```text
Browser
  React pages + React Router
  AuthContext + local component state
  shadcn/Radix UI + Tailwind tokens
          |
          +-- Direct database access (subject to RLS)
          +-- Database RPCs (selected SECURITY DEFINER functions)
          +-- Hosted backend function calls
                          |
                     Lovable Cloud
                     Auth + PostgreSQL
                     Hosted Deno functions
                     Scheduled database jobs
                          |
                     The Odds API
                     Sports events and spreads
```

### 2.2 Technology inventory

| Layer | Implementation | Role |
|---|---|---|
| UI | React 18.3, TypeScript 5.8 | Client-side application and typed view models |
| Tooling | Vite 5.4, React SWC plugin | Development server and production bundling |
| Navigation | React Router 6.30 | Browser routes and access wrappers |
| Styling | Tailwind CSS 3.4, CSS variables | Semantic colors, fonts, layout and states |
| Controls | shadcn-style components, Radix primitives | Buttons, dialogs, drawers, menus, tabs, forms |
| Forms | React Hook Form, Zod, resolver package | Form state and validation |
| Query infrastructure | TanStack React Query 5 | Root query provider; major pages still use direct requests and local state |
| Backend | Lovable Cloud | Hosted auth, database, RPCs, functions |
| Backend runtime | Deno, remote ESM imports | Independent hosted function handlers |
| Sports integration | The Odds API v4 | Event and spread ingestion for supported sports |
| Animation | canvas-confetti, CSS animations | Assignment reveal and visual feedback |
| Tests | Vitest 3, jsdom, Testing Library setup | Existing test infrastructure |

Package versions are taken from `package.json` ranges, not a guarantee about every deployed dependency. The root package still uses the template name `vite_react_shadcn_ts` and version `0.0.0`; these are not a formal product release numbering system.

### 2.3 What is not part of this architecture

- No persistent custom Node/Python server in this repository.
- No payment processor or escrow system.
- No Derby odds or horse-ingestion integration in the implemented field-event path.
- No verified offline caching or installable PWA implementation: the product is described as mobile-first/PWA in project context, but no manifest/service-worker references were found in the inspected application files.
- No verified continuous live-score ingestion: the inspected `sync-odds` implementation fetches odds, not a scores endpoint.

## 3. Information architecture

### 3.1 Routes and access

The authoritative route table is `src/App.tsx`.

| Route | Page | Access and purpose |
|---|---|---|
| `/` | `Index` | Public landing page, product introduction and entry actions |
| `/demo` | `Demo` | Public seeded demonstration, not a user's live pool |
| `/auth` | `Auth` | Email magic-link sign-in and email-sent state |
| `/join` | `JoinPool` | Public invite-code lookup and member/guest joining |
| `/join/:code` | `JoinPool` | Share-link entry with the code supplied in the URL |
| `/create-pool` | `CreatePool` | Signed-in four-step pool creation wizard |
| `/my-pools` | `MyPools` | Signed-in user's pools |
| `/pool/:poolId` | `Pool` | Public-by-specific-link pool display; member/commissioner controls depend on identity |
| `/admin/rosters` | `admin/Rosters` | Signed-in route with a second admin-role check inside the page |
| Other paths | `NotFound` | Catch-all |

There is no separate `/admin` route in the route table. The administrative entry point is **https://bracketbounty.com/admin/rosters**. A header admin shortcut was offered in the conversation, but should not be treated as an implemented feature.

### 3.2 User navigation

```text
Home ------> Demo
  |
  +-------> Sign in ------> My Pools ------> Pool
  |                            |
  |                            +---------> Create Pool
  |
  +-------> Join link/code ------> Join as guest or member ------> Pool

Admin account ------> /admin/rosters
                          +-- Competition / season selection
                          +-- Teams / roster management
                          +-- Events management
                          +-- NCAA game-selection tooling
                          +-- Bulk cleanup
```

### 3.3 Pool page states

| State | Primary information | Main actions |
|---|---|---|
| `draft` | State supported in model; wizard normally creates `lobby` | Depends on available commissioner tools |
| `lobby` | Members, invite link/code, rules, readiness, matchup preview | Join, share, manage, sync games, start |
| `active`, bracket | Round tabs, matchup cards, current teams, lost teams, history | View rounds/history; commissioner management |
| `active`, Derby | All selected horses, owners, seed/post label, drawn/field counts | Commissioner declares an owned horse winner |
| `completed` | Final bracket/field information | Read results; management remains available to creator |
| Missing/unavailable | Pool-not-found message | Return home |

`lobby_full` is a derived UI badge, not a database status. The database remains `lobby` until activation.

### 3.4 Vocabulary and entity relationships

- **Competition:** a supported tournament/race category.
- **Season:** the roster edition, stored as text, such as `2026` or `2025-2026`.
- **Team:** reference metadata; Derby horses reuse this entity.
- **Roster:** the curated set of entries for a competition and season.
- **Pool:** a private group and its rules.
- **Member:** a pool-scoped person, not necessarily an authenticated account.
- **Ownership:** a current member-to-team assignment within one pool.
- **Event:** a shared real-world game or series.
- **Pool round:** a pool-scoped presentation stage.
- **Pool matchup:** an event's pool-specific participants and outcome.
- **Audit entry:** an action/history record, also used by some reversal tools.

## 4. Repository and code ownership map

```text
src/
  App.tsx                     Root providers and route table
  main.tsx                    React entry point
  index.css                   Theme variables and global styles
  pages/
    Index, Demo, Auth         Public entry experiences
    CreatePool, JoinPool      Acquisition and setup flows
    MyPools, Pool             Pool discovery and primary experience
    admin/Rosters.tsx         Admin role gate, seasons and admin tabs
  components/
    layout/Header.tsx         Shared navigation
    landing/                  Hero, features, footer
    pool/                     Setup, lobby, management, Derby field, reveal
    bracket/                  Rounds, matchups, ownership, rules, history
    admin/                    Rosters, events, NCAA selection
    ui/                       Reusable shadcn-style controls and avatars
  contexts/AuthContext.tsx    Session hydration, magic links, sign-out
  hooks/                      Guest claiming, toast and mobile helpers
  lib/
    competitions.ts           Competition catalog
    types.ts                  UI/domain-shaped interfaces
    allocation-utils.ts       Divisibility and allocation suggestions
    team-utils.ts             Normalization, school abbreviations, colors
    audit-utils.ts            Human-readable audit transformations
    avatar-colors.ts          Deterministic owner colors
    demo-data.ts              Seeded demo content
  integrations/supabase/      Generated Lovable Cloud client/types
  test/                       Test setup and example test
  assets/                     Product logo and landing screenshots
supabase/
  functions/<name>/index.ts   Hosted backend function implementations
  migrations/*.sql            Schema, policies, RPC changes, some data fixes
  config.toml                 Generated project/function configuration
```

The directory name `supabase` and its imports are the existing backend SDK/file convention; the connected service for this project is Lovable Cloud.

### 4.1 Key responsibility boundaries

| File/component | Responsibility |
|---|---|
| `CreatePool.tsx` | Validation, competition selection, initial pool/member insertion, review |
| `JoinPool.tsx` | Invite lookup, full-pool redirect, authenticated/guest join branches |
| `Pool.tsx` | Authenticated/public fetch orchestration, transformations, lobby/bracket/field selection |
| `ManagePoolDrawer.tsx` | Commissioner member tools, game sync, start, pool deletion |
| `FieldView.tsx` | Derby seed fetch, ownership display, field counts, declaration |
| `BracketView.tsx` | Default round selection, sorted matchups, ownership/history/rules panels |
| `MatchupCard.tsx` | Game/series presentation and participant representation |
| `EventsManager.tsx` | Event creation/editing, spreads, resolutions, bridging and reversal tools |
| `RosterEditor.tsx` | Entry curation and reference metadata editing |
| `NCAAGameSelector.tsx` | Curated selection from fetched NCAAB events |
| `start-pool` | Server-side activation and initial assignments |
| `sync-odds` | Event/line ingestion and automatic active-pool bridges |
| Resolution functions | Pool-specific result and ownership mutations |

There is no single shared client/server competition or resolution module. Frontend configs, backend round mappings, event-manager mappings, and resolution handlers must be kept aligned manually.

## 5. Competition configuration

### 5.1 Supported catalog

From `src/lib/competitions.ts`:

| Key | Format | Capture enabled | Catalog maximum players | Static season fallback | Odds sport key |
|---|---|---:|---:|---|---|
| `cfp` | `single_elimination` | Yes | 12 | `2025-2026` | `americanfootball_ncaaf` |
| `nfl_playoffs` | `single_elimination` | Yes | 14 | `2025-2026` | `americanfootball_nfl` |
| `nba_playoffs` | `series_bracket` | Yes | 16 | `2025-2026` | `basketball_nba` |
| `nhl_playoffs` | `series_bracket` | Yes | 16 | `2025-2026` | `icehockey_nhl` |
| `mlb_playoffs` | `series_bracket` | Yes | 12 | `2026` | `baseball_mlb` |
| `kentucky_derby` | `field_event` | No | 20 | `2026` | None |
| `march_madness` | `single_elimination` | Yes | 64 | `2025-2026` | `basketball_ncaab` |

These catalog limits are not identical to every form constraint. The wizard schema allows 2–128 players and 1–128 entries per player. Older project notes mention a 32-team per-player limit; current code is the authority for the implemented form rule.

### 5.2 Seasons: intended versus current behavior

`competition_seasons` allows administrators to create and activate season records. `CompetitionSelector` fetches active seasons and uses them in its **display label**.

However, its click handler passes the original static competition object to the parent. `CreatePool` uses that object's `season` for roster queries and the pool insertion. Consequently, an updated active-season label is not evidence that a newly created pool uses that season. This discrepancy is documented as a follow-up, not fixed here.

### 5.3 Bracket rounds

`start-pool` contains the server-side round definitions:

- NFL: Wild Card, Divisional, Conference Championship, Super Bowl.
- CFP: First Round, Quarterfinals, Semifinals, Championship.
- NBA: First Round, Conference Semifinals, Conference Finals, NBA Finals.
- NHL: First Round, Second Round, Conference Finals, Stanley Cup Final.
- MLB: Wild Card, Division Series, Championship Series, World Series.
- NCAA: Round of 64, Round of 32, Sweet Sixteen, Elite Eight, Final Four, Championship.
- Derby: The Race.

A missing competition config falls back to NFL rounds in `start-pool`; this is not safe general-purpose extension behavior.

The NCAA catalog description mentions First Four play-ins, but the activation round definitions begin at Round of 64 and product rules explicitly exclude play-ins. Do not infer play-in support from that description.

## 6. Data model

### 6.1 Entity diagram

```text
Auth identity ----> profiles
      |
      +----------> user_roles
      |
      +----------> pools.created_by
      +----------> pool_members.user_id (nullable for guests)

pools ------< pool_members ------< ownership >------ teams (logical code link)
  |                                    |
  |                                    +---- optional from_matchup_id
  +---------< pool_rounds ------< pool_matchups >------ events ------ lines
  |                                  |
  |                                  +---- participant A/B and winner members
  +---------< audit_log
  +--------- winner_member_id -> pool_members

competition_key + season ------< competition_rosters -> team_code (logical link)
competition_key + season ------< competition_seasons
```

Arrow notation shows conceptual one-to-many relationships. Team-code and competition-key links are not all foreign-key enforced. Actual foreign keys and uniqueness were inspected separately.

### 6.2 Table reference

| Table | Key columns | Purpose |
|---|---|---|
| `profiles` | `id`, `display_name`, `email`, `venmo_handle`, `created_at` | Auth-linked person metadata |
| `user_roles` | `id`, `user_id`, `role` | Protected application privileges |
| `teams` | `code` PK, `name`, `abbreviation`, `color`, `league`, `created_at` | Global team/horse reference data |
| `competition_rosters` | `id`, `competition_key`, `season`, `team_code`, `seed`, `is_eliminated`, `eliminated_at`, `added_at`, `added_by` | Curated season field and ranking |
| `competition_seasons` | `id`, `competition_key`, `season`, `is_active`, `created_at` | Season administration |
| `pools` | `id`, `name`, `competition_key`, `season`, `mode`, `scoring_rule`, `status`, `selected_teams`, `max_players`, `teams_per_player`, `allocation_method`, `created_by`, `invite_code`, `winner_member_id`, `buyin_amount_cents`, `currency`, `payout_note`, `created_at` | Pool configuration and lifecycle |
| `pool_members` | `id`, `pool_id`, `user_id`, `guest_id`, `display_name`, `role`, `is_claimed`, `claim_token`, `venmo_handle_copy`, `joined_at` | Pool-scoped membership and guest identity |
| `ownership` | `id`, `pool_id`, `member_id`, `team_code`, `acquired_via`, `from_matchup_id`, `acquired_at` | Current ownership, not a complete historical ledger |
| `pool_rounds` | `id`, `pool_id`, `round_key`, `round_order`, `name` | Pool-specific bracket stages |
| `events` | `id`, `competition_key`, `external_event_id`, `event_type`, `round_key`, `round_order`, `home_team`, `away_team`, `start_time`, `status`, `final_home_score`, `final_away_score`, `series_home_wins`, `series_away_wins`, `best_of`, `winner_team_code`, `feeds_into_event_id`, `created_at` | Shared real-world contest |
| `lines` | `id`, `event_id`, `locked_line_payload`, `source`, `book`, `locked_at` | Current/pre-game spread snapshot and lock |
| `pool_matchups` | `id`, `pool_id`, `round_id`, `event_id`, `participant_a_member_id`, `participant_b_member_id`, `winner_member_id`, `decided_by`, `decided_at`, `commissioner_note` | Pool-specific interpretation of an event |
| `audit_log` | `id`, `pool_id`, `actor_user_id`, `action_type`, `payload`, `created_at` | Action timeline and resolution evidence |

`lines.locked_line_payload` can exist while `locked_at` is null. Its name alone does not mean the line is locked.

### 6.3 Views

- `profiles_public`: `id`, `display_name`, `created_at`; excludes email and Venmo.
- `pool_members_safe`: membership fields, masked `venmo_handle_copy`, and a null `claim_token`. Visibility is decided through `is_venmo_visible`.

The inspected pool page selects explicit safe fields from `pool_members`, rather than relying exclusively on the safe view. Public RPCs are another independently maintained read contract.

### 6.4 Constraints and deletion behavior

Verified examples:

- Roster uniqueness: `(competition_key, season, team_code)`.
- Season uniqueness: `(competition_key, season)`; this does not itself guarantee only one active season per competition.
- Unique invite codes and claim tokens.
- Unique external event IDs; manually created events can leave that value null.
- One `lines` record per `event_id`.
- Ownership uniqueness: **`(pool_id, member_id, team_code)`**, not `(pool_id, team_code)`. Duplicate ownership of a team across different members is therefore not prevented by this constraint.
- Member identity check: a member must have a `user_id` or `guest_id`.
- Pool deletion cascades to members, rounds, matchups, ownership, and audit entries through the recorded foreign keys.
- Removing a referenced event sets `pool_matchups.event_id` to null; removing a matchup sets ownership's `from_matchup_id` to null.
- Historical participant/winner member links can become null when those members are deleted.

No unique `(pool_id, event_id)` constraint appeared in the inspected matchup constraints. Duplicate prevention in bridge handlers is currently an application-level pre-check, vulnerable to concurrent requests.

Existing legacy foreign keys reference the managed auth identity table from several application tables. A future schema redesign should follow current platform schema guidance rather than copying those historical patterns blindly.

### 6.5 Type boundaries

Database types are generated in `src/integrations/supabase/types.ts`. UI models in `src/lib/types.ts` use camelCase, dates, nested members, rounds, and matchups. `Pool.tsx` performs the conversion.

There are two `CompetitionConfig` interfaces: the catalog interface in `competitions.ts` includes `field_event`; the separate interface in `types.ts` includes `hybrid` instead. They are not interchangeable authoritative definitions.

## 7. Identity, authorization, and privacy

### 7.1 Authenticated users

`AuthProvider`:

1. Registers `onAuthStateChange`.
2. Calls `getSession` to hydrate any existing session.
3. Exposes `user`, `session`, `loading`, `signIn`, and `signOut`.
4. Runs `useClaimGuestMemberships` after a user is available.

Sign-in uses an email OTP/magic link and a same-origin root redirect. The auth page includes a check-spam warning. No Google or other social-provider UI is implemented in the inspected sign-in path.

`ProtectedRoute` waits for hydration, then redirects signed-out visitors to `/auth`, preserving the attempted location in router state. Router state may not survive a cross-device email flow; that is not a persistent return-path system.

### 7.2 Guests

Guests provide a display name. `join_pool_as_guest` creates a pool member with a guest identity and random claim token. The token is stored under `pool_claim_<poolId>` in browser localStorage, with guest metadata under `pool_guest_<poolId>`.

```text
Invite lookup -> Guest name -> join_pool_as_guest
                                  |
                                  +-> Member row + claim token
                                  +-> Store token locally -> Open Pool

Later magic-link sign-in -> Scan local claim tokens
                         -> claim_guest_membership
                         -> Link member to authenticated user
                         -> Clear guest identity/token and local keys
```

Claiming verifies `auth.uid()`, matches the unclaimed token, and updates the existing member instead of creating a second person. Tokens are bearer credentials: losing browser storage can lose the frictionless claim path, and sharing a token can transfer control.

The guest RPC checks lobby status and capacity. The authenticated join branch directly inserts a member; its current insert policy does not enforce the same lobby/capacity checks. The page checks the invite result beforehand, but that is not a concurrency-safe backend rule.

### 7.3 Access layers

1. **Route wrappers:** user experience gates, not database security.
2. **Admin page check:** reads the caller's `user_roles` for `admin`.
3. **RLS:** restricts ordinary client queries and mutations.
4. **SECURITY DEFINER RPCs:** deliberately provide public-by-link reads or validated guest operations.
5. **Hosted functions:** privileged backend clients; must implement their own authorization.

All 13 inspected public base tables have RLS enabled. Selected live policies confirm:

- Members/creators read their pool-scoped rounds, matchups, ownership, and audit records.
- Creators manage pool configuration, rounds, matchups, ownership, and members.
- Users read their own role records and profiles.
- Admins manage shared events, teams, rosters, and seasons.
- Events, lines, teams, rosters, and seasons have public read policies.
- Audit insertion is allowed to creators, or to members recording their own `member_joined` action.

This is not a full security certification. Grant inspection through information-schema returned no rows for the queried roles, so this document does not claim that every table/view/function grant was independently audited.

### 7.4 Public viewing is broader than membership

`get_pool_by_id_public`, `get_pool_members_public`, and `get_bracket_data_public` return information for a supplied pool ID without requiring membership or validating the optional claim token in their current definitions.

Public-by-link is an intentional spectator experience, not a listing of all pools. It is also **not strict confidentiality**: anyone possessing the ID can read the provided metadata, membership details, and bracket/history payloads.

`get_bracket_data_public` aggregates full audit rows. Do not put secrets or unnecessary personal information in audit JSON under the assumption it is member-only.

### 7.5 Venmo intent and actual implementation

The live `is_venmo_visible` helper permits:

- The commissioner to see members' handles.
- An authenticated pool member to see the winner's handle when the pool is `completed`.

The safe membership view masks handles otherwise. Public-member RPCs omit handles entirely.

Project intent says a claimed account and Venmo handle are needed for winner eligibility. The current Derby declaration handler checks ownership, not claim status or Venmo presence. The helper/view is not proof that every winner screen enforces eligibility or exposes payment coordination. No financial transfer occurs.

### 7.6 Privileged function risk

`start-pool` validates the bearer user and checks `created_by`. `sync-teams` validates the caller and an admin role.

The inspected resolution, line-locking, odds-sync, and unresolve handlers do not show equivalent caller/role checks before using privileged clients. The function configuration lists JWT verification disabled for the listed handlers. This combination requires a dedicated authorization review; UI restrictions and RLS do not protect privileged function operations by themselves.

No endpoint abuse was attempted during documentation.

## 8. Frontend data and rendering architecture

### 8.1 Root providers

`App.tsx` wraps routes with QueryClientProvider, AuthProvider, TooltipProvider, and two toast renderers. BrowserRouter contains the route table.

React Query exists at the root, but the primary pool page manages requests, loading flags, and derived state itself. Do not expect shared query invalidation to refresh all pool data automatically.

### 8.2 Pool fetch path

```text
Pool page opens
  |
  +-- Authenticated direct read succeeds?
  |       +-- pools -> explicit member fields
  |       +-- parallel rounds / matchups / ownership / audit reads
  |
  +-- Otherwise public RPC fallback
          +-- get_pool_by_id_public
          +-- get_pool_members_public
          +-- get_bracket_data_public

Then: linked event IDs -> events -> lines -> team metadata
      -> maps by team/member/event/round
      -> nested UI Pool model
      -> BracketView or FieldView
```

The page distinguishes auth hydration, pool loading, and bracket loading. Active/completed content waits for bracket data. The data-load effect depends on pool ID and user; no polling interval or realtime subscription was found in `Pool.tsx`. Explicit callbacks and revisiting/reloading are important refresh mechanisms.

### 8.3 Historical versus current ownership

For upcoming/live matchups, owner avatars come from current ownership. For final matchups, saved participant IDs are preferred so eliminated teams retain their historical owners in the result card.

Current ownership rows are deleted on elimination/transfer. Lost-team display is derived from final matchups and surviving ownership, not from a dedicated immutable ownership ledger. Its classification can diverge from a complete historical replay, especially with self-matchups or malformed results.

### 8.4 Round selection and sorting

`BracketView` initially chooses the round containing the soonest future upcoming game. Otherwise it chooses the latest populated round, then the first round. Matchups sort **Final, Live, Upcoming**, with upcoming games ordered by start time.

The selected round is initialized in component state; recalculating the default does not necessarily reset a user's existing selected tab on subsequent data updates.

### 8.5 Reveal and browser state

`TeamAssignmentDialog` presents the shuffle reveal. The pool page records `assignments_seen_<poolId>` locally after closing it. A database rollback does not automatically clear that browser flag.

The first-visit reveal uses direct ownership reads even when the overall page is using public RPC data. Guest access to the bracket is therefore not evidence that the guest reveal works identically.

## 9. Pool creation, joining, and activation

### 9.1 Four-step wizard

1. **Competition:** choose a format; query its curated roster.
2. **Settings:** name and mode; Derby forces Standard Mode.
3. **Players:** member count, entries per person, recorded buy-in.
4. **Review:** settings, allocation and available matchup previews; validate before submit.

Current Zod schema includes:

- Name: trimmed, 1–50 characters, contains an ASCII letter; numeric-only names rejected.
- At least 2 selected entries.
- 2–128 players.
- 1–128 entries per player.
- Buy-in metadata: 0–100,000 cents.
- Payout note: maximum 500 characters.
- Allocation enum: `random` or `draft`.

Capture maps to `scoring_rule = ats`; Standard maps to `straight`.

Submission inserts a `lobby` pool, then inserts the creator as its first claimed member, then records `member_joined`. These are separate requests rather than one transaction.

`allocation-utils.ts` calculates floor division, remainders and alternatives. For field events, the wizard auto-sets entries per member using floor division even when the roster does not divide evenly. Other formats auto-sync that value only when division is even.

### 9.2 Joining

Invite lookup is case-insensitive in the intended/recorded flow. A full invite sends the visitor to the read-only pool page rather than leaving them stuck at a join form.

Authenticated joining inserts a member directly. Guest joining uses the validated RPC. Both lead to the same pool URL, but their authorization and persistence paths differ.

### 9.3 Activation

```text
Commissioner selects Start Pool
  -> start-pool validates user, creator, lobby, >=2 members, selected entries
  -> Select assignable entries (Derby-specific seed/count logic)
  -> Randomize entries and assign round-robin
  -> Insert ownership + teams_assigned audit
  -> Insert competition rounds
  -> For brackets: find events and insert pool matchups
  -> Set pool active + pool_started audit
  -> Return assignment data for reveal
```

Non-field formats distribute every selected team. The implemented shuffle is `sort(() => Math.random() - 0.5)`, not Fisher–Yates or a cryptographically verifiable draw. The handler does not branch on stored `allocation_method`; selecting `draft` is not evidence of an implemented drafting workflow.

The server requires at least two members, but does not require the lobby to be full. UI readiness and backend eligibility are different rules.

Activation has multiple independent writes. A later failure can leave ownership/rounds behind while status remains lobby. Matchup-fetch/insertion errors can be treated as nonfatal. Returned `matchups_created` is based on fetched event count, not necessarily successfully inserted matchup count.

## 10. Events, odds, and matchup bridging

### 10.1 Odds lifecycle

```text
Scheduled/manual sync
  -> fetch The Odds API odds endpoint
  -> normalize team names/codes
  -> infer rounds from date / event counts
  -> upsert shared event (or adopt manual event)
  -> choose bookmaker spread
  -> update unlocked line, or preserve existing locked line
  -> auto-bridge event to eligible active pools
```

Preferred bookmakers are FanDuel/DraftKings in the recorded integration intent. The data request is US-region, American-format odds, normally the spreads market.

Manual events have no external ID. Sync can adopt a matching manual event by normalized team codes to avoid parallel manual/API rows.

### 10.2 Locking

- A future event can have a line payload with no lock timestamp.
- `lock-lines` resolves an event directly or through a matchup, and sets the lock timestamp.
- `auto-lock-lines` checks started scheduled/live events with a payload and no lock.
- `sync-odds` preserves already locked lines and self-locks existing pre-game values when a game has started.
- Admin spread overrides can deliberately correct locked values.

Scheduled auto-locking is not an exact-at-kickoff timer. A 15-minute job plus sync-time self-healing provides periodic enforcement. Without another timely invocation, the timestamp may lag the start.

### 10.3 Live schedules inspected

| Job | Cron expression | Meaning |
|---|---|---|
| `sync-odds-est-schedule` | `45 2,14,16,18,20,23 * * *` | Six runs per day at the listed cron hours, minute 45 |
| `auto-lock-lines-every-15-min` | `*/15 * * * *` | Every 15 minutes |

Both were active at review. The cron timezone was not independently checked; the job name alone does not establish daylight-saving handling. The job command/credentials were not exported.

`sync-all-odds` chooses distinct competitions from lobby/active pools, then invokes `sync-odds` for each. It does not explicitly exclude Derby before invoking the sync path, which has no Derby sport key.

### 10.4 Automatic bridge conditions

`sync-odds` requires:

1. An active pool in the competition.
2. At least one event team selected in that pool.
3. An exact matching pool round key.
4. No existing pool matchup for the event.
5. Active owners for **both** teams.
6. No unresolved earlier-round matchup involving either team.

These conditions filter speculative pairings but can hide a valid future game if ownership or prior results are stale.

`start-pool` uses a different algorithm: process events in round order and skip later events for teams already encountered in earlier rounds. It can assign null participants, and does not implement the same explicit both-owner check. It also falls back from round key to round order, then the first round. Do not treat the two bridge paths as identical.

### 10.5 Manual Bridge to Pool

The admin event action searches active pools, checks for an existing link and matching round, looks up owners, and creates the missing matchup. It proceeds if **at least one** owner exists, and does not enforce the automatic prior-round filter.

This is a repair tool, not merely another trigger for the same automatic bridge algorithm. Because it runs through ordinary client queries, an admin role does not automatically grant commissioner rights to all pool records under the current RLS policies.

### 10.6 Event status is not score ingestion

`sync-odds` writes `scheduled` or `live` from start time. It does not call a scores endpoint or resolve final results in the inspected code. A completed game still appearing in the odds response can therefore be marked live again. The earlier Utah State/Arizona symptom is compatible with this code behavior, but its exact historical cause is not re-established by this review.

Events lack a season column, while pools/rosters have seasons. Some matching paths use competition only; season isolation needs explicit attention.

## 11. Resolution and ownership

### 11.1 Intended rules

- **Standard:** the real-world winner advances; no capture mechanic.
- **Capture/ATS:** the spread decides the member winner.
- **ADVANCES:** the favorite covers; the surviving team stays with its owner.
- **UPSET:** the underdog wins outright and stays with its owner.
- **CAPTURED:** the underdog covers but loses outright; its owner takes the surviving favorite, and the defeated underdog is removed.
- A real-world losing team is eliminated even if its owner wins against the spread.
- Self-matchups are allowed; one member can own both teams.
- Product intent says series resolve only after the full best-of-X series is decided.

Example: Favorite 80, Underdog 75, favorite spread −6.5. Correct ATS comparison is `80 - 6.5 = 73.5` versus `75`. The underdog owner wins the pool matchup, captures the favorite, and loses ownership of the defeated underdog.

### 11.2 Actual resolution paths differ

| Handler | Scope | Important behavior |
|---|---|---|
| `resolve-matchup` | One pool matchup | Looks up current owners; refreshes participants; accepts optional manual winner; updates result and optional event scores |
| `resolve-event` | Shared event and its unresolved pool matchups | Saves final scores/status, then resolves affected pools using their rules |
| `re-resolve-event` | Recalculation after correction | Uses corrected line and current ownership; deletes/recreates selected capture/history records |
| `unresolve-event` | Reversal | Uses audit payloads/participants to reconstruct ownership and clears resolution/event fields |

Critical discrepancy: `resolve-matchup` compares **both** adjusted scores (`home + home_spread` against `away + away_spread`). `resolve-event` and re-resolution compare `home + home_spread` against the unadjusted away score. With symmetric spreads, adjusting both sides effectively doubles the handicap. These handlers are not equivalent.

A CAPTURED result generally inserts the new favorite ownership, deletes its previous owner's row, and deletes the defeated underdog row. Several ownership-write errors are logged or not checked while other result writes can still succeed. This creates the possibility of a recorded resolved matchup with incorrect ownership.

The ownership constraint permits the same team for different members; insertion order does not itself explain every historic failure. The exact causes of past stale rows must not be assumed without logs/data from those operations.

### 11.3 Series and self-matchups

Series fields exist and are rendered (`best_of`, series wins), but the inspected resolution handlers have no full-series completion guard. Calling them with an individual game score can resolve too early. Product intent is stronger than the current enforcement.

Self-matchups reuse the same owner IDs on both sides. Algorithms that infer winning/losing team solely from the member ID become ambiguous. This requires dedicated tests rather than assuming ordinary two-owner logic is safe.

### 11.4 Reversals are reconstruction, not full replay

Unresolve restores selected teams with `acquired_via = initial` and uses audit/participant context. It is not a guaranteed exact restoration of earlier capture provenance, timestamps, later-round ownership, and all downstream results.

Before reversing an old game, identify dependent later matchups. A clean historical replay/transactional ledger is not implemented by the current reversal tools.

## 12. Kentucky Derby field events

### 12.1 Why it fits this app

The Derby reuses pool membership, team metadata, roster curation, ownership, invitation, and commissioner management. It replaces bracket rendering/resolution with a field view. It is a feature inside the existing application, not a separate app.

### 12.2 Setup

1. Open admin rosters and choose Kentucky Derby and its season.
2. Add each horse through the existing manual entry input.
3. Horse names are normalized to team codes; reference entries use league `HORSE`.
4. Edit each roster seed to control the draw ranking.
5. Create a Derby pool, invite members, and start it.

No event, spread, head-to-head matchup, or API odds entry is required for activation. One `race` pool round is still created.

### 12.3 Implemented allocation

```text
configured = teams_per_player, default 1
natural    = floor(selected horse count / actual member count)
perMember  = max(configured, natural, 1)
drawCount  = min(perMember * actual member count, selected horse count)

Sort selected horses by seed ascending
  - Missing/null seed sorts last
  - Ties sort by team code
Take the first drawCount
Randomize that subset
Assign round-robin to members
Leave the remaining horses unowned
```

For the corrected historical example: **19 horses / 8 members → 2 each → 16 drawn, 3 in the field**. The highest numeric seeds are excluded, not a random three.

The formula uses actual joined members, while the wizard estimates against the configured player count. If those differ at start, actual allocation can differ from the review preview.

If configured entries per member exceed natural capacity, clamping can distribute every horse unevenly. If there are fewer horses than members, some members receive none. The current handler does not reject those configurations.

### 12.4 Seeds are not odds

The field view labels the number as `Post`, while allocation uses it as the selection ranking. Post position and betting favoritism are not the same concept. The implemented rule is **numeric seed order**, not automatic identification of the longest shots from live odds.

Administrators must curate seeds consistently with the desired draw. If actual post positions are also needed, a separate ranking field would avoid overloading one value.

### 12.5 Winner declaration

The field view renders every selected horse. Unowned horses are muted/dashed and labeled “In the field.” Only the commissioner, while active, sees the declaration action on owned horses.

Declaration confirms the choice, updates `pools.status = completed` and `winner_member_id`, inserts a `derby_winner_declared` audit payload with the horse code/name, and refreshes pool data.

Limitations:

- An unowned field horse cannot be declared through this interface; its win/no-winner outcome has no implemented completion path.
- The pool stores the winning **member**, not the winning **horse**. The banner finds the first horse owned by that member; with multiple horses it can show the wrong horse, and all of that member's horses can receive winner styling. The audit payload contains the actual selected horse but the view does not use it for that determination.
- The public pool RPC omits `selected_teams` and `winner_member_id`. Because `FieldView` receives those values from the pool object, public/guest Derby display does not have the same data contract as authenticated member viewing.
- Declaration does not enforce claimed membership/Venmo eligibility.
- Pool completion and audit insertion are not atomic; the audit insertion error is not checked as a separately enforced success condition.

## 13. Backend function reference

All implementations live at `supabase/functions/<name>/index.ts`. This inventory describes source, not a check that every deployed version is byte-identical.

| Function | Inputs / trigger | Main purpose | Authorization observed in source |
|---|---|---|---|
| `start-pool` | `pool_id`; commissioner action | Assign entries, create rounds/matchups, activate pool | Valid user + creator check |
| `sync-teams` | `league`; admin action | Fetch/normalize reference teams | Valid user + admin check |
| `sync-odds` | `competition_key`, optional `markets`; manual/scheduled | Fetch odds, upsert events/lines, bridge pools | No equivalent caller check observed |
| `sync-all-odds` | Scheduled/manual invocation | Sync competitions with lobby/active pools | No equivalent caller check observed |
| `lock-lines` | `event_id` or `matchup_id` | Lock stored spread | No equivalent caller check observed |
| `auto-lock-lines` | Scheduled invocation | Lock started events with existing payloads | No equivalent caller check observed |
| `resolve-matchup` | `matchup_id`, optional scores/manual winner/note | Resolve one pool contest | No equivalent caller check observed |
| `resolve-event` | `event_id`, home/away scores, optional note | Save final event and resolve unresolved pool links | No equivalent caller check observed |
| `re-resolve-event` | Event correction request | Recalculate results using corrected spread | No equivalent caller check observed |
| `unresolve-event` | `event_id` | Restore selected ownership, clear results/scores | No equivalent caller check observed |
| `fetch-ncaab-events` | NCAA selection tooling | Proxy The Odds API event list | No equivalent caller check observed |

Backend secret configuration supplies provider credentials and privileged database access. No secret values, backend project identifiers, or credential-bearing job commands are included in this guide.

### 13.1 Database RPC inventory

| RPC/helper | Purpose |
|---|---|
| `lookup_pool_by_invite_code` | Invite lookup |
| `get_pool_details_by_code` | Invite details and membership count |
| `join_pool_as_guest` | Validated guest member creation and token |
| `get_pool_for_guest` | Token-based membership/pool lookup |
| `claim_guest_membership` | Link existing guest membership to authenticated user |
| `get_pool_by_id_public` | Public-by-ID pool metadata |
| `get_pool_members_public` | Public-by-ID member listing without claim tokens/handles |
| `get_bracket_data_public` | Public-by-ID rounds, matchups, ownership, audit JSON |
| `is_pool_member`, `is_pool_creator` | RLS membership/creator predicates |
| `has_role` | Protected role predicate |
| `can_manage_line` | Line-management predicate |
| `is_venmo_visible` | Commissioner/completed-winner visibility rule |
| `handle_new_user` | Auth lifecycle profile initialization |
| `update_updated_at_column` | Timestamp helper |

Most inspected application RPCs/helpers use SECURITY DEFINER with a public search path. Every future change to them should review returned columns, authorization, execution grants, and audit exposure.

## 14. Administration and operational workflows

### 14.1 Access

Sign in with an account assigned the `admin` role and visit `/admin/rosters`. The project designates a primary administrator, but this document intentionally excludes personal account details.

The route's authentication wrapper alone is insufficient; the page performs its own protected-role lookup. Admin privilege is separate from being the commissioner of a particular pool.

### 14.2 Roster management

- Select competition/season.
- Create and activate season records.
- Curate entries from events or manual names/codes.
- Edit display names, school-oriented abbreviations, colors, and seeds.
- Use API team sync for supported leagues; Derby uses manual horses.
- Remove roster entries or reset the curated field.

Roster elimination flags and pool-specific ownership are separate concepts. Removing a team from ownership does not necessarily mean every shared roster must be globally marked eliminated.

### 14.3 Event management

- Fetch/sync events and lines.
- Create manual events.
- Edit teams, start time, and round.
- Cascade an event round change into linked pool matchups by looking up each pool's target round.
- Bridge missing event-to-pool links.
- Supply final scores and resolve.
- Override spreads and re-resolve.
- Unresolve an event.
- Delete individual events and linked data.

The round-cascade handler updates linked matchups through client RLS and does not check every nested error. A successful event edit toast does not guarantee every pool moved rounds.

### 14.4 Commissioner management

The pool's Manage drawer handles member management, renaming, starting, game syncing, and deleting that pool. These actions are distinct from global admin roster/event tools.

### 14.5 Destructive operations

Bulk event deletion checks for linked matchups before proceeding. That check depends on what the caller can read under RLS. Individual event deletion has a different path that explicitly attempts to remove linked matchups and lines.

Pool deletion cascades through pool-scoped data. Neither destructive path should be considered a backup mechanism. Export/inspect affected state and dependencies before manual corrections.

## 15. Design system

The visual direction combines broadcast sports clarity with calmer product UI:

- Deep navy primary, gold accent, green status accents.
- Fugaz One for main display headings, Bebas Neue for secondary headers, Oswald for cards, Inter for body text.
- Semantic CSS variables in `src/index.css`, mapped by `tailwind.config.ts`.
- Team-color tokens and deterministic hashed fallbacks.
- Owner avatars rather than official team logos.
- Deterministic participant avatar colors from the owner identity.
- Pool history uses human-readable team/member names rather than raw IDs.
- Assignment reveal, round abbreviations, readiness badges, and lost-team states support the mobile experience.

`team-utils.ts` normalizes names into UPPER_SNAKE_CASE and derives school-first abbreviations by stripping mascots. Backend handlers also contain their own mappings; normalization drift is possible.

The repository contains semantic styling and some raw colors/utility classes. This document records the intended design system; it does not claim a full token-compliance audit.

## 16. Setup, environments, and releases

### 16.1 Local frontend setup

For a separate checkout with authorized project access:

```sh
bun install
bun run dev
```

Vite is configured for port **8080**, binds to all interfaces, and supports the `@/` alias for `src`. In the Lovable workspace the preview server is already managed; do not launch a competing server there.

Useful repository scripts:

```sh
bun run test       # Vitest
bun run lint       # ESLint
bun run build      # Production Vite build outside the managed preview workflow
bun run preview    # Serve a built frontend locally
```

This documentation review did not run a manual application build or alter dependencies.

### 16.2 Backend configuration

- Use the generated client at `src/integrations/supabase/client.ts`.
- Generated types and environment/configuration files are platform-managed.
- Provider credentials belong in Lovable Cloud secret configuration, never source or browser storage.
- Database schema/RPC/policy changes belong in versioned migrations.
- Hosted function source changes require deployment; a frontend release alone is not proof the backend version changed.
- Runtime schedules, provider settings, secrets and role assignments are not reconstructed merely by copying the frontend repository.

A standalone clone needs authorized configuration for its intended backend. Do not reuse privileged credentials or invent placeholders that look like real keys.

### 16.3 Environments

The project has a preview, a published Lovable URL, and the custom domain **https://bracketbounty.com**. Project context states that preview and published frontend use the same Lovable Cloud backend instance. Backend changes therefore can affect both, even before a frontend is published.

A repository commit saves code; publishing makes the frontend release available at its public URL. Database migrations and function deployments have their own impact and lifecycle.

### 16.4 Operational configuration not fully verified

- Current deployed function source parity.
- Auth redirect allowlist, delivery provider, actual link expiry settings.
- Full execution grants and security posture.
- Cron timezone and detailed job commands.
- Recovery/backups and monitoring coverage.
- Complete release automation and production test gates.

These are handoff checks, not asserted missing infrastructure.

## 17. What changed

This is a curated history, not an exhaustive reconstruction of every commit. Evidence comes from migrations, current code, recent commit subjects, and recorded project discussion. Historical data repairs are not claims about today's rows in those pools.

### 17.1 Initial architecture and January 2026 expansion

Migration history records the core pool/member/event/line/ownership/audit model, RLS helpers, profiles, protected application roles, and later:

- Invite lookup and guest joining.
- Public/safe profile and membership views and Venmo masking.
- Manual commissioner member management and pool deletion policies.
- Team reference metadata.
- `selected_teams` on pools.
- Admin-curated competition rosters.
- Dynamic season table.
- Guest account claiming.
- Public reference-data reads and public bracket RPCs.
- Revised audit insert rules for members and creators.

The result moved from fixed demo-shaped bracket data toward curated rosters, persistent ownership, and low-friction guests.

### 17.2 February and March 2026

- February migration added `events.feeds_into_event_id`; it exists structurally, but does not establish automatic bracket-tree generation for every competition.
- March public-read changes made specific pool-ID viewing available without membership.
- March migrations also contain NCAA/manual tournament data work; these are data curation steps, not a universal automatic tournament engine.

### 17.3 Gambler's Anonymous NCAA pool repairs

Recorded discussion and the March 29 data-fix migration describe:

| Symptom | Historical action | Architectural lesson |
|---|---|---|
| Iowa/Illinois did not render after round correction | Corrected round/linkage; added admin Bridge to Pool and round cascading | Event existence and round metadata alone do not create a visible pool matchup |
| Ben retained St. John's instead of captured Duke | Removed stale St. John's ownership and inserted captured Duke ownership | Result rows and ownership can diverge |
| Utah State/Arizona showed Live and an unknown owner | Event status corrected to Final | Status changes alter historical/current avatar selection |
| Duke/UConn and Michigan/Tennessee Elite Eight games missing | Inserted missing pool matchups in the Elite Eight round | Stale ownership/prior resolution filters can suppress legitimate games |
| Speculative Elite Eight games cluttered events | Removed six speculative events | Shared event cleanup differs from pool linkage repair |
| Matt still displayed eliminated Texas | Removed stale Texas ownership after Purdue's later elimination | Current ownership must agree with the real-world elimination chain |

These were targeted repairs, not evidence that the underlying category of ownership/bridge bugs was comprehensively fixed. The current duplicated scoring and unchecked ownership writes remain important risks.

### 17.4 Kentucky Derby addition — May 2, 2026

Implemented files and responsibilities:

| Area | Change |
|---|---|
| `competitions.ts` | Added `field_event` format and Kentucky Derby catalog entry; Capture disabled; no odds key |
| `RosterEditor.tsx`, `TeamSelector.tsx` | Added horse league mapping |
| `start-pool` | Added a `race` round and no-event/no-matchup field-event path |
| `FieldView.tsx` | Added horse cards, ownership, winner declaration and final display |
| `Pool.tsx` | Branches to field view for Derby |
| Season data | Recorded active Derby 2026 season creation |

### 17.5 Derby draw corrections

1. Initial behavior assigned all 19 horses across eight members unevenly.
2. First corrective implementation selected only eight low-seeded horses, unintentionally giving one per member and leaving eleven out.
3. User clarified the required **two each, three left in the field** outcome.
4. Activation changed to the configured/natural per-member formula and draws the first 16 seeds for the 19/8 example.
5. The creation wizard changed its field-event auto-sync so uneven counts store the floor-divided per-member value.
6. `FieldView` changed to render the full selected field, not only owned horses.
7. The specific Derby pool was rolled back to lobby twice in the recorded conversation, clearing ownership/rounds/matchups and logging corrective action; the second rollback set entries per member to two.

No rollback was performed for this documentation request. Whether that pool has since been drawn/completed is not checked here.

### 17.6 December 9, 2026

- Reconfirmed the admin route for the user.
- Created this comprehensive architecture/handoff guide and downloadable Markdown copy.
- Documented current implementation gaps without changing application behavior.

## 18. Verified gaps and recommended next work

These recommendations are **not implemented by this documentation task**.

| Priority | Verified source/schema observation | Impact | Recommended direction |
|---|---|---|---|
| Highest | Several privileged function handlers lack caller/role checks; listed JWT verification is off | Potential unauthorized mutation independent of UI/RLS | Explicit user/admin/commissioner or authenticated scheduler checks per handler; negative authorization tests |
| High | `resolve-matchup` adjusts both scores; event resolvers adjust one | Different winners from identical data | One shared tested scoring engine with correct ATS comparison |
| High | Multi-step activation/resolution has no enclosing transaction and some write errors are ignored | Resolved result with stale ownership; partial activation | Transactional database operations, checked errors, retry/idempotency design |
| High | Public pool RPC omits Derby selected field and winner | Guest/public Derby display lacks required state | Align safe public/authenticated response contracts |
| High | Derby stores winning member only; view infers a horse from ownership | Wrong horse in winner banner; multiple winner highlights | Persist winning entry or consume reliable declaration record |
| High | Public bracket RPC includes full audit JSON | Sensitive payloads could be exposed | Explicit public audit projection and payload policy |
| High | Authenticated join policies omit lobby/capacity checks present in guest RPC | Capacity/status rules can be bypassed or raced | Unified transactional join operation and uniqueness/capacity tests |
| Medium | Active season is displayed but original static object is submitted | Wrong-season roster/pool creation | Pass resolved active season through selection and storage |
| Medium | Series resolution handlers lack series-complete guard | Individual games can prematurely resolve a series | Enforce wins-needed completion server-side |
| Medium | Automatic/manual/activation bridges have different filters; client admin rights differ from pool-creator rights | Missing matchups or failed admin repairs | Shared validated bridge operation and deliberate privilege model |
| Medium | Odds sync derives Live from start time and has no final-score ingestion | Stale or reverted status | Preserve resolved finals; define trusted final-score ingestion |
| Medium | Duplicate matchup and cross-member team ownership not fully constrained | Concurrent duplicate links or conflicting owners | Data cleanup first, then stronger invariants appropriate to pool rules |
| Medium | Team codes, rounds, competition types, and season matching duplicated | Normalization/round drift and cross-season leakage | Canonical configuration and explicit season scoping |
| Medium | Derby seed doubles as post position/rank; field horse cannot complete pool | Misleading ranking and undefined field-win result | Separate display post/rank and decide field-win policy |
| Medium | Shuffle uses random comparator; draft enum unused by activation | Biased/non-verifiable draw or misleading configuration | Fisher–Yates with deliberate fairness requirements; implement or remove draft choice |
| Medium | Unresolve reconstructs selected initial ownership, not exact full history | Reversal may corrupt later ownership/provenance | Snapshot/ledger-based replay with downstream dependency checks |
| Medium | Only trivial example test exists in inspected test files | No meaningful domain regression protection | Concrete allocation, scoring, authorization, bridge and reversal tests |
| Follow-up | No pool-page polling/realtime found; reveal flag persists across rollback | Stale screen/reveal behavior | Define refresh strategy and draw-versioned reveal state |
| Follow-up | Winner eligibility intent exceeds declaration enforcement | Unclaimed/no-handle member can be selected | Decide and enforce product policy consistently |

These are engineering findings, not a conclusion that all historical bugs share one root cause. Reproduce each affected workflow with real data before selecting a fix.

## 19. Testing and troubleshooting

### 19.1 Current testing state

Vitest/jsdom and test setup exist. The inspected test is an example that asserts `true` equals `true`; it exercises no application rule. No application tests were changed or run for this documentation-only request.

The managed preview's most recent observed build log reported **build OK**. Compilation does not verify pool data, role enforcement, assignment correctness, or deployed backend parity.

### 19.2 Suggested regression matrix

| Area | Concrete cases |
|---|---|
| ATS | Favorite covers, underdog outright win, underdog covers/loses, push; identical outcome across handlers |
| Ownership | Delete real-world loser; exactly one surviving owner; duplicate/retry behavior; same-member matchup |
| Series | Best-of-7 cannot resolve at 1–0; resolves at four wins; corrected series replay |
| Derby | 19/8 gives 16 assignments, two per member, highest three seeds unowned; null/tied seeds; too few horses |
| Derby winner | Winning entry differs from member's first horse; public and member see same safe result; field horse outcome |
| Joining | Guest and authenticated paths enforce lobby/capacity; simultaneous final-slot requests; token claiming |
| Access | Noncreator cannot start; nonadmin cannot curate; unauthorized caller cannot resolve/lock/unresolve |
| Bridging | Correct target round; no duplicate pool/event link; valid future game after earlier result; stale ownership diagnosis |
| Season | Activated season drives actual roster and pool insert, not just label |
| Reversal | Restore original provenance and reconcile dependent later matches |

### 19.3 Missing matchup checklist

1. Does the shared event exist with the correct normalized teams?
2. Are round key/order and start time correct?
3. Does the target pool have the corresponding round?
4. Is a `pool_matchups` row linked to that event and round?
5. Does current ownership include both surviving teams?
6. Is an earlier matchup unresolved and blocking the automatic bridge?
7. Are duplicate/manual/API events competing?
8. Can the acting admin actually read/update those pool rows under RLS?
9. Did sync/edit report a partial error?
10. Does a fresh pool fetch read the expected result back through the same user/public path?

### 19.4 Wrong owner or unknown avatar checklist

- Inspect actual `ownership` rows first, including duplicates and acquisition provenance.
- Compare final event status and `pool_matchups` saved participants.
- Compare latest resolution audit payload with expected ATS result.
- Identify which resolver was invoked; the formulas differ today.
- Inspect write errors rather than relying on a success toast.
- Review subsequent rounds before repairing earlier ownership.
- Verify the display in the appropriate signed-in or public state after a correction.

### 19.5 Derby redraw checklist

A controlled rollback requires clearing pool ownership/matchups/rounds, resetting status/winner, reviewing stored entries per member, and preserving an explanatory audit entry. It is a targeted administrative operation, not an existing ordinary redraw button.

Also consider local `assignments_seen_<poolId>` state and confirm all desired selected horses/seeds before starting. Never run broad deletion SQL copied from a historical repair without reviewing the current pool and downstream references.

## 20. Extension guide and handoff checklist

### 20.1 Adding a bracket competition

1. Define catalog key, format, supported modes, season fallback, icon and intended limits.
2. Define canonical team-code and league mapping.
3. Curate roster and season data.
4. Add activation round mappings and align event-admin/preview round names.
5. Add an odds sport mapping only if supported by the provider.
6. Define event ingestion, season isolation, round inference and final-score source.
7. Enforce game/series resolution rules through a shared tested engine.
8. Verify both member and public pool fetch paths.
9. Verify roles/permissions, duplicate prevention and operational schedules.
10. Deploy backend changes and publish frontend separately as needed.

### 20.2 Adding another field event

Do not only add a catalog `field_event`: `start-pool` currently recognizes Derby via a hard-coded set, and `FieldView` hard-codes Kentucky Derby in its roster query and text.

Define entry ranking, draw count, leftovers, winner persistence, unowned-winner outcome, and eligibility rules. Parameterize the field renderer and backend format selection deliberately. Reuse membership/ownership only after confirming their invariants fit the new event.

### 20.3 Handoff checklist

- [ ] Understand shared events versus pool-scoped matchups and ownership.
- [ ] Confirm the active season affects stored pool configuration.
- [ ] Verify admin and commissioner identities separately.
- [ ] Audit privileged function authorization and execution grants.
- [ ] Confirm deployed backend code matches intended source.
- [ ] Reconcile scoring/ownership algorithms before trusting manual re-resolution.
- [ ] Confirm public/guest response contracts, especially Derby field/winner data.
- [ ] Record trusted scoring, schedule timezone, and provider configuration.
- [ ] Establish meaningful domain/access regression tests.
- [ ] Plan backup/replay for destructive or historical corrections.
- [ ] Keep provider secrets out of source and audit payloads.
- [ ] Treat backend changes as shared-preview/production-impacting work.

### 20.4 Evidence and document maintenance

Primary evidence:

- `src/App.tsx`, page implementations, auth context and guest hook.
- Competition, allocation, team, type and audit modules.
- Bracket, field, admin and commissioner components.
- All 11 backend function implementations and `supabase/config.toml`.
- Versioned migrations, including March 29 NCAA pool repair.
- Read-only live column/constraint/RLS/policy/RPC/view and cron schedule inspection.
- Recorded conversation for historical decisions and targeted repairs.
- Project product/security/design rules and recent git history.

This guide should be updated whenever routes, database contracts, competition formats, authorization, scoring, draw rules, backend schedules, or release boundaries change. It intentionally excludes credentials, personal account details, backend project identifiers, and raw private pool records so it can be shared with collaborators.
