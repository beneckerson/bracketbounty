# Add a CFP pre-kickoff odds refresh

## Goal
For CFP season 2026-2027, refresh a game's spread from The Odds API once when the game enters its pre-kickoff window, approximately 10 minutes before start, so the line locked at kickoff is based on the latest successful fetch.

Keep the existing twice-daily CFP sync and the 15-minute auto-lock job. Do not change resolver functions or any pool, member, ownership, matchup, or audit rows.

## Current behavior
- `sync-odds-est-schedule` runs at 02:45 and 14:45 UTC; `auto-lock-lines-every-15-min` runs every 15 minutes.
- `sync-odds` already restricts CFP 2026-2027 syncing to games where both teams are rostered and alive, skips final events, and protects locked or manual lines.
- `auto-lock-lines` locks an unlocked line when the event start time has passed.
- The last successful fetch time is stored in `lines.locked_line_payload.fetched_at`.

## Changes
1. **Add a pregame eligibility rule**
   - Add a pure, testable helper in `supabase/functions/sync-odds/rules.ts`.
   - A game qualifies only when it is a scheduled CFP 2026-2027 event, relevant to a lobby or active pool, both teams remain rostered and alive, its line is not locked or manual, and kickoff is inside the pregame window.
   - Use the stored fetch timestamp to avoid repeating the pregame refresh for a game already refreshed in that window.

2. **Add a lightweight pregame sync function**
   - Create `supabase/functions/sync-pregame-odds/index.ts`.
   - A managed schedule checks every five minutes for CFP games entering the 10–15-minute pre-kickoff window.
   - If no qualifying games exist, return successfully without calling The Odds API.
   - If qualifying games exist, invoke `sync-odds` for CFP and pass only those games' external event IDs.
   - Log qualifying games, API skips, successful refreshes, and failures. A failed refresh leaves the existing line available for the normal kickoff lock.

3. **Limit targeted syncs to the requested games**
   - Add an optional `external_event_ids` request field to `sync-odds`.
   - When supplied, process only those feed events; existing callers remain unchanged.
   - Preserve all current roster, elimination, final-event, manual-line, and locked-line protections.

4. **Schedule and deployment**
   - Deploy `sync-odds` and the new `sync-pregame-odds` function.
   - Add one managed schedule for the pregame checker; leave `sync-odds-est-schedule` and `auto-lock-lines-every-15-min` unchanged.

## Tests and verification
- Add unit tests for the pregame rule: outside the window, already locked, manual line, already refreshed in the window, dead or off-roster team, and a qualifying stale line.
- Run the existing sync-odds and round tests plus the new tests.
- Verify the new schedule is active and the two existing schedules are unchanged.
- Exercise the checker with no qualifying games and confirm it skips the API; exercise a qualifying game and confirm only that event is refreshed.
- Confirm the pregame refresh updates `fetched_at` and the spread without setting `locked_at`, and that the normal auto-lock still performs the kickoff lock.

## Explicitly unchanged
- No changes to `resolve-event`, `resolve-matchup`, `re-resolve-event`, or `unresolve-event`.
- No changes to existing pools, members, ownership, matchups, or audit rows.
- No deletion of events and no changes to other competitions.
