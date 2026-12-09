## Create a complete architecture guide for BracketBounty

### Goal
One Markdown document, `ARCHITECTURE.md`, that gives anyone joining the project a full picture of how the app is built, how the information is organised, and what changed along the way. It goes in the project root, and a copy goes to your Files.

### What the document covers
1. **Product overview**: private pools with no real money, Capture vs Standard modes, the supported competitions (CFP, NFL, NBA, NHL, MLB, NCAA Tournament, Kentucky Derby).
2. **Information architecture**: every page (`/`, `/demo`, `/auth`, `/join`, `/create-pool`, `/my-pools`, `/pool/:id`, `/admin/rosters`), who can open it, what it shows and how users move between pages.
3. **Tech stack**: Vite + React + TypeScript, Tailwind/shadcn, React Query, React Router, and Lovable Cloud (database, auth, functions).
4. **Folder map**: `src/pages`, `src/components/{bracket,pool,admin,landing,layout,ui}`, `src/lib`, `src/hooks`, `src/contexts`, `supabase/functions`, `supabase/migrations`.
5. **Data model**: each table (pools, pool_members, ownership, pool_rounds, pool_matchups, events, competition_rosters, competition_seasons, audit_log, profiles, user_roles and others) with its key columns and relationships, plus an ASCII entity diagram.
6. **Security and access rules**: row-level security by pool membership and commissioner role, the Super Admin role, guest claim tokens, and Venmo masking.
7. **Backend functions**: what each one does and when it runs (start-pool, sync-odds, sync-all-odds, lock-lines, auto-lock-lines, resolve-matchup, resolve-event, re-resolve-event, unresolve-event, sync-teams, fetch-ncaab-events).
8. **Core flows**, each with a diagram:
   - Pool creation wizard → lobby → start (team shuffle, rounds, matchups)
   - Odds lifecycle: sync → lock at game time → resolve
   - Capture Mode resolution against the spread, including self-matchups and best-of series
   - Field events (Kentucky Derby): draw by seed, horses per member = max(setting, floor(horses / members)), the rest stay in the field, the commissioner declares the winner
   - Guest join and claiming a membership after sign-in
9. **Admin tooling**: rosters, events manager, Bridge to Pool, un-resolve, Danger Zone, manual odds sync.
10. **Design system**: colours, fonts, owner avatars instead of team logos.
11. **Change log**: the main changes and data fixes from this project's history (Derby addition and draw fixes, Bridge to Pool, the Gambler's Anonymous pool ownership and matchup repairs, the speculative-event cleanup).
12. **Known issues and next steps**: for example, capture ownership transfers that sometimes needed manual fixes.

### Technical details
- The document is built from the project's code, its database structure (read-only lookups), the project memory and the chat history. It contains no secrets, keys or project IDs.
- It is written to `ARCHITECTURE.md` and copied to `/mnt/documents/BracketBounty-Architecture.md`. App behaviour does not change.
