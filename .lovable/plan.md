# Set the Iowa–Notre Dame Closing Line and Record the Quarterfinal Scores

## Goal

- The Iowa–Notre Dame spread becomes **Notre Dame -10.5 / Iowa +10.5** (the closing line), and the odds sync can never overwrite it.
- **Utah 35, Miami 18** is recorded as a final result and its matchup in the active **Gambler's Anonymous** pool is resolved.
- **Notre Dame 34, Iowa 21** is recorded as the live score for the game in progress, without resolving that matchup.

Nothing else in the app changes.

## What changes

### 1. Iowa–Notre Dame closing line

Event: Notre Dame (home) vs Iowa (away), kicked off 12:00 PM ET Jan 1.

- Spread payload becomes Notre Dame **-10.5**, Iowa **+10.5** (was -9.5 / +9.5 from the 9:45 AM ET pull).
- Line source becomes `manual`, so the odds sync treats it as commissioner-set and leaves it alone.
- Locked timestamp stays at kickoff (12:00:03 PM ET Jan 1) — the line is still "locked at kickoff", just at the closing number.

### 2. Utah vs Miami — record and resolve

- Invoke the existing `resolve-event` function for the Utah (home) vs Miami (away) event with home score **35** and away score **18**.
- The function sets the event to `final`, records Utah 35, Miami 18, and sets the winner team to Utah.
- It resolves the one unresolved Quarterfinals matchup in **Gambler's Anonymous** (capture mode, ATS scoring).
- Expected result: Utah was the home underdog at **+1.5** and won outright, so the matchup is an **UPSET**, decided by ATS, with **Papa Wilson** as the winning member.
- **Papa Wilson** keeps Utah; **Rich's** Miami ownership is removed as the losing team. The existing resolver writes its usual matchup-resolution audit entry.

### 3. Iowa vs Notre Dame — live score only

- Status: `scheduled` → `live`
- Score: Notre Dame 34, Iowa 21 (your current score, entered as live)
- No winner is set and the Iowa–Notre Dame pool matchup remains undecided.

## What does NOT change

- No resolver functions are modified; only the existing `resolve-event` function is invoked for Utah–Miami.
- No other pool, member, ownership, matchup, or audit rows are touched beyond the Utah–Miami resolution described above.
- No events are deleted or re-rounded.
- The other two Quarterfinals games (BYU–Georgia, Wake Forest–Texas) and their lines are left as-is.
- Odds sync schedules and sync code are untouched.
- No new semifinal events or matchups are created.

## Technical details

Two targeted updates plus one existing function invocation (no schema change, no new code):

```sql
-- 1. Closing line
UPDATE lines
SET locked_line_payload = jsonb_set(
      jsonb_set(locked_line_payload, '{home_spread}', '-10.5'::jsonb),
      '{away_spread}', '10.5'::jsonb),
    source = 'manual',
    book = NULL
WHERE event_id = '0d89c4aa-1d0d-4012-ad69-806bbd470544';

-- 2. Notre Dame 34, Iowa 21 — live
UPDATE events
SET status = 'live', final_home_score = 34, final_away_score = 21
WHERE id = '0d89c4aa-1d0d-4012-ad69-806bbd470544';
```

Then invoke `resolve-event` with:

```json
{
  "event_id": "8a3ebf83-b1b0-4aea-8df5-97c055a1fa12",
  "home_score": 35,
  "away_score": 18
}
```

Why the Iowa line survives future syncs: `sync-odds/rules.ts::isProtectedLine` returns true when `locked_at` is set **or** `source = 'manual'`. Both will now be true.

## Verification

- Re-query the Iowa–Notre Dame line and confirm -10.5 / +10.5, `source = manual`, and the original locked timestamp.
- Re-query the Utah–Miami event and matchup: final score 35–18, winner team Utah, Papa Wilson as matchup winner, `decided_by = ats`, and Rich's Miami ownership removed.
- Confirm Iowa–Notre Dame is `live` at 34–21 with no winner and an undecided matchup.
- Confirm the pool page shows Utah–Miami as final and Notre Dame–Iowa as `● Live` with 34–21.
- Confirm a subsequent `sync-odds` run reports the Iowa line as `locked_or_manual` rather than rewriting it.
